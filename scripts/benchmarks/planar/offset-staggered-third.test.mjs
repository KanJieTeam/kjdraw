import assert from 'node:assert/strict'
import { before, describe, test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const frameRadius = 2 ** -20
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })
const ring = (points, bulge = 0) => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge })),
})
const readback = ({ closed, vertices }) => ({ closed, vertices })
// The farthest central tip is about sqrt(5) gaps from the origin.
const isCentral = (gap) => (c) =>
  c.vertices.every((v) => Math.hypot(...v.point) < Math.max(1e-8, 2.5 * gap))

async function twoSteps(sign, m, s = 16384) {
  const box = (w, dir) => ring([-1, 1, 1, -1].map((x, i) => [x * w, (i < 2 ? -w : w) * dir]))
  const sites = [
    [0, -5],
    [4, 3],
    [0, 5],
    [-4, 3],
  ]
  const input = [box(10 * s, -sign)]
  if (sign > 0) input.unshift(box(16 * s, 1))
  for (const [x, y] of sites) {
    input.push(
      ring(
        [-1, 1].map((dy) => [x * s, (y + dy) * s]),
        sign,
      ),
    )
  }
  const first = await offset(input, sign * 3.125 * s)
  const gap = m * 2 ** -36
  const second = await offset(first.contours.map(readback), sign * (0.875 * s - gap))
  const central = second.contours.filter(isCentral(gap))
  assert.equal(central.length, 1, 'one central ring after two offsets')
  const [c] = central
  assert.equal(c.hole, sign > 0)
  assert.ok(c.closed && -sign * c.area > 0)
  assert.equal(c.vertices.length, 4)
  const arcs = c.vertices.map(({ point, bulge }, i) =>
    support(point, c.vertices[(i + 1) % 4].point, sign * bulge, sign),
  )
  return { s, m, gap, center: readback(c), arcs, full: second.contours.map(readback) }
}

const sub = ([x, y], [u, v]) => [x - u, y - v]
const dot = ([x, y], [u, v]) => x * u + y * v
const cross = ([x, y], [u, v]) => x * v - y * u
const distance = (a, b) => Math.hypot(...sub(a, b))

// In chord coordinates the center is (0, r - sag) toward the excluded disk.
// Rationalize the near root to avoid subtracting radii of order 1e5 at a 1e-9 scale.
function support(a, b, k, sign) {
  const [dx, dy] = sub(b, a)
  const length = Math.hypot(dx, dy)
  assert.ok(length > tolerance && k > 0 && k < 1e-12, 'actual shallow input arc')
  const mid = [a[0] + dx / 2, a[1] + dy / 2]
  const normal = [(-sign * dy) / length, (sign * dx) / length]
  const sag = (length * k) / 2
  const radius = (length * (1 + k * k)) / (4 * k)
  const along = (p) => dot(sub(p, mid), [dx, dy]) / length
  function level(p, d) {
    const x = along(p)
    const r = radius + d
    return dot(normal, mid) - sag - d + (x * x) / (r + Math.sqrt(r * r - x * x))
  }
  return { normal, sag, radius, length, along, level }
}

// Each minor arc stays within its sagitta of its chord. Use the written
// vertices and bulges, independent of the nominal gap between the disks.
function proveExtinction({ center, arcs }, d) {
  const ys = center.vertices.map((v) => v.point[1])
  const height = Math.max(...ys) - Math.min(...ys) + 2 * Math.max(...arcs.map((a) => a.sag))
  const upper = height * (1 + 16 * Number.EPSILON)
  assert.ok(upper < 2 * d, `no disk of diameter ${2 * d} fits a strip of height ${upper}`)
}

function reference(arcs, d, sign) {
  const tips = arcs.map((b, i) => {
    const a = arcs.at(i - 1)
    const det = cross(a.normal, b.normal)
    assert.ok(Math.abs(det) > 0.75, 'transverse supports')
    assert.ok(b.level([0, 0], d) > 0, 'positive clearance at origin')
    // The local slopes are below 1e-11. Iterate the two normal equations
    // and check both residuals and the finite radial ranges independently.
    let p = [0, 0]
    for (let j = 0; j < 3; j++) {
      const u = a.level(p, d)
      const v = b.level(p, d)
      p = [(u * b.normal[1] - v * a.normal[1]) / det, (v * a.normal[0] - u * b.normal[0]) / det]
    }
    for (const arc of arcs) {
      const error = dot(arc.normal, p) - arc.level(p, d)
      if (arc === a || arc === b) {
        assert.ok(Math.abs(arc.along(p)) < arc.length / 2, 'on finite arc')
        assert.ok(Math.abs(error) < 64 * Number.EPSILON * arc.length, 'circle residual')
      } else assert.ok(error < 0, 'clear of opposite disk')
    }
    return p
  })
  let area = 0
  const chords = tips.map((p, i) => {
    const q = tips[(i + 1) % 4]
    const chord = distance(p, q)
    // For these shallow arcs the next relative segment term is O((chord/r)^2).
    area += (-sign * cross(p, q)) / 2 - chord ** 3 / (12 * (arcs[i].radius + d))
    return chord
  })
  assert.ok(area > 0)
  return { area, tips, chords, shortest: Math.min(...chords) }
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual / expected - 1) < 1e-8, `${label}: ${actual} vs ${expected}`)
}

function checkRing({ vertices, area, closed }, arcs, d, sign, ref) {
  assert.ok(closed)
  assert.equal(vertices.length, 4)
  const limit = ref.shortest * 1e-8
  const start = vertices.findIndex((v) => distance(v.point, ref.tips[0]) < limit)
  assert.ok(start >= 0, 'first arc intersection')
  let measured = 0
  for (const [i, tip] of ref.tips.entries()) {
    const { point: p, bulge } = vertices[(start + i) % 4]
    const q = vertices[(start + i + 1) % 4].point
    const chord = distance(p, q)
    assert.ok(distance(p, tip) < limit && chord > tolerance, 'writable arc endpoints')
    near(chord, ref.chords[i], 'chord')
    near(sign * bulge, chord / (4 * (arcs[i].radius + d)), 'native bulge')
    measured += cross(p, q) / 2 + (chord ** 2 * bulge) / 3
  }
  near(-sign * area, ref.area, 'reported area')
  near(-sign * measured, ref.area, 'integrated area')
}

// The lower right pocket meets the disks at (0,-5s) and (4s,3s).
// Their far intersection (2t,-t) and the two wall hits form a quadrilateral
// with the box corner. Subtract both circular segments, ignoring the seam.
function cornerReference(depth, s) {
  const w = 10 * s - depth
  const r = s + depth
  const t = s + Math.sqrt((r * r) / 5 - 4 * s * s)
  const x = Math.sqrt(r * r - (w - 5 * s) ** 2)
  const y = 3 * s - Math.sqrt(r * r - (w - 4 * s) ** 2)
  const segment = (p) => {
    const angle = 2 * Math.asin(distance(p, [2 * t, -t]) / (2 * r))
    return (r * r * (angle - Math.sin(angle))) / 2
  }
  const polygon = ((w - x) * (w - t) + (w + y) * (w - 2 * t)) / 2
  const area = polygon - segment([x, -w]) - segment([w, y])
  const tips = [
    [2 * t, -t],
    [x, -w],
    [w, -w],
    [w, y],
  ]
  // The side circle's bottom point is on the retained sweep only until
  // the far intersection passes its vertical diameter.
  if (2 * t < 4 * s) tips.push([4 * s, 3 * s - r])
  return { area, tips, r }
}

// Compare the written seam with both ends of the radius-d join. Subtract
// world coordinates first so the sub-ULP normal displacements survive.
function checkSeam({ vertices }, written, seamX, sign, d, budget) {
  const i = vertices.findIndex((v) => Math.abs(v.point[0] - seamX) < tolerance)
  assert.ok(i >= 0, 'input diameter seam')
  const normal = (j, end) => {
    const { point, bulge } = vertices[j]
    const [dx, dy] = sub(vertices[(j + 1) % vertices.length].point, point)
    const tangent = Math.atan2(dy, dx) + (end ? 2 : -2) * Math.atan(bulge)
    return [sign * Math.sin(tangent), -sign * Math.cos(tangent)]
  }
  const a = normal((i + vertices.length - 1) % vertices.length, true)
  const b = normal(i, false)
  assert.ok(dot(a, b) > 0.99, 'nearly tangent input arcs')
  const reflex = sign * cross(a, b) > 0
  if (reflex) {
    const shift = sub(written, vertices[i].point)
    for (const [x, y] of [a, b]) {
      const error = distance(shift, [d * x, d * y])
      assert.ok(error <= budget, `seam displacement ${error} exceeds SDK budget ${budget}`)
    }
  }
  return reflex
}

function checkCorners(parts, { s, full, m, gap }, d, sign, live, budget) {
  const expected = cornerReference(4 * s - gap + d, s)
  const n = expected.tips.length
  assert.equal(n, live ? 5 : 4, 'diameter seam on the retained side arc')
  for (const side of [-1, 1]) {
    const onSide = (c) => c.vertices.every(({ point: [x, y] }) => side * x > s && y < 0)
    const corner = parts.find(onSide)
    assert.ok(corner?.closed && -sign * corner.area > 0, 'oriented lower corner')
    assert.equal(corner.vertices.length, n)
    const curves = corner.vertices.filter((v) => v.bulge !== 0)
    assert.equal(curves.length, n - 2, 'two circular sides split only at a surviving seam')
    assert.ok(curves.every((v) => sign * v.bulge > 0))
    near(-sign * corner.area, expected.area, 'corner area')

    const tips = expected.tips.map(([x, y]) => [side * x, y])
    const start = corner.vertices.findIndex((v) => distance(v.point, tips[0]) < tolerance)
    assert.ok(start >= 0, 'outer circle intersection')
    const dir = -sign * side
    const at = (i) => corner.vertices[(start + dir * i + n) % n]
    for (const [i, tip] of tips.entries()) {
      const a = at(i)
      const b = at(i + 1)
      const chord = distance(a.point, b.point)
      assert.ok(distance(a.point, tip) < tolerance && chord > tolerance, 'outer endpoints')
      const k = sign * (dir > 0 ? a.bulge : b.bulge)
      if (i === 1 || i === 2) assert.ok(k === 0, 'straight wall')
      else near((chord * (1 + k * k)) / (4 * k), expected.r, 'outer arc radius')
    }
    if (n === 5) {
      const reflex = checkSeam(full.find(onSide), at(4).point, side * 4 * s, sign, d, budget)
      if (m >= 256) assert.equal(reflex, side > 0 || m === 512, 'reflex input seam')
    }
  }
  return expected.area
}

function checkFull({ contours, receipt, area }, sample, d, sign, ref) {
  const { s, arcs, gap } = sample
  const hole = sign > 0
  const live = ref !== null
  const count = live ? 3 : 2
  const parts = contours.filter((c) => c.hole === hole)
  assert.equal(contours.length, count + Number(hole))
  assert.equal(parts.length, count)
  const central = parts.filter(isCentral(gap))
  assert.equal(central.length, Number(live))
  if (live) checkRing(central[0], arcs, d, sign, ref)

  assert.equal(receipt.resultCount, contours.length)
  assert.equal(receipt.backendTolerance, tolerance)
  assert.equal(receipt.sourceBoundaryError, 0)
  const budget = receipt.validation.maxTranslationError
  assert.ok(Number.isFinite(budget) && budget >= 0 && budget <= tolerance)
  assert.ok(receipt.validation.checksPassed.includes('translation-budget'))

  const cornerArea = checkCorners(parts, sample, d, sign, live, budget)
  const depth = 4 * s - gap + d
  const frameArea = (32 * s) ** 2 + 128 * s * depth + Math.PI * depth ** 2
  if (hole) {
    const frame = contours.find((c) => !c.hole)
    assert.ok(frame.closed && frame.area > 0)
    assert.equal(frame.vertices.length, 8)
    assert.equal(frame.vertices.filter((v) => v.bulge > 0).length, 4)
    assert.equal(frame.vertices.filter((v) => v.bulge === 0).length, 4)
    near(frame.area, frameArea, 'outer square')
  }
  const regions = 2 * cornerArea + (live ? ref.area : 0)
  near(area, (hole ? frameArea : 0) - sign * regions, 'full area')
}

function shortEdge(e) {
  assert.ok(e instanceof KJValidationError && e.details?.status === 'refused')
  assert.ok(['validation_failed', 'precision_exhausted'].includes(e.details.code))
  assert.equal(e.message, 'Contour operation refused: World writeback collapsed a boundary edge')
  return true
}

for (const sign of [-1, 1]) {
  const hole = sign > 0
  describe(`staggered third offset, ${hole ? 'complement' : 'inset'}`, () => {
    let base
    before(async () => {
      base = await twoSteps(sign, 128)
    })

    // Isolate the actual second-step ring from the distant corner regions.
    const third = (d, center = base.center) => {
      const feed = [center]
      if (hole)
        feed.unshift(
          ring(
            [-frameRadius, frameRadius].map((x) => [x, 0]),
            1,
          ),
        )
      return offset(feed, sign * d)
    }

    async function checkResult(d, ref, sample = base) {
      const out = await third(d, sample.center)
      const count = ref ? 1 : 0
      assert.equal(out.contours.length, count + Number(hole))
      const parts = out.contours.filter((c) => c.hole === hole)
      assert.equal(parts.length, count)
      if (ref) checkRing(parts[0], sample.arcs, d, sign, ref)
      if (hole) {
        const frame = out.contours.find((c) => !c.hole)
        assert.ok(frame.closed)
        near(frame.area, Math.PI * (frameRadius + d) ** 2, 'outer circle')
      } else if (ref) near(out.area, ref.area, 'filled area')
      else assert.equal(out.area, 0)
    }

    for (const d of [5e-10, 1e-10]) {
      test(`live at ${d}`, async (t) => {
        const ref = reference(base.arcs, d, sign)
        assert.ok(ref.shortest > tolerance)
        t.diagnostic(`area ${ref.area}, shortest chord ${ref.shortest}`)
        await checkResult(d, ref)
      })
    }

    for (const m of [128, 256, 512]) {
      for (const d of [5e-10, m === 128 ? 1e-10 : 2 ** -29]) {
        test(`all three regions at ${d} m=${m}`, async () => {
          const sample = m === 128 ? base : await twoSteps(sign, m)
          const ref = reference(sample.arcs, d, sign)
          assert.ok(ref.shortest > tolerance)
          const out = await offset(sample.full, sign * d)
          checkFull(out, sample, d, sign, ref)
        })
      }
    }

    async function shrinkToCorners(m, d) {
      const sample = m === 128 ? base : await twoSteps(sign, m)
      proveExtinction(sample, d)
      const corners = sample.full.filter((c) => c.vertices.length === 5)
      assert.equal(corners.length, 2, 'both input corners retain the diameter seam')
      for (const c of corners) assert.equal(c.vertices.filter((v) => sign * v.bulge > 0).length, 3)
      const out = await offset(sample.full, sign * d)
      checkFull(out, sample, d, sign, null)
      return { sample, out }
    }

    const refeedPaths = [
      [96, 2 ** -29],
      [128, 3e-9],
    ]
    for (const [m, d] of [...refeedPaths, [128, 2e-9]]) {
      test(`only two four-edge corners at ${d} m=${m}`, async () => {
        await shrinkToCorners(m, d)
      })
    }

    for (const [m, d] of refeedPaths) {
      test(`fourth offset 5e-10 after extinction at ${d} m=${m}`, async () => {
        const { sample, out } = await shrinkToCorners(m, d)
        const step = 5e-10
        const next = await offset(out.contours.map(readback), sign * step)
        checkFull(next, sample, d + step, sign, null)

        // The fourth step is below tolerance. Check its area loss against
        // the written perimeter times the step. O(step²) is below one area ULP.
        for (const side of [-1, 1]) {
          const onSide = (c) => c.vertices.every((v) => side * v.point[0] > sample.s)
          const { vertices, area } = out.contours.find(onSide)
          const perimeter = vertices.reduce((sum, { point, bulge }, i) => {
            const chord = distance(point, vertices[(i + 1) % vertices.length].point)
            const k = Math.abs(bulge)
            return sum + (k ? (chord * (1 + k * k) * Math.atan(k)) / k : chord)
          }, 0)
          const loss = -sign * (area - next.contours.find(onSide).area)
          const roundoff = 32 * Number.EPSILON * Math.abs(area)
          assert.ok(loss > 0 && Math.abs(loss - perimeter * step) < roundoff, 'corner area loss')
        }
      })
    }

    test('isolated m=256 at 2^-29', async (t) => {
      const sample = await twoSteps(sign, 256)
      const d = 2 ** -29
      const ref = reference(sample.arcs, d, sign)
      assert.ok(ref.shortest > tolerance)
      t.diagnostic(`area ${ref.area}, shortest chord ${ref.shortest}`)
      await checkResult(d, ref, sample)
    })

    test('reject the surviving short chord at 1e-9', async (t) => {
      const d = 1e-9
      const ref = reference(base.arcs, d, sign)
      assert.ok(ref.shortest > 0 && ref.shortest < tolerance)
      t.diagnostic(`area ${ref.area}, shortest chord ${ref.shortest}`)
      await assert.rejects(third(d), shortEdge)
    })

    test('extinct at 3e-9', async () => {
      const d = 3e-9
      proveExtinction(base, d)
      await checkResult(d)
    })

    if (!hole) {
      const s = 32768
      for (const [m, d, state] of [
        [128, 5e-10, 'live'],
        [128, 2e-9, 'extinct'],
        [96, 2 ** -29, 'extinct'],
        [96, 5e-10, 'short chord'],
      ]) {
        test(`full inset s=${s} m=${m} d=${d} central ${state}`, async (t) => {
          const sample = await twoSteps(sign, m, s)
          const live = state !== 'extinct'
          const ref = live ? reference(sample.arcs, d, sign) : null
          if (ref) {
            t.diagnostic(`area ${ref.area}, shortest chord ${ref.shortest}`)
            if (state === 'short chord') assert.ok(ref.shortest > 0 && ref.shortest < tolerance)
            else assert.ok(ref.shortest > tolerance)
          } else proveExtinction(sample, d)

          // Check both scales separately before refeeding the same three rings together.
          const central = isCentral(sample.gap)
          const corners = sample.full.filter((c) => !central(c))
          assert.equal(corners.length, 2)
          const outer = await offset(corners, sign * d)
          assert.equal(outer.contours.length, 2)
          assert.ok(outer.contours.every((c) => !c.hole))
          const budget = outer.receipt.validation.maxTranslationError
          const area = checkCorners(outer.contours, sample, d, sign, live, budget)
          near(outer.area, 2 * area, 'isolated corners')

          if (state === 'short chord') {
            await assert.rejects(third(d, sample.center), shortEdge)
            await assert.rejects(offset(sample.full, sign * d), shortEdge)
          } else {
            await checkResult(d, ref, sample)
            const out = await offset(sample.full, sign * d)
            checkFull(out, sample, d, sign, ref)
          }
        })
      }
    } else {
      const s = 32768
      test(`full complement s=${s} m=128 d=2e-9 central hole extinct`, async () => {
        const d = 2e-9
        const sample = await twoSteps(sign, 128, s)
        assert.equal(sample.full.length, 4, 'frame and three holes')
        proveExtinction(sample, d)
        await checkResult(d, null, sample)
        const out = await offset(sample.full, d)
        checkFull(out, sample, d, sign, null)
      })

      test(`full complement s=${s} m=96 d=1e-9 central short chord`, async (t) => {
        const d = 1e-9
        const sample = await twoSteps(sign, 96, s)
        assert.equal(sample.full.length, 4, 'frame and three holes')
        const ref = reference(sample.arcs, d, sign)
        assert.ok(ref.shortest > 0 && ref.shortest < tolerance)
        t.diagnostic(`area ${ref.area}, shortest chord ${ref.shortest}`)
        await assert.rejects(third(d, sample.center), shortEdge)
        await assert.rejects(offset(sample.full, d), (e) => {
          t.diagnostic(`full complement: ${e.details?.code} ${e.message}`)
          return shortEdge(e)
        })
      })
    }
  })
}

test('a contracting hole splits across two expanding child islands', async () => {
  const disk = (x, r, bulge) =>
    ring(
      [x - r, x + r].map((u) => [u, 0]),
      bulge,
    )
  const frame = [disk(0, 16, 1), disk(0, 5, -1)]
  const d = 1.75
  const outer = Math.PI * (16 + d) ** 2
  const R = 5 - d
  const a = 2.5
  const r = 1 + d
  const alone = await offset(frame, d)
  assert.equal(alone.contours.length, 2)
  const single = alone.contours.filter((c) => c.hole)
  assert.equal(single.length, 1)
  near(-single[0].area, Math.PI * R * R, 'hole without child islands')
  near(alone.area, outer - Math.PI * R * R, 'annulus')

  // The two disks cover the horizontal diameter. Their mutual intersection
  // and the two hits on radius R bound each hole by three circular arcs.
  assert.ok(r > a && a + r > R)
  const h = Math.sqrt(r * r - a * a)
  const x = (R * R + a * a - r * r) / (2 * a)
  const y = Math.sqrt(R * R - x * x)
  const segment = (radius, chord) => {
    const angle = 2 * Math.asin(chord / (2 * radius))
    return (radius ** 2 * (angle - Math.sin(angle))) / 2
  }
  const area = x * (y - h) + segment(R, 2 * x) - 2 * segment(r, Math.hypot(x, y - h))
  const out = await offset([...frame, disk(-a, 1, 1), disk(a, 1, 1)], d)
  assert.equal(out.contours.length, 3)
  const holes = out.contours.filter((c) => c.hole)
  assert.equal(holes.length, 2)
  near(out.contours.find((c) => !c.hole).area, outer, 'outer disk')
  near(out.area, outer - 2 * area, 'frame minus both holes')
  for (const side of [-1, 1]) {
    const hole = holes.find((c) => c.vertices.every((v) => side * v.point[1] > 0))
    assert.ok(hole?.closed, 'upper and lower holes stay separate')
    near(-hole.area, area, 'three-arc hole')
    const { vertices } = hole
    assert.equal(vertices.length, 3)
    assert.equal(vertices.filter((v) => v.bulge > 0).length, 2)
    assert.equal(vertices.filter((v) => v.bulge < 0).length, 1)
    for (const p of [
      [0, side * h],
      [-x, side * y],
      [x, side * y],
    ]) {
      assert.ok(
        vertices.some((v) => distance(v.point, p) < tolerance),
        'finite arc intersection',
      )
    }
  }
})
