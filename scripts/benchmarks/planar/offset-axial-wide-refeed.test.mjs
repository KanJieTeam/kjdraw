import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const first = 2 + 2 ** -51
const sides = [-1, 1]

function source(height, sign, vertical) {
  const ring = (vertices) => ({ closed: true, vertices })
  const disk = (x, radius, bulge) =>
    ring(
      sides.map((s) => {
        const t = s * radius
        return { point: vertical ? [x, t, 0] : [x + t, 0, 0], bulge }
      }),
    )
  const box = [
    [-8, -height],
    [8, -height],
    [8, height],
    [-8, height],
  ]
  if (sign > 0) box.reverse()
  const contours = [
    ring(box.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 }))),
    disk(-3, 1, sign),
    disk(3, 1, sign),
  ]
  if (sign > 0) contours.unshift(disk(0, 16, 1))
  return contours
}

// Lift every returned binary64 coordinate before differencing. Near a
// semicircle, rounding its center or the next radius first can erase a cut.
const unit = 1n << 256n
const lift = (x) => BigInt(x * Number(unit))
const real = (x) => Number(x) / Number(unit)
const sub = ([x, y], [u, v]) => [x - u, y - v]
const dot = ([x, y], [u, v]) => x * u + y * v
const cross = ([x, y], [u, v]) => x * v - y * u

function sqrt(n) {
  assert.ok(n > 0n, 'positive squared length or transverse cut')
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const next = (x + n / x) >> 1n
    if (next >= x) return x
    x = next
  }
}

function circle(a, b) {
  const [dx, dy] = sub(b, a)
  const k = -a[2]
  assert.ok(k > 0n && k < unit, 'clockwise minor arc')
  const h = unit ** 2n - k ** 2n
  const den = 4n * k * unit
  const center = [(a[0] + b[0]) / 2n + (h * dy) / den, (a[1] + b[1]) / 2n - (h * dx) / den]
  const u = sub(a, center)
  const v = sub(b, center)
  assert.ok(u[1] > 0n && v[1] > 0n && cross(u, v) < 0n, 'upper branch stays above both tips')
  return { center, radius: sqrt(dot(u, u)), u, v }
}

function initial(height) {
  return {
    left: lift(-8),
    right: lift(8),
    top: lift(height),
    arcs: sides.map((s) => ({ center: [lift(3 * s), 0n], radius: unit })),
  }
}

// Both components are measured as an upper CCW walk. Intersect the
// translated walls and expanded circles, using the upper common root.
function contract(face, step) {
  const d = lift(step)
  const left = face.left + d
  const right = face.right - d
  const top = face.top - d
  const [a, b] = face.arcs.map((arc) => ({ ...arc, radius: arc.radius + d }))
  const wall = (x, { center: [cx, cy], radius: r }) => [x, cy + sqrt(r ** 2n - (x - cx) ** 2n)]
  const [dx, dy] = sub(b.center, a.center)
  const length2 = dx * dx + dy * dy
  const length = sqrt(length2)
  const along = (length2 + a.radius ** 2n - b.radius ** 2n) / (2n * length)
  const half = sqrt(a.radius ** 2n - along ** 2n)
  const joint = [
    a.center[0] + (along * dx - half * dy) / length,
    a.center[1] + (along * dy + half * dx) / length,
  ]
  const points = [wall(left, a), joint, wall(right, b), [right, top], [left, top]]
  let twice = points.reduce((sum, p, i) => sum + cross(p, points[(i + 1) % 5]), 0n)
  const bulges = [a, b].map(({ center, radius, u, v }, i) => {
    const from = sub(points[i], center)
    const to = sub(points[i + 1], center)
    assert.ok(center[1] + radius < top, 'arc clear of top wall')
    assert.ok(from[1] > 0n && to[1] > 0n && cross(from, to) < 0n, 'exposed upper span')
    if (u) assert.ok(cross(u, from) < 0n && cross(to, v) < 0n, 'both feet on finite source arc')
    // atan2 retains the angular deficit near pi where asin(chord / 2r)
    // loses precision. Remove the native segment from the chord polygon.
    const angle = Math.atan2(Number(-cross(from, to)), Number(dot(from, to)))
    twice -= (radius ** 2n * lift(angle)) / unit + cross(from, to)
    return -Math.tan(angle / 4)
  })
  assert.ok(twice > 0n)
  return { points, bulges, area: real(twice / unit) / 2 }
}

function near(actual, expected, label, limit = 5e-14) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function checkArea(ring, expected, limit) {
  assert.ok(ring.closed)
  assert.equal(ring.hole, expected < 0, 'ring role')
  near(ring.area, expected, 'signed area', limit)
  near(measuredArea(ring.vertices), expected, 'integrated area', limit)
}

// Reflect only the measurement copy. Start at the left wall / arc
// intersection, then visit the arc / arc and right arc / wall sites.
function checkFace(ring, side, sign, expected) {
  const { vertices, hole } = ring
  assert.equal(vertices.length, 5, 'two long arcs and three walls')
  const reverse = hole !== side < 0
  const rows = vertices.map(({ point: [x, y], bulge }, i) => {
    const k = reverse ? vertices.at(i - 1).bulge : bulge
    return [lift(x), lift(side * y), lift(-sign * k)]
  })
  if (reverse) rows.reverse()
  const start = rows.findIndex((p, i) => p[2] < 0n && rows[(i + 1) % 5][2] < 0n)
  assert.ok(start >= 0, 'adjacent native arcs')
  const walk = rows.slice(start).concat(rows.slice(0, start))
  for (const [i, p] of walk.entries()) {
    const [dx, dy] = sub(p, expected.points[i]).map(real)
    near(Math.hypot(dx, dy), 0, `side ${side} endpoint ${i}`)
    if (i < 2) near(real(p[2]), expected.bulges[i], `side ${side} bulge ${i}`, 4e-15)
    else assert.equal(p[2], 0n, 'straight wall')
    assert.ok(p[1] > 0n, 'strict separation across the horizontal axis')
    assert.ok(Math.hypot(...sub(p, walk[(i + 1) % 5]).map(real)) > tolerance, 'writable chord')
  }
  const [l, m, r, tr, tl] = walk
  assert.equal(l[0], tl[0], 'vertical left wall')
  assert.equal(r[0], tr[0], 'vertical right wall')
  assert.equal(tl[1], tr[1], 'horizontal wall')
  checkArea(ring, -sign * expected.area)
  return { left: l[0], right: r[0], top: tl[1], arcs: [circle(l, m), circle(m, r)] }
}

async function run(height, sign, vertical, steps) {
  let contours = source(height, sign, vertical)
  let faces = sides.map(() => initial(height))
  let depth = 0
  for (const step of steps) {
    const q = { operation: 'offset', contours, distance: sign * step, tolerance }
    const out = await computePlanarContours(q)
    depth += step
    assert.equal(out.receipt.backendTolerance, tolerance)
    assert.equal(out.receipt.resultCount, out.contours.length)
    const rings = out.contours.filter((c) => c.hole === sign > 0)
    const frames = out.contours.filter((c) => c.hole !== sign > 0)
    assert.equal(rings.length, 2, 'upper and lower main faces')
    assert.equal(frames.length, Number(sign > 0), 'complement frame count')
    let total = sign > 0 ? Math.PI * (16 + depth) ** 2 : 0
    if (sign > 0) checkArea(frames[0], total, 2e-12)
    rings.sort((a, b) => a.vertices[0].point[1] - b.vertices[0].point[1])
    faces = faces.map((face, i) => {
      const expected = contract(face, step)
      total -= sign * expected.area
      return checkFace(rings[i], sides[i], sign, expected)
    })
    near(out.area, total, 'filled area', sign > 0 ? 2e-12 : 1e-13)
    contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
  }
}

const continuations = [
  [51, 51],
  [51, 31],
  [51, 24],
  [31, 51],
  [31, 31],
  [31, 24],
  [30, 24],
  [24, 24],
  [24, 4],
]

for (const height of [6, 5.5]) {
  for (const sign of sides) {
    for (const vertical of [false, true]) {
      const direction = sign < 0 ? 'inset' : 'complement'
      const diameter = vertical ? 'vertical' : 'horizontal'
      for (const [a, b] of continuations) {
        test(`wide axial ${direction} h=${height} ${diameter} then 2^-${a}, 2^-${b}`, () =>
          run(height, sign, vertical, [first, 2 ** -a, 2 ** -b]))
      }
    }
  }
}
