import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const w = 2 ** -25
const half = w / 2
const delta = 2 ** -52
const r = 1 - w

function source(scale, hole) {
  const ring = (rows) => ({
    closed: true,
    vertices: rows.map(([x, y, bulge = 0]) => ({
      point: scale === 1 ? [x, y, 0] : [3 * x - 4 * y, 4 * x + 3 * y, 0],
      bulge,
    })),
  })
  const bottom = scale === 1 ? -1 + 2 ** -53 : -1
  const channel = ring(
    hole
      ? [
          [0, r, 1],
          [0, -r],
          [-1, bottom],
          [-1, 1],
        ]
      : [
          [0, -r, -1],
          [0, r],
          [-1, 1],
          [-1, bottom],
        ],
  )
  if (!hole) return [channel]
  return [
    ring([
      [-4, 0, 1],
      [4, 0, 1],
    ]),
    channel,
  ]
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const cross = (a, b) => a[0] * b[1] - a[1] * b[0]
const perp = ([x, y]) => [-y, x]
const move = (p, v, t) => [p[0] + t * v[0], p[1] + t * v[1]]
const length = (v) => Math.hypot(v[0], v[1])

// Normalize only for measurement. In CCW order the concave arc comes
// first, then the upper flank, descending wall and lower flank.
function readArc({ vertices }, hole) {
  const i = vertices.findIndex((v) => v.bulge !== 0)
  assert.notEqual(i, -1, 'missing native arc')
  assert.equal(vertices.filter((v) => v.bulge !== 0).length, 1)
  const bulge = hole ? -vertices[i].bulge : vertices[i].bulge
  assert.ok(bulge < 0 && bulge >= -1, 'inward minor arc')
  const points = vertices.map((_, j) => {
    const index = i + (hole ? 1 - j : j)
    return vertices[(index + vertices.length) % vertices.length].point
  })
  return { points, bulge }
}

// Lift before any subtraction. All binary64 supports here fit this grid.
// Divide only after exact sign tests, including for squared quantities
// too large to cast directly to Number.
const unit = 1n << 96n
const lift = (x) => BigInt(x * Number(unit))
const ratio = (n, d) => Number((n << 160n) / d) / 2 ** 160

function clearance({ points, bulge }, step) {
  assert.equal(points.length, 4, 'a channel needs two flanks and a wall')
  const [a, b, u, v] = points.map(([x, y]) => [lift(x), lift(y)])
  const k = lift(bulge)
  const chord = sub(b, a)
  const wall = sub(v, u)
  const wall2 = dot(wall, wall)
  // H is center-to-wall distance and R is radius. Clear 4k from
  // C-U = (A+B-2U)/2 + (1-k²)perp(B-A)/(4k), then square.
  const det =
    2n * k * unit * (cross(wall, sub(a, u)) + cross(wall, sub(b, u))) +
    (unit ** 2n - k ** 2n) * dot(wall, chord)
  assert.ok(det < 0n, 'center on the inner side of the wall')
  const h2 = det ** 2n
  const r2 = wall2 * dot(chord, chord) * (unit ** 2n + k ** 2n) ** 2n
  const den = 16n * k ** 2n * wall2 * unit ** 4n
  const d2 = lift(step) ** 2n * (den / unit ** 2n)
  assert.ok(h2 > r2 && h2 > d2, 'strictly open input')

  // The next gap is H-R-2d. Compare J = H²-R²-4d² with 4dR
  // before squaring. Rationalize the small difference for the tips.
  const j = h2 - r2 - 4n * d2
  const excess = j ** 2n - 16n * d2 * r2
  const open = j > 0n && excess > 0n
  const touch = j >= 0n && excess === 0n
  const height = Math.sqrt(ratio(h2, den))
  const radius = Math.sqrt(ratio(r2, den))
  const diff =
    j > 0n
      ? ratio(excess, den ** 2n) / (ratio(j, den) + 4 * step * radius)
      : ratio(j, den) - 4 * step * radius
  const gap = diff / (height + radius + 2 * step)
  const cut = open || touch ? 0 : Math.sqrt(-gap * (height + radius))
  return { open, touch, gap, cut, height, radius }
}

function shifted(p, q, d) {
  const [x, y] = sub(q, p)
  const size = Math.hypot(x, y)
  const t = [x / size, y / size]
  const n = perp(t)
  return { p: move(p, n, d), t, n }
}

// Intersect each inset flank with the wall and the expanded circle.
// Of the two circle roots, take the one on the wall side of the foot.
function flank(line, wall, center, radius) {
  const s = cross(sub(wall.p, line.p), wall.t) / cross(line.t, wall.t)
  const corner = move(line.p, line.t, s)
  const h = dot(sub(center, line.p), line.n)
  const foot = move(center, line.n, -h)
  const along = dot(sub(corner, foot), line.t)
  const root = Math.sqrt((radius - h) * (radius + h))
  assert.ok(Math.abs(along) > root && root > 0, 'flank reaches the circle')
  return { corner, end: move(foot, line.t, Math.sign(along) * root) }
}

function reference(input, hole, d) {
  const arc = readArc(input, hole)
  const { open, touch, gap, cut, height, radius } = clearance(arc, d)
  const {
    points: [a, b, u, v],
    bulge: k,
  } = arc
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const center = move(mid, perp(sub(b, a)), (1 - k * k) / (4 * k))
  const wall = shifted(u, v, d)
  const expanded = radius + d
  const upper = flank(shifted(b, u, d), wall, center, expanded)
  const lower = flank(shifted(v, a, d), wall, center, expanded)
  const foot = move(center, wall.n, d - height)
  // Both intersections (or the closest pair) must lie on finite supports.
  for (const sign of [-1, 1]) {
    const point = move(foot, wall.t, sign * cut)
    const ray = sub(point, center)
    assert.ok(dot(sub(point, upper.corner), wall.t) > 0)
    assert.ok(dot(sub(lower.corner, point), wall.t) > 0)
    assert.ok(cross(sub(a, center), ray) < 0 && cross(ray, sub(b, center)) < 0)
  }
  const rings = open
    ? [[lower.end, upper.end, upper.corner, lower.corner]]
    : [
        [lower.end, move(foot, wall.t, cut), lower.corner],
        [move(foot, wall.t, -cut), upper.end, upper.corner],
      ]
  return { open, touch, gap, cut, center, radius: expanded, wall, rings }
}

function near(value, target, limit, label) {
  assert.ok(Math.abs(value - target) <= limit, `${label} ${value} vs ${target}`)
}

// Support area is the polygon of analytic intersections minus the
// circular segment. Separately integrate the returned vertices and bulge.
function checkPart(part, expected, ref) {
  assert.ok(part.closed && (part.hole ? part.area < 0 : part.area > 0))
  const { points, bulge } = readArc(part, part.hole)
  assert.equal(points.length, expected.length)
  for (const [i, p] of points.entries()) {
    near(length(sub(p, expected[i])), 0, tolerance, `endpoint ${i}`)
    assert.ok(length(sub(p, points.at(i - 1))) > tolerance, 'writable edge')
  }
  const [a, b] = expected.map((p) => sub(p, ref.center))
  const sweep = Math.atan2(-cross(a, b), dot(a, b))
  assert.ok(sweep > 0 && sweep <= Math.PI)
  near(bulge, -Math.tan(sweep / 4), tolerance / ref.radius, 'arc bulge')
  for (const fraction of [0, 0.5, 1]) {
    const chord = sub(points[1], points[0])
    const p = move(points[0], chord, fraction)
    const sample = fraction === 0.5 ? move(p, perp(chord), -bulge / 2) : p
    near(length(sub(sample, ref.center)), ref.radius, tolerance, 'expanded circle')
  }
  const polygon = expected.reduce((sum, p, i) => sum + cross(expected.at(i - 1), p), 0) / 2
  const area = polygon - (ref.radius ** 2 * (sweep - Math.sin(sweep))) / 2
  assert.ok(area > 0, 'positive support area')
  const signed = part.hole ? -area : area
  near(part.area, signed, 4 * ref.radius * tolerance, 'ring area')
  near(measuredArea(part.vertices), signed, 4 * ref.radius * tolerance, 'integrated area')
  return signed
}

function check(out, hole, ref, frameRadius) {
  const parts = out.contours.filter((c) => c.hole === hole)
  const frames = out.contours.filter((c) => c.hole !== hole)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(frames.length, Number(hole))
  assert.equal(parts.length, ref.rings.length, `signed channel clearance ${ref.gap}`)
  const position = (p) => dot(sub(p, ref.wall.p), ref.wall.t)
  if (ref.open) {
    const actual = clearance(readArc(parts[0], hole), 0)
    assert.ok(actual.open, 'written wall and arc must strictly clear each other')
    near(actual.gap, ref.gap, 2 * tolerance, 'opening')
  } else {
    const middle = (part) =>
      part.vertices.reduce((s, v) => s + position(v.point), 0) / part.vertices.length
    parts.sort((a, b) => middle(b) - middle(a))
    const lower = readArc(parts[0], hole).points[1]
    const upper = readArc(parts[1], hole).points[0]
    if (ref.touch) assert.deepEqual(lower, upper, 'shared tip')
    else assert.ok(position(lower) > position(upper), 'strictly separated tips')
    near(length(sub(lower, upper)), 2 * ref.cut, 2 * tolerance, 'actual tip separation')
  }
  let total = 0
  if (hole) {
    total = Math.PI * frameRadius ** 2
    near(frames[0].area, total, 1e-10, 'enclosing disk')
  }
  for (const [i, part] of parts.entries()) total += checkPart(part, ref.rings[i], ref)
  near(out.area, total, 8 * ref.radius * tolerance, 'filled area')
}

function sqrtFloor(n) {
  assert.ok(n > 0n)
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const next = (x + n / x) / 2n
    if (next >= x) return x
    x = next
  }
}

// Both neighbours of 2^-51 fall off the 2^-100 grid. Lift the actual
// vertices, bulge and step before projecting onto either nearly tangent flank.
function tinyReference(part, hole, d) {
  const arc = readArc(part, hole)
  const { gap, radius } = clearance(arc, 0)
  assert.ok(gap - 2 * d > 10 * tolerance, 'wide open after the tiny inset')
  const scale = 1n << 160n
  const fixed = (x) => BigInt(x * Number(scale))
  const real = (x) => Number(x) / Number(scale)
  const step = fixed(d)
  const [a, b, u, v] = arc.points.map(([x, y]) => [fixed(x), fixed(y)])
  const k = fixed(arc.bulge)
  const chord = sub(b, a)
  assert.notEqual(cross(chord, sub(v, u)), 0n, 'nonparallel chord and wall')
  const center = perp(chord).map(
    (n, i) => (a[i] + b[i]) / 2n + (n * (scale ** 2n - k ** 2n)) / (4n * k * scale),
  )
  const wall = shifted(arc.points[2], arc.points[3], d)

  // From the original endpoint P, point t toward the wall and n inward.
  // With C-P = x*t + h*n, P+d*n+s*t lies on the expanded circle when
  // s²-2xs = 2d(R+h). Only the positive root reaches the surviving flank.
  function intersect(p, corner, sign) {
    const edge = sub(corner, p)
    const size = sqrtFloor(dot(edge, edge))
    const normal = perp(edge).map((z) => sign * z)
    const radial = sub(center, p)
    const x = dot(radial, edge) / size
    const h = dot(radial, normal) / size
    const radiusFixed = sqrtFloor(dot(radial, radial))
    const s = x + sqrtFloor(x * x + 2n * step * (radiusFixed + h))
    assert.ok(h > 0n && real(s) > 10 * tolerance && s < size, 'resolvable arc endpoint shift')
    const end = p.map((z, i) => real(z + (step * normal[i] + s * edge[i]) / size))
    const direction = edge.map(real)
    const t = cross(sub(wall.p, end), wall.t) / cross(direction, wall.t)
    assert.ok(t > 0, 'positive remaining flank')
    return [end, move(end, direction, t)]
  }
  const [lower, bottom] = intersect(a, v, -1n)
  const [upper, top] = intersect(b, u, 1n)
  return {
    open: true,
    gap: gap - 2 * d,
    center: center.map(real),
    radius: radius + d,
    wall,
    rings: [[lower, upper, top, bottom]],
  }
}

for (const hole of [false, true]) {
  const offset = (contours, d) =>
    computePlanarContours({
      operation: 'offset',
      contours,
      distance: hole ? d : -d,
      tolerance,
    })
  for (const [name, scale, first, next] of [
    ['axis quarter', 1, w / 4, w / 4 + delta],
    ['axis near', 1, half - delta, 2 * delta],
    ['rotated quarter', 5, w / 4, w / 4 + delta],
    ['rotated near', 5, half - delta, 2 * delta],
    ['axis decimal', 1, 1e-8, half - 1e-8],
    ['axis dyadic', 1, 2 ** -28, 3 * 2 ** -28],
  ]) {
    test(`channel readback ${name} ${hole ? 'dilate complement' : 'erode'}`, async () => {
      const input = source(scale, hole)
      const d1 = scale * first
      const d2 = scale * next
      const initial = reference(input.at(-1), hole, d1)
      assert.ok(initial.open, 'open after step one')
      const out = await offset(input, d1)
      check(out, hole, initial, 4 * scale + d1)

      // First-step rounding can change which side of tangency the next
      // step lands on. Pass through the frame and all vertices unchanged.
      const actual = out.contours.find((c) => c.hole === hole)
      const target = reference(actual, hole, d2)
      const feed = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      check(await offset(feed, d2), hole, target, 4 * scale + d1 + d2)
    })
  }

  const d1 = 2 ** -51
  for (const slope of [2 ** -13, -(2 ** -13)]) {
    for (const [name, d2] of [
      ['nextDown', d1 - 2 ** -104],
      ['exact', d1],
      ['nextUp', d1 + 2 ** -103],
    ]) {
      const direction = hole ? 'dilate complement' : 'erode'
      test(`channel readback tiny ${direction} slope=${slope} ${name}(2^-51)`, async () => {
        const input = source(1, hole)
        const channel = input.at(-1)
        for (const { point } of channel.vertices) {
          if (point[0] !== -1) continue
          point[1] = Math.sign(point[1])
          point[0] = -1 + slope * point[1]
        }
        const initial = tinyReference(channel, hole, d1)
        const out = await offset(input, d1)
        check(out, hole, initial, 4 + d1)

        const actual = out.contours.find((c) => c.hole === hole)
        const target = tinyReference(actual, hole, d2)
        const feed = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        check(await offset(feed, d2), hole, target, 4 + d1 + d2)
      })
    }
  }
}

// At the rotated contact (near -3,-4), a coordinate ULP is at most 2^-50.
// Allow four ULPs for writing both tips. The request tolerance exceeds the
// entire split, so it cannot distinguish contact from these two outcomes.
const contactSlack = 4 * 2 ** -50
const fixedPoint = ([x, y]) => [lift(x), lift(y)]

function checkWallSplit(holes, input, cut) {
  const [, , u, v] = readArc(input, true).points.map(fixedPoint)
  const wall = sub(v, u)
  const lobes = holes.map((hole) => {
    const { points, bulge } = readArc(hole, true)
    const vertices = points.map(fixedPoint)
    const chord = sub(vertices[1], vertices[0])
    const k = lift(bulge)
    // Both endpoint tangents project strictly against the wall. The minor
    // arc turns through less than pi, so its projection decreases throughout.
    const along = (unit ** 2n - k ** 2n) * dot(chord, wall)
    const turn = 2n * k * unit * cross(chord, wall)
    assert.ok(along + turn < 0n && along - turn < 0n, 'monotone native arc')
    return vertices
  })
  const [lower, upper] = lobes.sort((p, q) => Number(dot(wall, sub(q[2], p[2]))))
  assert.ok(dot(wall, sub(lower[2], lower[1])) > 0n, 'lower corner beyond its tip')
  assert.ok(dot(wall, sub(upper[0], upper[2])) > 0n, 'upper corner beyond its tip')
  const span = sub(lower[1], upper[0])
  const projection = dot(span, wall)
  assert.ok(projection > 0n, 'strictly disjoint projected holes')

  // Bound the true separation below by the projection gap and above by
  // the tip distance. Square only after proving the projection positive.
  const expected = lift(2 * cut)
  const slack = lift(contactSlack)
  assert.ok(expected > slack, 'resolvable split')
  assert.ok(projection ** 2n >= (expected - slack) ** 2n * dot(wall, wall), 'wall gap too small')
  assert.ok(dot(span, span) <= (expected + slack) ** 2n, 'tips too far apart')
}

for (const [d2, open] of [
  [1.1377922083822796e-12, true],
  [1.1377922083822798e-12, false],
]) {
  test(`channel readback rotated wall ${open ? 'open' : 'split'} d=${d2}`, async () => {
    const offset = (contours, distance) =>
      computePlanarContours({ operation: 'offset', contours, distance, tolerance })
    const input = source(5, true)
    const d1 = 5 * (half - delta)
    const first = await offset(input, d1)
    check(first, true, reference(input.at(-1), true, d1), 20 + d1)

    // These adjacent binary64 distances bracket tangency of the written
    // supports. Determine the sign with the exact squared comparison first.
    const channel = first.contours.find((c) => c.hole)
    const target = reference(channel, true, d2)
    assert.equal(target.touch, false, 'strict side of contact')
    assert.equal(target.open, open, `signed readback gap ${target.gap}`)
    const feed = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
    const result = await offset(feed, d2)
    check(result, true, target, 20 + d1 + d2)

    const holes = result.contours.filter((c) => c.hole)
    if (!open) return checkWallSplit(holes, channel, target.cut)
    // check() proves the written gap positive. A further half-slack inset
    // must close it, ruling out an unchanged first-step wall or circle.
    const written = readArc(holes[0], true)
    assert.ok(!clearance(written, contactSlack / 2).open, 'written opening exceeds rounding bound')
  })
}
