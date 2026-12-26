import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const w = 2 ** -25
const r = 1 - w
const narrow = w / 2 - 2 ** -31
const advance = 2 ** -19

// All source coordinates and steps are dyadic. This similarity multiplies
// lengths by five. Measure the opening and tip gap in world units.
const world = (x, y) => [3 * x - 4 * y, 4 * x + 3 * y]
const along = ([x, y]) => (-4 * x + 3 * y) / 5
const across = ([x, y]) => (3 * x + 4 * y) / 5
const distance = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1])

function source(k, hole) {
  const ring = (rows) => ({
    closed: true,
    vertices: rows.map(([x, y, bulge = 0]) => ({ point: [...world(x, y), 0], bulge })),
  })
  const side = hole ? 1 : -1
  const channel = ring([
    [0, side * r, side * k],
    [0, -side * r],
    [-1, -side],
    [-1, side],
  ])
  if (!hole) return [channel]
  const frame = ring([
    [-4, 0, 1],
    [4, 0, 1],
  ])
  return [frame, channel]
}

// In the source axes the intersections satisfy y² = (2d-1+rk)(1+r/k).
// Retain the product rk exactly: at w/2 the two bulges give distinct states.
const unit = 1n << 128n
const lift = (x) => BigInt(x * Number(unit))
function reference(k, d) {
  const a = lift(r)
  const b = lift(k)
  const delta = (2n * lift(d) - unit) * unit + a * b
  if (delta < 0n) return { state: 'open' }
  const y = Math.sqrt(Number(delta * (a + b)) / Number(unit * unit * b))
  return {
    state: delta === 0n ? 'touch' : 'split',
    tips: [world(d - 1, -y), world(d - 1, y)],
  }
}

function edges({ vertices }) {
  return vertices.map(({ point: p, bulge: b }, i) => ({
    p,
    q: vertices[(i + 1) % vertices.length].point,
    b,
  }))
}

function spans(parts, y) {
  const active = parts.flatMap(edges).filter(({ p, q }) => (along(p) - y) * (along(q) - y) <= 0)
  const wall = active.find((e) => !e.b)
  const arcs = active.filter((e) => e.b)
  assert.ok(wall && arcs.length, 'wall and native arc across the channel')
  return { wall, arcs }
}

// Certify a strict gap on the emitted coordinates without rounding their
// rotation back to the source axes. With the wall as origin, 4b times the
// circle center is 2b(P+Q)+(1-b²)perp(Q-P). Compare the squared distance
// from this center to the wall against the squared radius on the same scale.
function checkOpening(parts) {
  const { wall, arcs } = spans(parts, 0)
  const x = lift(wall.p[0])
  const y = lift(wall.p[1])
  const dx = lift(wall.q[0]) - x
  const dy = lift(wall.q[1]) - y
  for (const { p, q, b } of arcs) {
    const k = lift(b)
    const u = lift(p[0]) - x
    const v = lift(p[1]) - y
    const s = lift(q[0]) - x
    const t = lift(q[1]) - y
    const factor = unit ** 2n - k ** 2n
    const cx = 2n * k * unit * (u + s) - factor * (t - v)
    const cy = 2n * k * unit * (v + t) + factor * (s - u)
    const radius2 = ((s - u) ** 2n + (t - v) ** 2n) * (unit ** 2n + k ** 2n) ** 2n
    assert.ok(
      (dx * cy - dy * cx) ** 2n > (dx ** 2n + dy ** 2n) * radius2,
      'returned arc must strictly clear the sloping wall',
    )
  }
}

// Read each lobe independently at half height. Shift its actual wall
// toward the circle and expand its actual supporting radius. The second
// step is well past tangency, so the two roots are well separated.
function continuedTip(parts, side) {
  const { wall, arcs } = spans(parts, side * 2.5)
  const { p, q, b } = arcs[0]
  const f = (1 / b - b) / 4
  const cx = (p[0] + q[0]) / 2 - f * (q[1] - p[1])
  const cy = (p[1] + q[1]) / 2 + f * (q[0] - p[0])
  const radius = Math.hypot(cx - p[0], cy - p[1]) + 5 * advance
  const [a, z] = [wall.p, wall.q].sort((u, v) => along(u) - along(v))
  const length = distance(a, z)
  const tx = (z[0] - a[0]) / length
  const ty = (z[1] - a[1]) / length
  const h = (cx - a[0]) * ty - (cy - a[1]) * tx - 5 * advance
  assert.ok(radius > h && h > 0, 'two intersections after continuation')
  const offset = side * Math.sqrt((radius - h) * (radius + h))
  return [cx - h * ty + offset * tx, cy + h * tx + offset * ty]
}

function bounds(part, tolerance) {
  assert.ok(part.closed && (part.hole ? part.area < 0 : part.area > 0), 'closed and oriented')
  const points = part.vertices.map((v) => v.point).sort((a, b) => along(a) - along(b))
  assert.equal(new Set(points.map((p) => p.join(','))).size, points.length, 'no pinched walk')
  const segments = edges(part)
  assert.ok(
    segments.some((e) => e.b),
    'missing native arc',
  )
  for (const { p, q, b } of segments) {
    assert.ok(distance(p, q) > tolerance, 'writable edge')
    if (!b) continue
    assert.ok(part.hole ? b > 0 : b < 0, 'concave circular edge')
    const dx = across(q) - across(p)
    const dy = along(q) - along(p)
    // Both endpoint tangents point the same way along the wall, so the
    // projected tip extrema really are vertices.
    assert.ok((1 - b * b) * Math.abs(dy) >= Math.abs(2 * b * dx), 'monotone arc')
  }
  return { low: points[0], high: points.at(-1) }
}

function check(out, hole, d, tolerance, expected) {
  const parts = out.contours.filter((c) => c.hole === hole)
  const frames = out.contours.filter((c) => c.hole !== hole)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(frames.length, Number(hole), 'enclosing disk count')
  if (hole) assert.ok(Math.abs(frames[0].area - Math.PI * (20 + 5 * d) ** 2) < 1e-10)
  const open = expected.state === 'open'
  assert.equal(parts.length, open ? 1 : 2, `expected ${expected.state} at world offset ${5 * d}`)
  const lobes = parts.map((c) => bounds(c, tolerance)).sort((a, b) => along(a.low) - along(b.low))
  assert.ok(along(lobes[0].low) < -4.5 && along(lobes.at(-1).high) > 4.5, 'both lobes survive')
  if (open) return checkOpening(parts)

  const lower = lobes[0].high
  const upper = lobes[1].low
  const [a, b] = expected.tips
  const gap = along(upper) - along(lower)
  if (expected.state === 'touch') assert.deepEqual(lower, upper, 'one shared tip')
  else assert.ok(gap > 0, 'strict separation')
  assert.ok(distance(lower, a) <= tolerance && distance(upper, b) <= tolerance, 'wall/arc tips')
  assert.ok(Math.abs(gap - (along(b) - along(a))) <= 2 * tolerance, 'projected tip gap')
}

for (const hole of [false, true]) {
  for (const k of [1, 1 - 2 ** -53]) {
    const delta = k === 1 ? 2 ** -52 : 2 ** -53
    const after = w / 2 + delta
    for (const tolerance of [1e-9, 5e-9]) {
      const label = `rotated cap channel ${hole ? 'dilate complement' : 'erode'} k=${k} eps=${tolerance}`
      const offset = (contours, d) =>
        computePlanarContours({
          operation: 'offset',
          contours,
          distance: (hole ? 5 : -5) * d,
          tolerance,
        })

      for (const [name, d, state] of [
        ['control', w / 4, 'open'],
        ['narrow', narrow, 'open'],
        ['before', w / 2 - delta, 'open'],
        ['at w/2', w / 2, k === 1 ? 'touch' : 'open'],
        ['after', after, 'split'],
        ['direct total', after + advance, 'split'],
      ]) {
        test(`${label} ${name}`, async () => {
          const expected = reference(k, d)
          assert.equal(expected.state, state)
          check(await offset(source(k, hole), d), hole, d, tolerance, expected)
        })
      }

      for (const [name, d] of [
        ['narrow', narrow],
        ['split', after],
      ]) {
        test(`${label} refeed from ${name}`, async () => {
          const first = await offset(source(k, hole), d)
          const input = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          const out = await offset(input, advance)
          const parts = first.contours.filter((c) => c.hole === hole)
          const tips = [-1, 1].map((side) => continuedTip(parts, side))
          check(out, hole, d + advance, tolerance, { state: 'split', tips })
        })
      }
    }
  }
}
