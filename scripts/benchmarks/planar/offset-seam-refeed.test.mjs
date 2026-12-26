import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-7
const fixtures = [
  {
    name: 'asymmetric single corner',
    scale: 53,
    box: [
      [-24, -24],
      [48, -24],
      [48, 56],
      [-24, 56],
    ],
    radius: 16,
    diameterEnd: [448, 720],
    first: 21,
    extinction: 24,
    localTip: [24, 32],
    witnesses: [[24, 32]],
  },
  {
    name: 'rotated four corners',
    scale: 181,
    box: [
      [9, -38],
      [39, 2],
      [-9, 38],
      [-39, -2],
    ],
    radius: 15,
    diameterEnd: [-285, 2700],
    first: 8,
    extinction: 10,
    localTip: [15, 20],
    witnesses: [
      [25, 0],
      [-7, 24],
      [-25, 0],
      [7, -24],
    ],
  },
]

// Only the diameter changes. Both pairs of integer endpoints encode the
// exact same disk. On the oblique route a semicircle seam cuts a first-step
// corner arc in two, then one piece is consumed before the final inset.
function source(f, sign, oblique) {
  const vertex = (x, y, bulge = 0) => ({ point: [x, y, 0], bulge })
  const disk = (x, y, k) => ({ closed: true, vertices: [vertex(-x, -y, k), vertex(x, y, k)] })
  const vertices = f.box.map(([x, y]) => vertex(x * f.scale, y * f.scale))
  const radius = f.radius * f.scale
  const [x, y] = oblique ? f.diameterEnd : [radius, 0]
  assert.equal(x * x + y * y, radius * radius)
  if (sign > 0) vertices.reverse()
  const rings = [{ closed: true, vertices }, disk(x, y, sign)]
  if (sign > 0) rings.unshift(disk(220 * f.scale, 0, 1))
  return rings
}

// Lift each returned binary64 value before taking differences. BigInt
// conversion also checks that this grid represents every value exactly.
const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const square = (x) => x * x

// The witness is strictly inside the chord polygon. Replacing each chord
// by its minor arc preserves winding because the witness is outside the
// entire supporting disk. Check the clearance of every arc independently,
// including both sides of a seam whose rounded supports may differ.
function clears({ vertices }, [x, y], sign, distance) {
  const d2 = square(lift(distance))
  return vertices.every(({ point: p, bulge }, i) => {
    const q = vertices[(i + 1) % vertices.length].point
    const dx = lift(q[0]) - lift(p[0])
    const dy = lift(q[1]) - lift(p[1])
    const hx = lift(x) - lift(p[0])
    const hy = lift(y) - lift(p[1])
    const side = BigInt(-sign) * (dx * hy - dy * hx)
    if (side <= 0n) return false
    const length2 = square(dx) + square(dy)
    if (bulge === 0) return square(side) > d2 * length2

    // For b = |bulge|, U = 2b (|witness-center|² - radius² - distance²).
    // Test U > distance (1+b²) |chord| without rounding a center or root.
    const b = lift(sign * bulge)
    if (b <= 0n || b >= unit) return false
    const u =
      2n * b * unit * (hx * (hx - dx) + hy * (hy - dy) - d2) + (square(unit) - square(b)) * side
    return u > 0n && square(u) > d2 * length2 * square(square(unit) + square(b))
  })
}

function segment(theta) {
  if (Math.abs(theta) > 0.01) return theta - Math.sin(theta)
  return theta ** 3 * (1 / 6 - theta ** 2 / 120 + theta ** 4 / 5040)
}

// Integrate the returned native edges about a nearby vertex, retaining
// the signed circular segment even for sweeps too small for theta-sin(theta).
function integratedArea(vertices) {
  const [ox, oy] = vertices[0].point
  let twice = 0
  for (const [i, { point, bulge: b }] of vertices.entries()) {
    const [x, y] = point
    const [u, v] = vertices[(i + 1) % vertices.length].point
    twice += (x - ox) * (v - oy) - (y - oy) * (u - ox)
    if (b !== 0) {
      const r = (Math.hypot(u - x, v - y) * (1 + b * b)) / (4 * b)
      twice += r * r * segment(4 * Math.atan(b))
    }
  }
  return twice / 2
}

// In rectangle coordinates the tip at extinction lies on the circle.
// Rationalize both remaining legs before subtracting the circular segment.
function reference(f, gap) {
  const [a, b] = f.localTip.map((x) => x * f.scale)
  const r = (f.radius + f.extinction) * f.scale
  assert.equal(a * a + b * b, r * r)
  const radius = r - gap
  const power = gap * (2 * (a + b + r) + gap)
  const dx = power / (a + gap + Math.sqrt(radius ** 2 - (b + gap) ** 2))
  const dy = power / (b + gap + Math.sqrt(radius ** 2 - (a + gap) ** 2))
  const angle = 2 * Math.asin(Math.hypot(dx, dy) / (2 * radius))
  const area = (dx * dy - radius ** 2 * segment(angle)) / 2
  // Endpoint rounding at the circle scale affects area in proportion to
  // the short legs. A fixed absolute area tolerance would hide a lost corner.
  const error = 8 * Number.EPSILON * r * (dx + dy)
  assert.ok(area > error && Math.min(dx, dy) > tolerance)
  return { area, error }
}

function check(out, f, sign, gap, clearance) {
  const holes = sign > 0
  const corners = out.contours.filter((ring) => ring.hole === holes)
  const frame = out.contours.filter((ring) => ring.hole !== holes)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(frame.length, Number(holes), 'enclosing disk count')
  const diskArea = holes ? Math.PI * ((220 + f.extinction) * f.scale - gap) ** 2 : 0
  const rounding = 16 * Number.EPSILON * diskArea
  if (holes) assert.ok(Math.abs(frame[0].area - diskArea) <= rounding, 'enclosing disk area')
  if (gap < 0) {
    assert.equal(corners.length, 0, 'no corners past extinction')
    assert.ok(Math.abs(out.area - diskArea) <= rounding, 'area past extinction')
    return
  }
  const { area, error } = reference(f, gap)
  const missing = []
  for (const witness of f.witnesses) {
    const point = witness.map((x) => x * f.scale)
    const index = corners.findIndex((ring) => clears(ring, point, sign, clearance))
    if (index < 0) {
      missing.push(point)
      continue
    }
    const [{ closed, vertices, area: reported }] = corners.splice(index, 1)
    assert.ok(closed && vertices.length >= 3)
    assert.equal(vertices.filter((v) => v.bulge === 0).length, 2, 'two straight sides')
    for (const value of [reported, integratedArea(vertices)]) {
      assert.ok(
        Math.abs(value + sign * area) <= error,
        `corner (${point}) area ${value} vs ${-sign * area}`,
      )
    }
  }
  assert.deepEqual(
    missing,
    [],
    `missing corners or insufficient clearance at ${JSON.stringify(missing)}`,
  )
  assert.equal(corners.length, 0, 'unexpected extra corner')
  const count = f.witnesses.length
  assert.ok(
    Math.abs(out.area - diskArea + sign * count * area) <= rounding + count * error,
    'filled area',
  )
}

const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

for (const f of fixtures) {
  for (const sign of [-1, 1]) {
    const label = `offset seam ${f.name} ${sign < 0 ? 'erode' : 'dilate'}`
    const gap = f.scale * 2 ** -28
    const first = f.first * f.scale
    const remaining = f.extinction * f.scale - first

    async function firstStep(oblique) {
      const start = await offset(source(f, sign, oblique), sign * first)
      // Certify a disk larger than every subsequent pre-extinction step.
      // Refeed the actual vertices without joining arcs or moving seams.
      check(start, f, sign, remaining, remaining - gap / 4)
      return start.contours.map(({ closed, vertices }) => ({ closed, vertices }))
    }

    test(`${label} oblique direct`, async () => {
      const out = await offset(source(f, sign, true), sign * (first + remaining - gap))
      check(out, f, sign, gap, gap / 2)
    })

    for (const oblique of [false, true]) {
      test(`${label} ${oblique ? 'oblique' : 'horizontal'} refeed`, async () => {
        const contours = await firstStep(oblique)
        const out = await offset(contours, sign * (remaining - gap))
        check(out, f, sign, gap, gap / 2)
      })
    }

    test(`${label} oblique refeed controls`, async () => {
      const contours = await firstStep(true)
      // The single corner previously disappeared and then reappeared as
      // the inset increased. Keep both neighbours independent of that failure.
      for (const g of f.witnesses.length === 1 ? [2 * gap, gap / 2, -gap] : [2 * gap, -gap]) {
        const out = await offset(contours, sign * (remaining - g))
        check(out, f, sign, g, g / 2)
      }
    })
  }
}

// Direct offsets of an eccentric rectangle. The last corner is cut by a
// single arc, so the result must also survive a change of diameter upstream.
function lastCornerInput(scale, [u, v], sign) {
  const vertex = (x, y, bulge = 0) => ({ point: [x, y, 0], bulge })
  const disk = (x, y, k) => ({ closed: true, vertices: [vertex(-x, -y, k), vertex(x, y, k)] })
  const vertices = [
    vertex(-2.25 * scale, -3.5 * scale),
    vertex(2.5 * scale, -3.5 * scale),
    vertex(2.5 * scale, 4.25 * scale),
    vertex(-2.25 * scale, 4.25 * scale),
  ]
  if (sign > 0) vertices.reverse()
  const rings = [{ closed: true, vertices }, disk(u, v, sign)]
  if (sign > 0) rings.unshift(disk(27 * scale, 0, 1))
  return rings
}

function lastCornerReference(scale, [u, v], distance) {
  // The binary64 pair (1.2, 1.6) has squared length slightly above 4.
  // Keep the actual squared radius and shifted corner exact through the
  // sign test for h - 2*d*r, then rationalize the small positive power.
  const r2 = square(lift(u)) + square(lift(v))
  const d = lift(distance)
  const x = lift(2.5 * scale) - d
  const y = lift(4.25 * scale) - d
  const h = square(x) + square(y) - r2 - square(d)
  const determinant = square(h) - 4n * square(d) * r2
  const r = Math.hypot(u, v)
  const radius = r + distance
  const a = Number(x) / Number(unit)
  const b = Number(y) / Number(unit)
  assert.ok(Math.hypot(2.25 * scale - distance, b) < radius, 'upper left covered')
  assert.ok(Math.hypot(a, 3.5 * scale - distance) < radius, 'lower right covered')
  if (h <= 0n || determinant <= 0n) return null
  const power =
    Number(determinant) / Number(unit) ** 4 / (Number(h) / Number(unit) ** 2 + 2 * distance * r)
  const dx = power / (a + Math.sqrt(radius ** 2 - b ** 2))
  const dy = power / (b + Math.sqrt(radius ** 2 - a ** 2))
  const chord = Math.hypot(dx, dy)
  const sweep = 2 * Math.asin(chord / (2 * radius))
  const area = (dx * dy - radius ** 2 * segment(sweep)) / 2
  return { a, b, dx, dy, chord, area, bulge: Math.tan(sweep / 4) }
}

function checkLastCorner({ vertices, area }, target, sign, eps) {
  const { a, b, dx, dy, bulge } = target
  assert.equal(vertices.length, 3, 'two straight legs and a circular edge')
  const i = vertices.findIndex((v) => v.bulge !== 0)
  assert.notEqual(i, -1, 'missing native arc')
  const arc = vertices[i]
  const end = vertices[(i + 1) % 3]
  const tip = vertices[(i + 2) % 3]
  assert.deepEqual([end.bulge, tip.bulge], [0, 0])
  assert.ok(Math.abs(arc.bulge / (sign * bulge) - 1) <= 1e-6, 'native arc sweep')
  const [left, bottom] = sign < 0 ? [arc, end] : [end, arc]
  const limit = Math.min(eps, Math.min(dx, dy) * 1e-6)
  const close = ({ point: [x, y] }, p, q) => Math.hypot(x - p, y - q) <= limit
  assert.ok(close(tip, a, b), 'upper right tip')
  assert.ok(close(left, a - dx, b), 'top intersection')
  assert.ok(close(bottom, a, b - dy), 'right intersection')
  for (const [j, { point }] of vertices.entries()) {
    const next = vertices[(j + 1) % 3].point
    assert.ok(Math.hypot(next[0] - point[0], next[1] - point[1]) > eps, 'short output edge')
  }
  // A tiny hole can vanish in subtraction from the enclosing disk area.
  const expected = -sign * target.area
  for (const value of [area, integratedArea(vertices)]) {
    assert.ok(Math.abs(value / expected - 1) <= 1e-6, `corner area ${value} vs ${expected}`)
  }
}

function lastCornerTests(scale, endpoint, sign, eps) {
  const direction = sign < 0 ? 'erode' : 'dilate'
  const name = `offset last corner direct ${direction} diameter=±(${endpoint}) scale=${scale}`
  for (const d of [1.249999957, 1.249999962, 1.25, 1.251]) {
    const reject = d === 1.249999962 && eps === scale * tolerance
    const label = reject ? 'short-edge refusal' : d < 1.25 ? 'survive' : 'extinct'
    test(`${name} d=${d} eps=${eps} ${label}`, async () => {
      const distance = scale * d
      const target = lastCornerReference(scale, endpoint, distance)
      assert.equal(target !== null, d < 1.25, 'strict corner power')
      if (target) {
        assert.ok(target.area > eps ** 2 && target.bulge > 1e-8, 'positive native corner')
        assert.ok(Math.min(target.dx, target.chord) > eps && target.dy > 0)
        assert.ok(reject ? target.dy < eps : target.dy > eps, 'vertical leg threshold')
      }
      const result = computePlanarContours({
        operation: 'offset',
        contours: lastCornerInput(scale, endpoint, sign),
        distance: sign * distance,
        tolerance: eps,
      })
      if (reject) {
        await assert.rejects(result, {
          name: 'KJValidationError',
          message: 'Contour operation refused: World writeback collapsed a boundary edge',
          details: { status: 'refused', code: 'validation_failed' },
        })
        return
      }
      const { contours, receipt, area } = await result
      const hole = sign > 0
      const corners = contours.filter((c) => c.hole === hole)
      const frame = contours.filter((c) => c.hole !== hole)
      assert.equal(receipt.tolerance, eps)
      assert.equal(receipt.backendTolerance, eps)
      assert.equal(receipt.resultCount, contours.length)
      assert.ok(contours.every((c) => c.closed))
      assert.equal(frame.length, Number(hole), 'enclosing disk count')
      assert.equal(corners.length, Number(target !== null), 'last corner count')
      if (target) checkLastCorner(corners[0], target, sign, eps)
      const disk = hole ? Math.PI * (27 * scale + distance) ** 2 : 0
      const rounding = 16 * Number.EPSILON * disk
      if (hole) assert.ok(Math.abs(frame[0].area - disk) <= rounding, 'enclosing disk area')
      const corner = -sign * (target?.area ?? 0)
      assert.ok(Math.abs(area - disk - corner) <= rounding + 1e-6 * Math.abs(corner), 'filled area')
    })
  }
}

// At five times the size, (6,8) and (10,0) give exactly equal radii.
// Test both the original absolute tolerance and the scaled edge threshold.
for (const [scale, oblique] of [
  [1, [1.2, 1.6]],
  [5, [6, 8]],
]) {
  for (const endpoint of [[2 * scale, 0], oblique]) {
    for (const sign of [-1, 1]) {
      for (const eps of new Set([tolerance, scale * tolerance, scale * 1e-9])) {
        lastCornerTests(scale, endpoint, sign, eps)
      }
    }
  }
}
