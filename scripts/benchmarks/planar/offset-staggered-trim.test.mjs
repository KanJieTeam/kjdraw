import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

function source(sign, s, { rotated, vertical }) {
  const ring = (points, bulge = 0) => ({
    closed: true,
    vertices: points.map(([x, y]) => ({ point: [x * s, y * s, 0], bulge })),
  })
  const box = (w, dir) => ring([-1, 1, 1, -1].map((x, i) => [x * w, (i < 2 ? -w : w) * dir]))
  const sites = [
    [0, -5],
    [4, 3],
    [0, 5],
    [-4, 3],
  ]
  // Changing the diameter alone keeps the original centers and moves the seams.
  const [dx, dy] = vertical ? [0, 1] : [1, 0]
  const disks = sites.map((site) => {
    const [x, y] = rotated ? [-site[1], site[0]] : site
    return ring(
      [
        [x - dx, y - dy],
        [x + dx, y + dy],
      ],
      sign,
    )
  })
  // A radius-24s frame exceeds the SDK's absolute precision budget.
  return [...(sign > 0 ? [box(16, 1)] : []), box(10, -sign), ...disks]
}

const unit = 1n << 192n
const lift = (x) => BigInt(x * Number(unit))
const real = (x) => Number(x) / Number(unit)
const sub = ([x, y], [u, v]) => [x - u, y - v]
const norm2 = ([x, y]) => x * x + y * y
const cross = ([x, y], [u, v]) => x * v - y * u

function root(n) {
  assert.ok(n > 0n)
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const y = (x + n / x) / 2n
    if (y >= x) return x
    x = y
  }
}

// Normalize to a CCW face. At a diameter seam both finite arcs can reach
// the central neighborhood even when only one contains the origin's ray.
function supports(vertices, sign, step, gap) {
  const arcs = []
  const reach2 = lift(step + 8 * gap) ** 2n
  for (const [i, v] of vertices.entries()) {
    if (!v.bulge) continue
    const k = lift(sign * v.bulge)
    assert.ok(k > 0n && k <= unit)
    const ends = [v, vertices[(i + 1) % vertices.length]]
    if (sign > 0) ends.reverse()
    const [a, b] = ends.map(({ point }) => point.slice(0, 2).map(lift))
    const [dx, dy] = sub(b, a)
    const f = unit * unit - k * k
    const den = 4n * k * unit
    const c = [a[0] + dx / 2n + (dy * f) / den, a[1] + dy / 2n - (dx * f) / den]
    const on = (p) => cross(sub(a, c), sub(p, c)) < 0n && cross(sub(p, c), sub(b, c)) < 0n
    if (!on([0n, 0n]) && norm2(a) > reach2 && norm2(b) > reach2) continue
    const r = root(norm2(sub(a, c))) + lift(step)
    assert.ok(norm2(c) > r * r, 'positive clearance at origin')
    arcs.push({ c, r, on })
  }
  return sign < 0 ? arcs : arcs.reverse()
}

function reference(arcs, gap) {
  const tips = []
  const local2 = lift(8 * gap) ** 2n
  for (const [i, b] of arcs.entries()) {
    const a = arcs.at(i - 1)
    const [x, y] = sub(b.c, a.c)
    const z = x * x + y * y
    // Only a diameter seam has centers this close. Distinct neighbors
    // are at least sqrt(20)s apart in the nominal geometry.
    if (z < local2) continue
    const p = z + a.r ** 2n - b.r ** 2n
    const disc = 4n * z * a.r ** 2n - p * p
    assert.ok(disc > (a.r * b.r) ** 2n, 'transverse intersection')
    const q = root(disc)
    const tip = [a.c[0] + (x * p - y * q) / (2n * z), a.c[1] + (y * p + x * q) / (2n * z)]
    assert.ok(norm2(tip) < local2, 'local root')
    assert.ok(a.on(tip) && b.on(tip), 'intersection on both finite arcs')
    for (const other of arcs) {
      if (other !== a && other !== b && other.on(tip)) {
        assert.ok(norm2(sub(tip, other.c)) > other.r ** 2n)
      }
    }
    tips.push({ point: tip, r: real(b.r) })
  }
  assert.equal(tips.length, 4, 'four non-seam intersections')
  let area = 0
  const chords = tips.map(({ point: a, r }, i) => {
    const b = tips[(i + 1) % 4].point
    const chord = real(root(norm2(sub(b, a))))
    // Circular segment from the chord, relative remainder O((chord/r)²).
    assert.ok(chord < r * 1e-12)
    area += real(cross(a, b) / unit) / 2 - chord ** 3 / (12 * r)
    return chord
  })
  assert.ok(area > 0)
  return { area, shortest: Math.min(...chords), tips: tips.map(({ point }) => point.map(real)) }
}

function checkIsland({ vertices, area }, sign, ref) {
  assert.equal(vertices.length, 4, 'retain all four arcs')
  const rows = sign < 0 ? vertices : [...vertices].reverse()
  let measured = 0
  for (const [i, { point, bulge }] of vertices.entries()) {
    const next = vertices[(i + 1) % 4].point
    const chord = Math.hypot(...sub(next, point))
    assert.ok(chord > tolerance && sign * bulge > 0, 'writable native arc')
    measured += cross(point, next) / 2 + (chord ** 2 * bulge) / 3
  }
  for (const a of [-sign * area, -sign * measured]) {
    assert.ok(Math.abs(a / ref.area - 1) < 1e-8, `central area ${a} vs ${ref.area}`)
  }
  const near = (v, p) => Math.hypot(...sub(v.point, p)) < ref.shortest * 1e-8
  const start = rows.findIndex((v) => near(v, ref.tips[0]))
  assert.ok(start >= 0 && ref.tips.every((p, i) => near(rows[(start + i) % 4], p)), 'arc tips')
}

const cases = [
  [16384, 48],
  [16384, 64],
  [16384, 96],
  [16384, 96, { shift: 3 }],
  [16384, 128],
  [32768, 96],
  [32768, 128],
  [32768, 256],
  ...[64, 96, 128, 256].map((m) => [16384, m, { rotated: true }]),
  ...[64, 69, 96, 128].map((m) => [16384, m, { vertical: true }]),
  ...[72, 256].map((m) => [32768, m, { vertical: true }]),
  [16384, 96, { vertical: true, reorder: true }],
  [16384, 96, { vertical: true, firstScale: 3.25 }],
  [32768, 256, { vertical: true, firstScale: 3.25 }],
]
for (const sign of [-1, 1]) {
  const direction = sign < 0 ? 'inset' : 'complement'
  for (const [s, m, options = {}] of cases) {
    const { shift = 0, rotated, vertical, reorder = false, firstScale = 3.125 } = options
    const horizontal = rotated ? 'rotation=90' : `shift=${shift}`
    const variant = vertical ? `vertical reorder=${reorder} first=${firstScale}` : horizontal
    test(`staggered trim ${direction} s=${s} m=${m} ${variant}`, async () => {
      const faces = (out) => out.contours.filter((c) => c.hole === sign > 0)
      const first = await offset(source(sign, s, options), sign * firstScale * s)
      const main = faces(first).reduce((a, b) => (Math.abs(a.area) > Math.abs(b.area) ? a : b))
      const gap = m * 2 ** -36
      const step = (4 - firstScale) * s - gap
      // Rotate whole vertices so each outgoing bulge stays with its start point.
      const walk = main.vertices.slice(shift).concat(main.vertices.slice(0, shift))
      const arcs = supports(walk, sign, step, gap)
      assert.equal(arcs.length, rotated || vertical ? 6 : 4, 'local first-step supports')
      const ref = reference(arcs, gap)
      const feed = first.contours.map((c) => ({
        closed: c.closed,
        vertices: c === main ? walk : c.vertices,
      }))
      if (reorder) feed.push(feed.shift())
      if (m <= 64) {
        assert.ok(ref.shortest > 0 && ref.shortest < tolerance)
        await assert.rejects(
          offset(feed, sign * step),
          (e) =>
            e instanceof KJValidationError &&
            e.details?.status === 'refused' &&
            ['precision_exhausted', 'validation_failed'].includes(e.details.code) &&
            e.message === 'Contour operation refused: World writeback collapsed a boundary edge',
          `live chord of length ${ref.shortest} requires explicit refusal`,
        )
        return
      }
      assert.ok(ref.shortest > tolerance)
      const out = await offset(feed, sign * step)
      const parts = faces(out)
      assert.equal(out.contours.length, 3 + Number(sign > 0))
      assert.equal(parts.length, 3, 'two corners and the central island')
      assert.ok(parts.every((c) => c.closed && -sign * c.area > 0))
      const central = parts.filter((c) => c.vertices.every((v) => Math.hypot(...v.point) < 1))
      assert.equal(central.length, 1)
      checkIsland(central[0], sign, ref)
    })
  }
}
