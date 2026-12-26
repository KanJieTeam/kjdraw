import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const advance = 2 ** -19
const ring = (rows) => ({
  closed: true,
  vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})

function source(r, k, hole) {
  const channel = ring([
    [0, hole ? r : -r, hole ? k : -k],
    [0, hole ? -r : r],
    [-1, hole ? -1 : 1],
    [-1, hole ? 1 : -1],
  ])
  if (!hole) return [channel]
  return [
    ring([
      [-4, 0, 1],
      [4, 0, 1],
    ]),
    channel,
  ]
}

// The left arc has half-chord r, center (c,0) and radius R.
// Its exact support satisfies R-c = r*k and R+c = r/k.
// The shifted wall x=d-1 cuts the radius R+d circle at
// y² = (R+d)² - (1-d+c)² = (2d-1+r*k)(1+r/k).
// The tips are near y=0, well inside the arc and the wall span. The
// sign of the first factor distinguishes an open passage from a split.
// r, k and d are multiples of 2^-53, so the sign is exact even at k=1-2^-53.
const unit = 1n << 53n
const lift = (v) => BigInt(v * Number(unit))
function reference(r, k, d) {
  const a = lift(r)
  const b = lift(k)
  const delta = (2n * lift(d) - unit) * unit + a * b
  if (delta < 0n) return { state: 'open' }
  if (delta === 0n) return { state: 'touch', y: 0 }
  const y2 = Number(delta * (a + b)) / Number(unit * unit * b)
  return { state: 'split', y: Math.sqrt(y2) }
}

// A single output ring can still pinch at y=0. Test the wall point there
// against the emitted arc's circle with the exact bulge power predicate.
// The extra bits cover the smaller x coordinates of the trimmed endpoints.
function checkOpening(vertices) {
  const scale = 1n << 128n
  const exact = (v) => BigInt(v * Number(scale))
  const spans = vertices
    .map((v, i) => [v, vertices[(i + 1) % vertices.length]])
    .filter(([a, b]) => a.point[1] * b.point[1] <= 0)
  const wall = spans.find(([a, b]) => !a.bulge && a.point[0] === b.point[0])
  assert.ok(wall, 'vertical wall through the channel')
  const x = exact(wall[0].point[0])
  const arcs = spans.filter(([a]) => a.bulge)
  assert.ok(arcs.length, 'arc through the channel')
  for (const [a, b] of arcs) {
    const k = exact(a.bulge)
    const u = exact(a.point[0]) - x
    const v = exact(a.point[1])
    const p = exact(b.point[0]) - x
    const q = exact(b.point[1])
    const power = 2n * k * scale * (u * p + v * q) - (scale ** 2n - k * k) * (u * q - v * p)
    assert.ok(k * power > 0n, 'strict clearance between the wall and the returned arc')
  }
}

function bounds({ vertices, closed, area }, hole, tolerance) {
  assert.ok(closed && (hole ? area < 0 : area > 0))
  const points = new Set()
  let arcs = 0
  for (const [i, { point: p, bulge: b }] of vertices.entries()) {
    points.add(p.join(','))
    const q = vertices[(i + 1) % vertices.length].point
    const dx = q[0] - p[0]
    const dy = q[1] - p[1]
    assert.ok(Math.hypot(dx, dy) > tolerance, 'writable edge')
    if (!b) continue
    arcs++
    assert.ok(hole ? b > 0 : b < 0, 'concave circular boundary')
    // The endpoint tangent y components have the same sign. Thus none
    // of these minor arcs can reach past the measured vertex extrema.
    assert.ok((1 - b * b) * Math.abs(dy) >= Math.abs(2 * b * dx), 'monotone arc')
  }
  assert.ok(arcs > 0)
  assert.equal(points.size, vertices.length, 'no pinched walk')
  const ordered = vertices.map((v) => v.point).sort((a, b) => a[1] - b[1])
  return { low: ordered[0], high: ordered.at(-1), points }
}

function check(out, hole, d, tolerance, expected) {
  const parts = out.contours.filter((c) => c.hole === hole)
  const frames = out.contours.filter((c) => c.hole !== hole)
  assert.equal(frames.length, Number(hole), 'frame count')
  if (hole) assert.ok(Math.abs(frames[0].area - Math.PI * (4 + d) ** 2) < 1e-12)
  const open = expected.state === 'open'
  assert.equal(parts.length, open ? 1 : 2, `channel must be ${expected.state} at d=${d}`)
  const [lower, upper] = parts
    .map((c) => bounds(c, hole, tolerance))
    .sort((a, b) => a.low[1] - b.low[1])
  assert.ok(lower.low[1] < -0.9 && (open ? lower : upper).high[1] > 0.9, 'both lobes survive')
  if (open) return checkOpening(parts[0].vertices)

  const gap = upper.low[1] - lower.high[1]
  const contacts = [...lower.points].filter((p) => upper.points.has(p))
  assert.equal(
    contacts.length,
    Number(expected.state === 'touch'),
    `tip gap ${gap}, expected ${2 * expected.y}`,
  )
  for (const [p, y] of [
    [lower.high, -expected.y],
    [upper.low, expected.y],
  ]) {
    assert.ok(Math.hypot(p[0] - (d - 1), p[1] - y) <= tolerance, 'wall/arc intersection')
  }
  assert.ok(Math.abs(gap - 2 * expected.y) <= 2 * tolerance, 'vertical tip separation')
}

for (const hole of [false, true]) {
  const direction = hole ? 'dilate complement' : 'erode'
  const offset = (contours, d, tolerance) =>
    computePlanarContours({ operation: 'offset', contours, distance: hole ? d : -d, tolerance })

  // The first case reproduces the converted endpoints and bulge in
  // planar-boundaries.spec.mjs:233, translated to the local origin.
  // At d=w/2 it still has width r*2^-53. Only the exact semicircle touches.
  for (const [name, w, k, delta] of [
    ['converted arc', 2 ** -23, 1 - 2 ** -53, 2 ** -53],
    ['semicircle', 2 ** -25, 1, 2 ** -52],
  ]) {
    const r = 1 - w
    const tolerance = 1e-9
    const label = `offset cap channel ${direction} ${name}`
    const after = w / 2 + delta
    for (const [title, d, state] of [
      ['open control', w / 4, 'open'],
      ['before', w / 2 - delta, 'open'],
      ['at w/2', w / 2, k === 1 ? 'touch' : 'open'],
      ['after', after, 'split'],
      ['direct total', after + advance, 'split'],
    ]) {
      test(`${label} ${title}`, async () => {
        const expected = reference(r, k, d)
        assert.equal(expected.state, state)
        if (state === 'split') assert.ok(2 * expected.y > 29 * tolerance)
        check(await offset(source(r, k, hole), d, tolerance), hole, d, tolerance, expected)
      })
    }

    test(`${label} continue past the split`, async () => {
      const first = await offset(source(r, k, hole), after, tolerance)
      // Exercise readback independently of the first-step contact assertion.
      const input = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      const out = await offset(input, advance, tolerance)
      const total = after + advance
      check(out, hole, total, tolerance, reference(r, k, total))
    })
  }

  // A normal probe can pass completely through this narrow channel.
  // The separated tips remain far more than either tolerance apart.
  for (const tolerance of [1e-7, 1e-9]) {
    test(`offset cap channel ${direction} width=2^-30 eps=${tolerance}`, async () => {
      const r = 1 - 2 ** -30
      const d = 2 ** -22
      const expected = reference(r, 1, d)
      assert.ok(2 * expected.y > 10000 * tolerance)
      check(await offset(source(r, 1, hole), d, tolerance), hole, d, tolerance, expected)
    })
  }
}
