import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const first = 3.8
const remaining = 4 - first
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

function source(centers, sign) {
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
    ring(sign < 0 ? box : box.reverse()),
    ...centers.map(([x, y]) => disk(x, y, 1, sign)),
  ]
  if (sign > 0) contours.unshift(disk(0, 0, 24, 1))
  return contours
}

// Lift the actual binary64 coordinates, bulges and steps before any
// subtraction. Keep 192 fractional bits through the circle intersections.
const unit = 1n << 192n
const lift = (x) => BigInt(x * Number(unit))
const real = (x) => Number(x) / Number(unit)
const sub = ([x, y], [u, v]) => [x - u, y - v]
const cross = ([x, y], [u, v]) => x * v - y * u
const norm2 = ([x, y]) => x * x + y * y
const length = (a, b) => Math.hypot(...sub(a, b))

function root(n) {
  assert.ok(n > 0n, 'transverse cut or positive radius')
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const y = (x + n / x) / 2n
    if (y >= x) return x
    x = y
  }
}

// The central contour has been put in CCW order. Each clockwise arc
// runs from A to B with bulge -k. Its radius grows on the second step.
function supports(rows) {
  return rows.map(([x, y, bulge], i) => {
    const a = [lift(x), lift(y)]
    const b = rows[(i + 1) % 3].slice(0, 2).map(lift)
    const [dx, dy] = sub(b, a)
    const k = lift(-bulge)
    const f = unit ** 2n - k * k
    const den = 4n * k * unit
    const center = [a[0] + dx / 2n + (dy * f) / den, a[1] + dy / 2n - (dx * f) / den]
    return { a, b, center, radius: root(norm2(sub(a, center))) }
  })
}

function tip(a, b) {
  const [x, y] = a.center
  const [dx, dy] = sub(b.center, a.center)
  const z = dx * dx + dy * dy
  const p = z + a.radius ** 2n - b.radius ** 2n
  const q = root(4n * z * a.radius ** 2n - p * p)
  const point = [x + (dx * p - dy * q) / (2n * z), y + (dy * p + dx * q) / (2n * z)]
  for (const arc of [a, b]) {
    if (!arc.a) continue
    const ray = sub(point, arc.center)
    assert.ok(
      cross(sub(arc.a, arc.center), ray) < 0n && cross(ray, sub(arc.b, arc.center)) < 0n,
      'intersection belongs to both finite input arcs',
    )
  }
  return point
}

function segment(chord, r) {
  const t = 2 * Math.asin(chord / (2 * r))
  const diff = t < 0.01 ? (t ** 3 / 6) * (1 - (t * t) / 20 + t ** 4 / 840) : t - Math.sin(t)
  return (r * r * diff) / 2
}

function reference(arcs, step) {
  const expanded = arcs.map((a) => ({ ...a, radius: a.radius + lift(step) }))
  const tips = expanded.map((a, i) => tip(expanded.at(i - 1), a))
  // At extinction every near intersection crosses the third disk.
  // Test all three powers before converting the tiny tips to Number.
  const powers = tips.map((point, i) => {
    const third = expanded[(i + 1) % 3]
    return norm2(sub(point, third.center)) - third.radius ** 2n
  })
  const guard = (unit ** 2n) >> 100n
  if (powers.every((p) => p < -guard)) return null
  assert.ok(
    powers.every((p) => p > guard),
    'three exposed arc intersections',
  )
  const points = tips.map((p) => p.map(real))
  const radii = expanded.map((a) => real(a.radius))
  const chords = points.map((p, i) => length(p, points[(i + 1) % 3]))
  const area = points.reduce(
    (sum, p, i) => sum + cross(p, points[(i + 1) % 3]) / 2 - segment(chords[i], radii[i]),
    0,
  )
  assert.ok(area > 0, 'positive three-arc pocket')
  return { points, radii, area, shortest: Math.min(...chords) }
}

function near(actual, expected, limit, label) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function checkPocket({ vertices, hole, area }, ref) {
  assert.equal(vertices.length, 3, 'three native arcs')
  const rows = vertices.map(({ point: [x, y], bulge }, i) => [
    x,
    y,
    hole ? -vertices.at(i - 1).bulge : bulge,
  ])
  if (hole) rows.reverse()
  const limit = ref.shortest * 1e-12
  const start = rows.findIndex((p) => length(p, ref.points[0]) <= limit)
  assert.ok(start >= 0, 'first pairwise intersection')
  const ordered = rows.slice(start).concat(rows.slice(0, start))
  let measured = 0
  for (const [i, p] of ordered.entries()) {
    const q = ordered[(i + 1) % 3]
    const chord = length(p, q)
    const k = p[2]
    assert.ok(chord > tolerance && k < 0 && k > -1, 'writable clockwise arc')
    near(length(p, ref.points[i]), 0, limit, 'arc endpoint')
    const expected = -Math.tan(Math.asin(chord / (2 * ref.radii[i])) / 2)
    near(k, expected, Math.abs(expected) * 1e-12, 'bulge')
    // Reintegrate the written signed bulge without subtracting nearly
    // equal angles for the shallow arcs.
    const t = 4 * Math.atan(k)
    const r = (chord * (1 + k * k)) / (4 * k)
    measured +=
      cross(p, q) / 2 +
      (Math.abs(k) < 1e-4
        ? chord * chord * k * (1 / 3 + (k * k) / 15)
        : (r * r * (t - Math.sin(t))) / 2)
  }
  near(hole ? -area : area, ref.area, ref.area * 1e-12, 'reported pocket area')
  near(measured, ref.area, ref.area * 1e-12, 'integrated pocket area')
  return ordered
}

// Reflect either upper corner to the right. The far intersection of the
// two equal disks lies on the ray through their midpoint (both |C|=5).
function corner([x, y], w, r) {
  const a = [w, y + Math.sqrt(r * r - (w - Math.abs(x)) ** 2)]
  const b = [Math.sqrt(r * r - (w - 5) ** 2), w]
  const mid = [Math.abs(x) / 2, (y + 5) / 2]
  const far = mid.map((v) => v * (1 + Math.sqrt(1 + (r * r - 25) / norm2(mid))))
  const poly = [a, [w, w], b, far]
  return (
    poly.reduce((sum, p, i) => sum + cross(poly.at(i - 1), p) / 2, 0) -
    segment(length(a, far), r) -
    segment(length(b, far), r)
  )
}

function check(out, centers, sign, depth, ref) {
  const complement = sign > 0
  const faces = out.contours.filter((c) => c.hole === complement)
  const frame = out.contours.filter((c) => c.hole !== complement)
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(faces.length, ref ? 3 : 2, 'two upper regions plus any surviving pocket')
  assert.ok(faces.every((c) => c.closed && sign * c.area < 0))
  assert.equal(frame.length, Number(complement))
  const outer = complement ? Math.PI * (24 + depth) ** 2 : 0
  if (complement) {
    assert.ok(frame[0].closed)
    near(frame[0].area, outer, 5e-12, 'outer circle')
  }
  const w = 10 - depth
  let sum = ref?.area ?? 0
  for (const [i, side] of [-1, 1].entries()) {
    const index = faces.findIndex((c) =>
      c.vertices.some((v) => length(v.point, [side * w, w]) < 1e-12),
    )
    assert.ok(index >= 0, 'distinct side region')
    const expected = corner(centers[i], w, 1 + depth)
    near(faces.splice(index, 1)[0].area, -sign * expected, 1e-12, 'side area')
    sum += expected
  }
  near(out.area, outer - sign * sum, 5e-12, 'filled area')
  if (ref) return checkPocket(faces[0], ref)
}

// Both actual critical distances lie strictly between remaining and its
// next binary64 neighbor. Adding either step to 3.8 rounds to 4.
const steps = [
  ['live', remaining - 2 ** -24],
  ['live', remaining - 2 ** -30],
  ['live', remaining - 2 ** -31],
  ['extinct', remaining + 2 ** -55],
  ['extinct', remaining + 2 ** -24],
  ['short', remaining - 2 ** -32],
  ['short', 0.2],
  ['short', remaining],
]
for (const left of [
  [-3, -4],
  [-4, -3],
]) {
  const centers = [left, [3, -4], [0, 5]]
  const disks = centers.map((p) => ({ center: p.map(lift), radius: unit }))
  for (const sign of [-1, 1]) {
    const direction = sign < 0 ? 'inset' : 'complement'
    for (const [state, step] of steps) {
      test(`staggered refeed ${left} ${direction} ${state} step=${step}`, async () => {
        const initial = await offset(source(centers, sign), sign * first)
        const rows = check(initial, centers, sign, first, reference(disks, first))
        const ref = reference(supports(rows), step)
        const feed = initial.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        if (state === 'short') {
          assert.ok(ref && ref.shortest < tolerance, 'live pocket below writeback threshold')
          await assert.rejects(offset(feed, sign * step), (e) => {
            assert.ok(e instanceof KJValidationError)
            assert.equal(e.details?.status, 'refused')
            assert.match(e.message, /World writeback collapsed a boundary edge/)
            return true
          })
          return
        }
        if (state === 'live') assert.ok(ref && ref.shortest > tolerance, 'writable pocket')
        else assert.equal(ref, null, 'triple intersection has passed')
        check(await offset(feed, sign * step), centers, sign, first + step, ref)
      })
    }
  }
}
