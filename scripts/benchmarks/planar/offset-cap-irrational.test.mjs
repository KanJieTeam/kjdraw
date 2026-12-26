import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const k = 0.01
const scale = Math.sqrt(13)
const along = ([x, y]) => (-3 * x + 2 * y) / scale
const across = ([x, y]) => (2 * x + 3 * y) / scale
const unit = 1n << 96n
const lift = (x) => BigInt(x * Number(unit))

function ring(rows) {
  return { closed: true, vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })) }
}

// (x,y) -> (2x-3y,3x+2y) keeps all four input points exact. The arc
// half-chord is sqrt(13)/4 and the opposite wall is at -sqrt(13).
function source(hole) {
  const a = [1, -5]
  const b = [0.75, -0.5]
  const c = [-0.75, 0.5]
  const e = [-5, -1]
  if (!hole) return [ring([a, [...b, -k], c, e])]
  return [
    ring([
      [-8, 0, 1],
      [8, 0, 1],
    ]),
    ring([a, e, [...c, k], b]),
  ]
}

// g = sqrt(13)*(1-k/4) - 2d. Rationalize with the exact binary64
// values of k and d before rounding either term involving sqrt(13).
function reference(d) {
  const power = 13n * (4n * unit - lift(k)) ** 2n - 64n * lift(d) ** 2n
  const gap = Number(power) / Number(unit ** 2n) / (4 * (scale * (4 - k) + 8 * d))
  // The other factor in the circle/line discriminant is H + r/k.
  const cut = gap < 0 ? Math.sqrt(-gap * scale * (1 + 0.25 / k)) : 0
  const corner = scale - 2 * d
  assert.ok(corner > cut, 'both corners have positive area')
  return { gap, cut, corner, wall: d - scale }
}

// Reconstruct the native circle relative to the returned wall. In lattice
// units (cx,cy) and the radius are scaled by 4*b*unit. The difference
// of squares certifies strict clearance even below a coordinate ULP.
function opening(wall, arc) {
  const x = lift(wall.p[0])
  const y = lift(wall.p[1])
  const dx = lift(wall.q[0]) - x
  const dy = lift(wall.q[1]) - y
  const ax = lift(arc.p[0]) - x
  const ay = lift(arc.p[1]) - y
  const bx = lift(arc.q[0]) - x
  const by = lift(arc.q[1]) - y
  const b = lift(arc.b)
  const f = unit ** 2n - b ** 2n
  const cx = 2n * b * unit * (ax + bx) - f * (by - ay)
  const cy = 2n * b * unit * (ay + by) + f * (bx - ax)
  const cross = dx * cy - dy * cx
  const length2 = dx ** 2n + dy ** 2n
  const radius2 = ((bx - ax) ** 2n + (by - ay) ** 2n) * (unit ** 2n + b ** 2n) ** 2n
  const power = cross ** 2n - length2 * radius2
  assert.ok(power > 0n, 'native arc must strictly clear the wall')
  const sum = Math.abs(Number(cross)) + Math.sqrt(Number(length2 * radius2))
  return Number(power) / sum / Math.sqrt(Number(length2)) / (4 * Math.abs(Number(b * unit ** 2n)))
}

function bounds({ closed, vertices, area }, hole) {
  assert.ok(closed && (hole ? area < 0 : area > 0), 'closed and correctly oriented')
  const edges = vertices.map(({ point: p, bulge: b }, i) => ({
    p,
    q: vertices[(i + 1) % vertices.length].point,
    b,
  }))
  const arcs = edges.filter((edge) => edge.b)
  assert.ok(arcs.length, 'missing native arc')
  for (const { p, q, b } of arcs) {
    assert.ok(hole ? b > 0 : b < 0, 'concave circular front')
    // Both endpoint tangents advance along the wall, so arc extrema in
    // that direction are attained at vertices.
    const dt = along(q) - along(p)
    const dz = across(q) - across(p)
    assert.ok((1 - b * b) * Math.abs(dt) > Math.abs(2 * b * dz), 'monotone arc')
  }
  const points = vertices.map((v) => v.point).sort((p, q) => along(p) - along(q))
  return { low: points[0], high: points.at(-1), edges }
}

function near(actual, expected, label, limit = tolerance) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label}: ${actual} vs ${expected}`)
}

for (const hole of [false, true]) {
  // Adjacent binary64 distances bracketing the irrational contact.
  for (const [state, d] of [
    ['open', 1.7982686986376646],
    ['split', 1.7982686986376648],
  ]) {
    test(`irrational cap ${hole ? 'dilate complement' : 'erode'} ${state} d=${d}`, async () => {
      const expected = reference(d)
      const open = state === 'open'
      assert.ok(open ? expected.gap > 0 : expected.gap < 0, 'strict side of contact')
      const out = await computePlanarContours({
        operation: 'offset',
        contours: source(hole),
        distance: hole ? d : -d,
        tolerance,
      })
      const frames = out.contours.filter((c) => c.hole !== hole)
      assert.equal(frames.length, Number(hole), 'enclosing disk count')
      if (hole) near(frames[0].area, Math.PI * (8 + d) ** 2, 'enclosing disk area')
      const parts = out.contours.filter((c) => c.hole === hole)
      assert.equal(parts.length, open ? 1 : 2, `channel gap ${expected.gap}`)
      const lobes = parts.map((c) => bounds(c, hole)).sort((a, b) => along(a.low) - along(b.low))
      near(along(lobes[0].low), -expected.corner, 'lower corner')
      near(along(lobes.at(-1).high), expected.corner, 'upper corner')
      if (open) {
        const spans = lobes[0].edges.filter(({ p, q }) => along(p) * along(q) <= 0)
        const wall = spans.find((edge) => !edge.b)
        const arcs = spans.filter((edge) => edge.b)
        assert.ok(wall && arcs.length, 'wall and arc span the neck')
        for (const p of [wall.p, wall.q]) near(across(p), expected.wall, 'wall position')
        // The exact sign is mandatory. Allow coordinate rounding when
        // measuring the width of this sub-ULP opening in world units.
        const rounding = 16 * Number.EPSILON * scale
        for (const arc of arcs) near(opening(wall, arc), expected.gap, 'returned opening', rounding)
      } else {
        const lower = lobes[0].high
        const upper = lobes[1].low
        const separation = along(upper) - along(lower)
        assert.ok(separation > 0, `tip separation ${separation}, expected ${2 * expected.cut}`)
        near(separation, 2 * expected.cut, 'tip separation')
        for (const [tip, sign] of [
          [lower, -1],
          [upper, 1],
        ]) {
          near(across(tip), expected.wall, 'tip on the shifted wall')
          near(along(tip), sign * expected.cut, 'circle/wall intersection')
        }
      }
    })
  }
}
