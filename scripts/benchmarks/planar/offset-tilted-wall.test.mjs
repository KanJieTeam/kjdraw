import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const firstStep = 1.25
const rotate = (list, i) => list.slice(i).concat(list.slice(0, i))
const ring = (rows) => ({
  closed: true,
  vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})

// The similarity (2x-3y,3x+2y) preserves the dyadic vertices. The first
// offset writes back a slightly tilted wall, differently for each winding.
function source(hole, start) {
  const a = [1, -5]
  const b = [0.75, -0.5]
  const c = [-0.75, 0.5]
  const e = [-5, -1]
  const rows = hole ? [a, e, [...c, 0.01], b] : [a, [...b, -0.01], c, e]
  const channel = ring(rotate(rows, start))
  if (!hole) return [channel]
  return [
    ring([
      [-8, 0, 1],
      [8, 0, 1],
    ]),
    channel,
  ]
}

function offset(contours, hole, d) {
  return computePlanarContours({
    operation: 'offset',
    contours,
    distance: hole ? d : -d,
    tolerance,
  })
}

function near(actual, expected, label, limit = tolerance) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label}: ${actual} vs ${expected}`)
}

function channels(out, hole, total) {
  const frames = out.contours.filter((c) => c.hole !== hole)
  assert.equal(frames.length, Number(hole), 'enclosing disk count')
  if (hole) near(frames[0].area, Math.PI * (8 + total) ** 2, 'enclosing disk area')
  const parts = out.contours.filter((c) => c.hole === hole)
  for (const part of parts) {
    assert.ok(part.closed && (hole ? part.area < 0 : part.area > 0), 'closed and oriented')
    const arcs = part.vertices.filter((v) => v.bulge)
    assert.equal(arcs.length, 1, 'one native arc per channel component')
    const b = arcs[0].bulge
    assert.ok(Math.abs(b) < 1 && (hole ? b > 0 : b < 0), 'concave minor arc')
  }
  return parts
}

const sub = (p, q) => [p[0] - q[0], p[1] - q[1]]
const dot = (p, q) => p[0] * q[0] + p[1] * q[1]
const cross = (p, q) => p[0] * q[1] - p[1] * q[0]
const shift = (p, v, t) => [p[0] + t * v[0], p[1] + t * v[1]]
const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const real = (n) => Number(n) / Number(unit)

// Integer floor of sqrt(n), bounding both irrational lengths within one
// lattice unit. Every input here is lifted exactly from its binary64 value.
function root(n) {
  assert.ok(n > 0n)
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const next = (x + n / x) / 2n
    if (next >= x) return x
    x = next
  }
}

function reference(part, d) {
  const { vertices, hole } = part
  assert.equal(vertices.length, 4, 'arc, two flanks and opposite wall')
  const ordered = rotate(
    vertices,
    vertices.findIndex((v) => v.bulge),
  )
  const points = ordered.map((v) => v.point)
  // Orient the measured arc A->B and wall P->Q as a CCW shell for
  // analysis only. The SDK receives the unmodified native geometry.
  const [a, b, p, q] = (hole ? [points[1], points[0], points[3], points[2]] : points).map(
    ([x, y]) => [lift(x), lift(y)],
  )
  const u = sub(b, a)
  const v = sub(q, p)
  assert.ok(dot(u, v) < 0n, 'opposing wall')
  if (d > 0) {
    assert.notEqual(cross(u, v), 0n, 'first writeback must exercise nonparallel supports')
    // The wall spans the chord and both flanks widen toward it. Each
    // surviving lobe can reach the wall along the chord normal.
    const right = sub(p, b)
    const left = sub(a, q)
    assert.ok(dot(u, right) > 0n && dot(u, left) > 0n, 'two outward flanks')
    assert.ok(
      cross(u, right) > 0n && cross(right, v) > 0n && cross(v, left) > 0n && cross(left, u) > 0n,
      'convex straight envelope',
    )
  }

  // C-P = (A+B-2P)/2 - (1-k²) J(B-A)/(4k), k = |bulge|.
  // Keep the common denominator through the wall projection. The gap
  // h-R-2d is much smaller than one ULP of either h or R.
  const k = lift(Math.abs(ordered[0].bulge))
  const den = 4n * k * unit
  const perp = [-u[1], u[0]]
  const center = a.map(
    (x, i) => 2n * k * unit * (x + b[i] - 2n * p[i]) - (unit ** 2n - k ** 2n) * perp[i],
  )
  const height = cross(v, center)
  assert.ok(height > 0n)
  const wall = root(dot(v, v))
  const chord = root(dot(u, u))
  const hMin = height / (den * (wall + 1n))
  const hMax = height / (den * wall) + 1n
  const factor = unit ** 2n + k ** 2n
  const rMin = (chord * factor) / den
  const rMax = ((chord + 1n) * factor) / den + 1n
  const lo = hMin - rMax - 2n * lift(d)
  const hi = hMax - rMin - 2n * lift(d)
  assert.ok(lo > 0n || hi < 0n, 'strict side of wall contact')
  const gap = real(lo)
  assert.equal(real(hi), gap, 'resolved clearance')

  // Half the separation is sqrt((R+d)² - (h-d)²) = sqrt(-gap*(h+R)).
  const cut = hi < 0n ? real(root(-hi * (hMin + rMin))) : 0
  if (hi < 0n) assert.equal(real(root(-lo * (hMax + rMax)) + 1n), cut, 'resolved cut')
  const tangent = v.map((x) => Number(x) / Number(wall))
  const normal = [-tangent[1], tangent[0]]
  const along = real(dot(v, center) / (den * wall))
  const foot = shift(p.map(real), tangent, along)
  const middle = shift(foot, normal, d)

  // Check the finite supports. The radial foot of a clockwise minor arc
  // is on the left of its chord. Both shifted flanks must clear each tip.
  const circle = shift(foot, normal, real(hMin))
  const [A, B, P, Q] = [a, b, p, q].map((point) => point.map(real))
  assert.ok(along > cut && along + cut < real(wall), 'feet inside the finite wall')
  for (const t of [-cut, cut]) {
    const tip = shift(middle, tangent, t)
    const ray = sub(tip, circle)
    const radial = shift(circle, ray, real(rMin) / Math.hypot(...ray))
    assert.ok(cross(sub(B, A), sub(radial, A)) > 0, 'foot inside the original arc')
    for (const [from, to] of [
      [B, P],
      [Q, A],
    ]) {
      const edge = sub(to, from)
      assert.ok(cross(edge, sub(tip, from)) > d * Math.hypot(...edge), 'clear of both flanks')
    }
  }
  return { gap, cut, middle, tangent, normal }
}

function checkSplit(parts, { cut, middle, tangent, normal }) {
  const along = (p) => dot(sub(p, middle), tangent)
  const lobes = parts.map(({ vertices }) => {
    const i = vertices.findIndex((v) => v.bulge)
    const b = vertices[i].bulge
    const chord = sub(vertices[(i + 1) % vertices.length].point, vertices[i].point)
    // Monotonicity makes the projected extrema of the native arcs vertices.
    assert.ok(
      (1 - b * b) * Math.abs(dot(chord, tangent)) > Math.abs(2 * b * dot(chord, normal)),
      'monotone arc along the measured wall',
    )
    return vertices.map((v) => v.point).sort((a, b) => along(a) - along(b))
  })
  lobes.sort((a, b) => along(a[0]) - along(b[0]))
  const lower = lobes[0].at(-1)
  const upper = lobes[1][0]
  const separation = along(upper) - along(lower)
  assert.ok(separation > 0, `tip separation ${separation}, expected ${2 * cut}`)
  near(separation, 2 * cut, 'projected separation', 1e-12)
  near(Math.hypot(...sub(upper, lower)), 2 * cut, 'tip distance', 1e-12)
  for (const [tip, t] of [
    [lower, -cut],
    [upper, cut],
  ]) {
    near(Math.hypot(...sub(tip, shift(middle, tangent, t))), 0, 'finite wall/arc intersection')
  }
}

for (const hole of [false, true]) {
  for (let start = 0; start < 4; start++) {
    for (const d of [0.5482686986376645, 0.5482686986376646]) {
      const direction = hole ? 'dilate complement' : 'erode'
      test(`tilted wall ${direction} start=${start} refeed d=${d}`, async () => {
        const first = await offset(source(hole, start), hole, firstStep)
        const input = channels(first, hole, firstStep)
        assert.equal(input.length, 1, 'connected first step')
        const expected = reference(input[0], d)
        const contours = first.contours.map(({ closed, vertices }) => ({
          closed,
          vertices: rotate(vertices, start % vertices.length),
        }))
        const result = await offset(contours, hole, d)
        const parts = channels(result, hole, firstStep + d)
        const open = expected.gap > 0
        assert.equal(parts.length, open ? 1 : 2, `measured input gap ${expected.gap}`)
        if (!open) return checkSplit(parts, expected)
        const actual = reference(parts[0], 0)
        assert.ok(actual.gap > 0, 'the returned native arc must strictly clear the wall')
        near(actual.gap, expected.gap, 'written clearance', 16 * Number.EPSILON * Math.sqrt(13))
      })
    }
  }
}
