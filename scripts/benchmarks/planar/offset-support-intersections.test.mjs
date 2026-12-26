import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

// Keep the binary64 input vertices exactly. In these fixtures a slope as
// small as 2e-15 can magnify rounding in the support constants by 5e14.
const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const real = (x) => Number(x) / Number(unit)
const abs = (x) => (x < 0n ? -x : x)
const cross = ([x, y], [u, v]) => x * v - y * u

function sqrtFloor(n) {
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const y = (x + n / x) / 2n
    if (y >= x) return x
    x = y
  }
}

// Intersect every pair of shifted supports, testing against every closed
// half-plane. Enumerating by outgoing edge preserves CCW order even when
// several consecutive edges disappear. Merge a triple contact only within
// 2^-80 drawing units, well above the fixed-point division and root errors.
function inset(points, distance) {
  const d = lift(distance)
  const lines = points.map(([x, y], i) => {
    const [u, v] = points[(i + 1) % points.length]
    const a = y - v
    const b = u - x
    const length = sqrtFloor(a * a + b * b)
    return { a, b, length, c: a * x + b * y + d * length }
  })
  const slack = 1n << 80n
  const corners = []
  for (const v of lines) {
    for (const u of lines) {
      const det = u.a * v.b - u.b * v.a
      if (det <= 0n) continue
      const x = (u.c * v.b - u.b * v.c) / det
      const y = (u.a * v.c - u.c * v.a) / det
      if (lines.some((s) => s.a * x + s.b * y < s.c - slack * s.length)) continue
      if (corners.some(([p, q]) => abs(p - x) <= slack && abs(q - y) <= slack)) continue
      corners.push([x, y])
    }
  }
  assert.ok(corners.length >= 3, 'independent inset must survive')
  return measure(corners)
}

function measure(points) {
  let [tip, low] = points[0]
  let high = low
  let twice = 0n
  for (const [i, p] of points.entries()) {
    const [x, y] = p
    if (x > tip) tip = x
    if (y < low) low = y
    if (y > high) high = y
    twice += cross(p, points[(i + 1) % points.length])
  }
  assert.ok(twice > 0n, 'positive CCW area')
  return { points, tip, height: high - low, area: Number(twice) / (2 * Number(unit) ** 2) }
}

function boundary(points) {
  return { closed: true, vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })) }
}

function vertices(ring) {
  return ring.vertices.map(({ point: [x, y, z], bulge }) => {
    assert.equal(z, 0)
    assert.equal(bulge, 0, 'straight supports')
    return [lift(x), lift(y)]
  })
}

function delta(a, b) {
  return `tip=${real(a.tip - b.tip)} height=${real(a.height - b.height)} area=${a.area - b.area}`
}

function checkRing(t, ring, expected, tolerance) {
  assert.equal(ring.closed, true)
  const points = vertices(ring)
  if (ring.hole) points.reverse()
  assert.equal(points.length, expected.points.length, 'surviving supports')
  const actual = measure(points)
  t.diagnostic(`output minus step reference ${delta(actual, expected)}`)

  // In the final wedges the vertical span is the remaining clearance
  // between the top and bottom supports at the left edge. Subtract on
  // the integer grid before converting that small difference to Number.
  const height = real(expected.height)
  const yScale = Math.max(...expected.points.map(([, y]) => Math.abs(real(y))))
  const ulp = 2 ** (Math.floor(Math.log2(yScale)) - 52)
  const heightLimit = Math.max(ulp, height * 1e-5)
  assert.ok(
    abs(actual.tip - expected.tip) <= lift(tolerance),
    `right tip ${real(actual.tip)}, expected ${real(expected.tip)}`,
  )
  assert.ok(
    Math.abs(real(actual.height - expected.height)) <= heightLimit,
    `vertical clearance ${real(actual.height)}, expected ${height}`,
  )

  const limit = lift(tolerance)
  const aligned = points.some((_, start) =>
    expected.points.every(([x, y], i) => {
      const [u, v] = points[(i + start) % points.length]
      return (x - u) ** 2n + (y - v) ** 2n <= limit * limit
    }),
  )
  assert.ok(aligned, 'corners of the shifted half-planes in cyclic order')
  // The endpoints bounding the clearance can each round by half a ULP.
  const areaLimit = expected.area * (heightLimit / height + 1e-5)
  assert.ok(
    Math.abs(actual.area - expected.area) <= areaLimit,
    `integrated area ${actual.area}, expected ${expected.area}`,
  )
  const signed = ring.hole ? -actual.area : actual.area
  assert.ok(
    Math.abs(ring.area - signed) <= 16 * Number.EPSILON * actual.area,
    'reported area of returned vertices',
  )
  return actual
}

// The continuous inset of the original polygon and the next inset of
// rounded vertices can have very different tips. Only the latter describes
// the geometry actually passed to the SDK for this step.
async function checkPath(t, points, distances, tolerance) {
  let input = boundary(points)
  const original = vertices(input)
  let cumulative = 0
  for (const [index, distance] of distances.entries()) {
    cumulative += distance
    const continuous = inset(original, cumulative)
    const step = index === 0 ? continuous : inset(vertices(input), distance)
    if (cumulative === 625000) assert.equal(step.points.length, 4, 'both chamfers disappear')
    if (index === distances.length - 1) assert.equal(step.points.length, 3, 'triangular remnant')
    t.diagnostic(
      `d=${cumulative} cumulative tip=${real(continuous.tip)} height=${real(continuous.height)} area=${continuous.area}`,
    )
    if (index > 0) {
      t.diagnostic(
        `step=${distance} rounded-input reference minus cumulative ${delta(step, continuous)}`,
      )
    }
    const { contours, area } = await computePlanarContours({
      operation: 'offset',
      contours: [input],
      distance: -distance,
      tolerance,
    })
    assert.equal(contours.length, 1, `one surviving island at d=${cumulative}`)
    const [ring] = contours
    assert.equal(ring.hole, false)
    assert.equal(area, ring.area, 'single filled area')
    checkRing(t, ring, step, tolerance)
    input = { closed: true, vertices: ring.vertices }
  }
}

function trapezoid(d, width, a, b) {
  return [
    [0, 0],
    [width, 0],
    [width, 2 * d - b],
    [0, 2 * d + a],
  ]
}
const thin = 2 ** -23
const hexagon = [
  [0, 0],
  [9500000, 0],
  [9875000, 125000],
  [10000000, 500000],
  [10000000, 2000000 - 2 * thin],
  [0, 2000000 + 3 * thin],
]
const rotate = (p, i) => p.slice(i).concat(p.slice(0, i))
for (const [name, points, d] of [
  ['parallel/lost', trapezoid(2e8, 1e9, 2 ** -20, 2 ** -20), 2e8],
  ['parallel/tip', trapezoid(1e8, 5e8, 2 ** -20, 6 * 2 ** -24), 1e8],
  ['hexagon', hexagon, 1e6],
]) {
  const paths = [
    ['direct', [d]],
    ['quarters', [d / 4, d / 4, d / 2]],
  ]
  if (points === hexagon) paths.push(['six-four-three', [625000, 375000]])
  for (const [id, distances] of paths) {
    // At the trapezoids' world coordinates a single ULP can exceed 1e-9.
    for (const tolerance of points === hexagon ? [1e-7, 1e-9] : [1e-7]) {
      for (let start = 0; start < points.length; start++) {
        test(`offset support intersections ${name}/${id}/start=${start}/tol=${tolerance}`, async (t) => {
          await checkPath(t, rotate(points, start), distances, tolerance)
        })
      }
    }
  }
}

// Rotate the clipped 3-4-5 triangle by (12 + 5i). At d0 the cut
// disappears exactly. Both insets still have area 6 * (13 - d)^2.
const x = 2 + 5 * 2 ** -29
const y = (4 * (3 - x)) / 3
const clipped = [
  [0, 0],
  [12 * x, 5 * x],
  [12 * x - 5 * y, 5 * x + 12 * y],
  [-20, 48],
]
const d0 = 13 - 65 * 2 ** -29
const frame = boundary([
  [-64, -64],
  [64, -64],
  [64, 64],
  [-64, 64],
])

// The original incenter (1,1) maps to (7,17). Each remaining side
// must be tangent to the disk of radius 13-d about that same point.
function checkClearance(points, d) {
  for (const [i, [a, b]] of points.entries()) {
    const [u, v] = points[(i + 1) % points.length]
    const edge = [u - a, v - b]
    const length = sqrtFloor((u - a) ** 2n + (v - b) ** 2n)
    const clearance = real(cross(edge, [lift(7) - a, lift(17) - b]) / length)
    assert.ok(
      Math.abs(clearance / (13 - d) - 1) < 1e-6,
      `incenter clearance ${clearance} at d=${d}`,
    )
  }
}

async function checkMonotonic(t, points, hole, tolerance) {
  const source = boundary(points)
  const contours = hole ? [frame, boundary(points.toReversed())] : [source]
  const distances = [d0, d0 + 2 ** -42]
  const results = await Promise.all(
    distances.map((d) =>
      computePlanarContours({
        operation: 'offset',
        contours,
        distance: hole ? d : -d,
        tolerance,
      }),
    ),
  )
  const targets = results.map((out) => out.contours.filter((ring) => ring.hole === hole))
  assert.ok(
    targets[1].length <= targets[0].length,
    'a vanished triangle cannot reappear under further erosion',
  )
  let previousArea = Infinity
  for (const [i, d] of distances.entries()) {
    const expected = inset(vertices(source), d)
    assert.equal(expected.points.length, 3)
    assert.ok(Math.abs(expected.area / (6 * (13 - d) ** 2) - 1) < 1e-12, 'analytic triangle area')
    assert.equal(targets[i].length, 1, `surviving triangle at d=${d}`)
    assert.equal(results[i].contours.length, hole ? 2 : 1)
    const actual = checkRing(t, targets[i][0], expected, tolerance)
    checkClearance(actual.points, d)
    assert.ok(actual.area < previousArea, 'further erosion reduces the triangle area')
    previousArea = actual.area
    const outer = hole ? 128 ** 2 + 512 * d + Math.PI * d * d : 0
    const filled = hole ? outer - actual.area : actual.area
    assert.ok(Math.abs(results[i].area - filled) <= 16 * Number.EPSILON * filled, 'filled area')
  }
}
for (const tolerance of [1e-7, 1e-9]) {
  for (const hole of [false, true]) {
    for (let start = 0; start < clipped.length; start++) {
      const role = hole ? 'hole' : 'island'
      test(`offset support intersections monotonic ${role}/start=${start}/tol=${tolerance}`, async (t) => {
        await checkMonotonic(t, rotate(clipped, start), hole, tolerance)
      })
    }
  }
}
