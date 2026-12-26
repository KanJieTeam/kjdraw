import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const first = 3.875
const remaining = 4 - first
const clusters = [
  [
    [5, 0],
    [0, 5],
    [-4, -3],
    [3, -4],
  ],
  [
    [4, 3],
    [0, 5],
    [-5, 0],
    [-3, -4],
    [4, -3],
  ],
  [
    [5, 0],
    [3, 4],
    [0, 5],
    [-4, 3],
    [-4, -3],
    [3, -4],
  ],
]
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

function source(sites, sign) {
  const ring = (rows) => ({
    closed: true,
    vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
  })
  const disk = (x, y, r, k) =>
    ring([
      [x - r, y, k],
      [x + r, y, k],
    ])
  const box = [
    [-10, -10],
    [10, -10],
    [10, 10],
    [-10, 10],
  ]
  const contours = [
    ring(sign > 0 ? box.reverse() : box),
    ...sites.map(([x, y]) => disk(x, y, 1, sign)),
  ]
  if (sign > 0) contours.unshift(disk(0, 0, 24, 1))
  return contours
}

const unit = 1n << 256n
function lift(x) {
  // BigInt rejects a non-integral product. Never round onto the test grid.
  return BigInt(x * Number(unit))
}
const norm2 = (x, y) => x * x + y * y

// Keep the actual first-step chord and bulge, including any semicircle seams.
// In lifted coordinates the center is (cx,cy)/q. A probe on the interior
// side of every chord and outside every circular segment is inside the ring.
// Clearing the squared denominator, clearance > d follows from
// P - R - D > 0 and (P - R - D)^2 > 4RD, for squared lengths P,R,D.
function supports(vertices, sign) {
  return vertices.map(({ point, bulge }, i) => {
    assert.ok(sign * bulge > 0 && Math.abs(bulge) < 1, 'native inward minor arc')
    const [x, y] = point.map(lift)
    const [u, v] = vertices[(i + 1) % vertices.length].point.map(lift)
    const k = lift(bulge)
    const q = 4n * k * unit
    const f = unit * unit - k * k
    const cx = (x + u) * (q / 2n) - (v - y) * f
    const cy = (y + v) * (q / 2n) + (u - x) * f
    const radius2 = norm2(x * q - cx, y * q - cy)
    return (a, b, d) => {
      const side = (u - x) * (b - y) - (v - y) * (a - x)
      if (BigInt(sign) * side >= 0n) return false
      const step2 = (q * d) ** 2n
      const excess = norm2(a * q - cx, b * q - cy) - radius2 - step2
      return excess > 0n && excess * excess > 4n * radius2 * step2
    }
  })
}

function witness(vertices, sign, step) {
  const arcs = supports(vertices, sign)
  const d = lift(step)
  // The six-site island can miss the origin after the first writeback.
  const offsets = [0, ...Array.from({ length: 8 }, (_, i) => [i + 1, -i - 1]).flat()]
  const candidates = offsets.map((i) => i * 2 ** -59)
  for (const x of candidates)
    for (const y of candidates) {
      if (arcs.every((clear) => clear(lift(x), lift(y), d))) return [x, y]
    }
  assert.fail('no strict interior witness on the returned supports')
}

const distance = ([x, y], [u, v]) => Math.hypot(x - u, y - v)
const cross = ([x, y], [u, v]) => x * v - y * u
const polygon = (points) => points.reduce((sum, p, i) => sum + cross(points.at(i - 1), p), 0) / 2

// Sample the finite minor arc at the target's clamped chord coordinate.
// Rationalizing the normal displacement avoids cancellation at a seam.
function sample(a, b, [x, y]) {
  const [u, v] = a.point
  const length = distance(a.point, b.point)
  const dx = (b.point[0] - u) / length
  const dy = (b.point[1] - v) / length
  const t = Math.max(0, Math.min(length, (x - u) * dx + (y - v) * dy))
  const k = a.bulge
  const h = (length * (1 - k * k)) / (4 * Math.abs(k))
  const power = t * (length - t)
  const sag = (Math.sign(k) * power) / (h + Math.sqrt(h * h + power))
  return [u + t * dx + sag * dy, v + t * dy - sag * dx]
}

// Bound the size separately from the exact existence proof. For any
// candidate center p, some site direction n has n.p >= .4 |p|. The
// inward arcs stay in the vertex hull, so n.p + step <= .14 and
// |p| < .04. A boundary sample near remaining*n then gives
// (step-error)^2 <= |p-remaining*n|^2 <= remaining^2 - .06 |p|.
function refeedBound(sites, vertices, step) {
  const error = 1e-11
  for (const [i, [x, y]] of sites.entries()) {
    const [u, v] = sites.at(i - 1)
    assert.ok(Math.hypot(x + u, y + v) / 10 > 0.4, 'angular coverage')
    assert.ok(
      vertices.every(({ point: [a, b] }) => (x * a + y * b) / 5 < 0.14),
      'support bound',
    )
    const target = [(remaining * x) / 5, (remaining * y) / 5]
    assert.ok(
      vertices.some((v, j) => distance(sample(vertices.at(j - 1), v, target), target) < error / 2),
      'finite arc near the radial foot',
    )
  }
  assert.ok(step > 0.124 && step < 0.126)
  return ((remaining - step + error) * (remaining + step - error)) / 0.06
}

function segment(radius, chord) {
  const t = 2 * Math.asin(chord / (2 * radius))
  const diff = t < 0.01 ? t ** 3 * (1 / 6 - (t * t) / 120 + t ** 4 / 5040) : t - Math.sin(t)
  return (radius * radius * diff) / 2
}

// The sites are in angular order on |C|=5. Adjacent disks overlap,
// isolating a central component for slack > 0. At zero only a point
// remains. For midpoint M, the near and far cuts are t*M and (2-t)*M.
// Preserve slack separately: 1+d can round to 5 even with a live island.
function reference(sites, slack) {
  const radius = 5 - slack
  const wall = 6 + slack
  const deficit = slack * (10 - slack)
  const tips = []
  const corners = []
  for (const [i, site] of sites.entries()) {
    const next = sites[(i + 1) % sites.length]
    const [x, y] = site
    const [u, v] = next
    assert.ok(x * x + y * y === 25 && cross(site, next) > 0 && distance(site, next) < 2 * radius)
    const a = (x + u) / 2
    const b = (y + v) / 2
    const h = a * a + b * b
    assert.ok(h > 4, 'adjacent midpoint radius exceeds two')
    const t = deficit / (h + Math.sqrt(h * (h - deficit)))
    tips.push([a * t, b * t])
    // Each exposed box corner is bounded by the two nearest circles.
    // Reflect the left corner to the right for the area integral.
    if (!((x === 0 && y === 5) || (u === 0 && v === 5))) continue
    const [sx, sy] = x === 0 ? next : site
    const side = Math.sign(sx)
    const corner = [side * wall, wall]
    if (sites.some((p) => distance(p, corner) <= radius)) continue
    const hit = [wall, sy + Math.sqrt(radius ** 2 - (wall - Math.abs(sx)) ** 2)]
    const top = [Math.sqrt(radius ** 2 - (wall - 5) ** 2), wall]
    const far = [Math.abs(a) * (2 - t), b * (2 - t)]
    const area =
      polygon([hit, [wall, wall], top, far]) -
      segment(radius, distance(hit, far)) -
      segment(radius, distance(top, far))
    corners.push({ corner, area })
  }
  assert.equal(corners.length, 6 - sites.length, 'exposed corners')
  if (slack <= 0) return { corners, area: 0 }
  const lengths = tips.map((p, i) => distance(p, tips.at(i - 1)))
  const area = polygon(tips) - lengths.reduce((sum, l) => sum + segment(radius, l), 0)
  assert.ok(area > 0)
  return { corners, area, tips, shortest: Math.min(...lengths) }
}

function near(actual, expected, limit, label) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label}: got ${actual}, expected ${expected}`)
}

function check(out, sign, slack, ref, probe, refeed = false) {
  const hole = sign > 0
  const rings = out.contours.filter((c) => c.hole === hole)
  const shells = out.contours.filter((c) => c.hole !== hole)
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(shells.length, Number(sign > 0))
  const frame = sign > 0 ? Math.PI * (28 - slack) ** 2 : 0
  if (sign > 0) near(shells[0].area, frame, 1e-11, 'outer circle')
  for (const ring of rings) assert.ok(ring.closed && ring.area * sign < 0, 'oriented region')
  let sum = 0
  for (const { corner, area } of ref.corners) {
    const index = rings.findIndex((c) => c.vertices.some((v) => distance(v.point, corner) < 1e-12))
    assert.ok(index >= 0, 'missing outer corner')
    const [ring] = rings.splice(index, 1)
    near(-sign * ring.area, area, 1e-12, 'corner area')
    sum += area
  }
  assert.equal(
    rings.length,
    Number(slack > 0),
    `central island count at slack ${slack}, probe ${probe}`,
  )
  let vertices
  if (slack > 0) {
    const ring = rings[0]
    vertices = ring.vertices
    assert.ok(vertices.length >= 3)
    const arcs = supports(vertices, sign)
    assert.ok(
      arcs.every((clear) => clear(lift(probe[0]), lift(probe[1]), 0n)),
      'island encloses probe',
    )
    const points = vertices.map((v) => v.point)
    let measured = -sign * polygon(points)
    for (const [i, { point, bulge }] of vertices.entries()) {
      const chord = distance(point, points[(i + 1) % points.length])
      const k = Math.abs(bulge)
      const radius = (chord * (1 + k * k)) / (4 * k)
      measured -= segment(radius, chord)
    }
    assert.ok(measured > 0, 'positive integrated island')
    near(-sign * ring.area, measured, measured * 1e-10, 'written island area')
    const relative = refeed ? 1e-6 : 1e-12
    near(measured, ref.area, ref.area * relative, 'analytic island area')
    for (const tip of ref.tips) {
      assert.ok(
        points.some((p) => distance(p, tip) <= ref.shortest * relative),
        'adjacent support cut',
      )
    }
    sum += measured
  }
  near(out.area, frame - sign * sum, 1e-11, 'total area')
  return vertices
}

// Test the real previous float of each step. Adding 3.875 to the
// predecessor of 0.125 in binary64 would erase the entire remaining gap.
const cases = [
  ['direct before', 0, 4 - 2 ** -24],
  ['direct before', 0, 4 - 2 ** -28],
  ['direct before short', 0, 4 - 2 ** -51],
  ['direct exact extinction', 0, 4],
  ['direct after', 0, 4 + 2 ** -50],
  ['refeed before', first, remaining - 2 ** -28],
  ['refeed before short', first, remaining - 2 ** -51],
  ['refeed before short', first, remaining - 2 ** -56],
  ['refeed after', first, remaining + 2 ** -24],
]
for (const sites of clusters)
  for (const sign of [-1, 1]) {
    const label = `staggered ${sites.length} holes ${sign < 0 ? 'inset' : 'complement'}`
    for (const [stage, start, step] of cases) {
      test(`${label} ${stage} step=${step}`, async (t) => {
        let contours = source(sites, sign)
        let probe = [0, 0]
        const slack = 4 - start - step
        const ref = reference(sites, slack)
        const short = slack > 0 && ref.shortest < tolerance
        assert.equal(short, stage.endsWith('short'))
        if (start) {
          const initial = await offset(contours, sign * start)
          const vertices = check(initial, sign, remaining, reference(sites, remaining), probe)
          const bound = refeedBound(sites, vertices, step)
          if (short)
            assert.ok(bound > 0 && 2 * bound < tolerance, 'refed island diameter below tolerance')
          if (slack < 0) assert.ok(bound < 0, 'past extinction on written supports')
          if (slack > 0) probe = witness(vertices, sign, step)
          contours = initial.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        } else if (short) {
          // |t*M| = deficit / (sqrt(h) + sqrt(h - deficit)) < 5*slack since h > 4.
          // The inward arcs keep the island inside the hull of these tips.
          assert.ok(10 * slack < tolerance, 'direct island diameter below tolerance')
        }
        if (short) {
          await assert.rejects(offset(contours, sign * step), (error) => {
            assert.ok(error instanceof KJValidationError)
            assert.equal(error.details?.status, 'refused')
            assert.ok(['validation_failed', 'precision_exhausted'].includes(error.details.code))
            assert.match(
              error.message,
              /^Contour operation refused: (?:World writeback collapsed a boundary edge|Offset result lost a surviving island)$/,
            )
            t.diagnostic(
              `short edge refused at probe ${probe}, ${error.details.code} ${error.message}`,
            )
            return true
          })
          return
        }
        const out = await offset(contours, sign * step)
        check(out, sign, slack, ref, probe, Boolean(start))
      })
    }
  }
