import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const firstStep = 1.24
const roundoff = 128 * Number.EPSILON

function source(hole) {
  const rows = [
    [-4.5, -4, 0],
    [0, -4, -0.5],
    [0, 4, 0],
    [-2.999999999, 3.9375, 0],
    [-3, 3.9375, 0],
    [-4.5, 4, 0],
  ]
  const vertices = rows.map(([x, y, bulge], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : bulge,
  }))
  const channel = { closed: true, vertices }
  if (!hole) return [channel]
  vertices.reverse()
  const frame = { closed: true, vertices: [-8, 8].map((x) => ({ point: [x, 0, 0], bulge: 1 })) }
  return [frame, channel]
}

function offset(contours, hole, d) {
  return computePlanarContours({
    operation: 'offset',
    contours,
    distance: hole ? d : -d,
    tolerance,
  })
}

function near(actual, expected, label, limit = roundoff) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

// Read each channel CCW from its ascending main arc, including after the split.
function read(result, hole, total, count) {
  assert.equal(result.receipt.backendTolerance, tolerance)
  const parts = result.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, count, 'channel components')
  assert.equal(result.contours.length, count + Number(hole))
  if (hole)
    near(result.contours.find((c) => !c.hole).area, Math.PI * (8 + total) ** 2, 'frame', 1e-10)
  return parts
    .map(({ vertices, closed, area }) => {
      assert.ok(closed && (hole ? area < 0 : area > 0))
      near(measuredArea(vertices), area, 'integrated area', 2e-13)
      const rows = vertices.map(({ point: [x, y], bulge }, i) => ({
        x,
        y,
        b: hole ? -vertices.at(i - 1).bulge : bulge,
      }))
      if (hole) rows.reverse()
      const start = rows.findIndex((p, i) => p.b < 0 && rows[(i + 1) % rows.length].y - p.y > 0.01)
      assert.ok(start >= 0, 'missing ascending main arc')
      return rows.slice(start).concat(rows.slice(0, start))
    })
    .sort((a, b) => a[0].y - b[0].y)
}

// Compare |P-C| with R+s using the exact binary64 main arc. The two
// cross products restrict the radial foot to that finite clockwise arc.
function mainSide([a, b]) {
  const unit = 1n << 160n
  const lift = (v) => BigInt(v * Number(unit))
  const k = lift(-a.b)
  assert.ok(k > 0n && k < unit)
  const q = 4n * k * unit
  const h = unit ** 2n - k ** 2n
  const dx = lift(b.x) - lift(a.x)
  const dy = lift(b.y) - lift(a.y)
  const ax = -((q * dx) / 2n + h * dy)
  const ay = -((q * dy) / 2n - h * dx)
  const bx = ax + q * dx
  const by = ay + q * dy
  const r2 = ax * ax + ay * ay
  return (p, s, drop = 0) => {
    const x = ax + q * (lift(p.x) - lift(a.x))
    const y = ay + q * (lift(p.y) - lift(drop) - lift(a.y))
    assert.ok(x < 0n && ax * y < ay * x && x * by < y * bx, 'foot outside finite main arc')
    const t = q * lift(s)
    const z = x * x + y * y - r2 - t * t
    return z < 0n ? -1n : z * z - 4n * t * t * r2
  }
}

function expanded(a, b, d) {
  assert.ok(a.b < 0 && a.b > -1, 'clockwise minor arc')
  const dx = b.x - a.x
  const dy = b.y - a.y
  const f = (1 - a.b ** 2) / (4 * a.b)
  return {
    x: a.x + dx / 2 - f * dy,
    y: a.y + dy / 2 + f * dx,
    r: (Math.hypot(dx, dy) * (1 + a.b ** 2)) / (-4 * a.b) + d,
  }
}

// Lower intersection of the expanded main circle and the surviving fillet.
function join(main, fillet) {
  const dx = fillet.x - main.x
  const dy = fillet.y - main.y
  const length = Math.hypot(dx, dy)
  const along = (main.r ** 2 - fillet.r ** 2 + length ** 2) / (2 * length)
  const height = Math.sqrt(main.r ** 2 - along ** 2)
  return {
    x: main.x + (along * dx - height * dy) / length,
    y: main.y + (along * dy + height * dx) / length,
  }
}

function reference(rows, d, erased) {
  assert.equal(rows.length, 8)
  const [a, b, right, p, q, left, wall, base] = rows
  assert.ok(!p.b && p.y === q.y && p.x - q.x > tolerance, 'first writeback must retain the flank')
  near(p.x, -2.999999999, 'first right foot')
  near(q.x, -3, 'first left foot')
  assert.ok(!wall.b && !base.b && wall.x === base.x && base.y === a.y)
  const side = mainSide(rows)
  // The disk is to the right. Covering the left end erases the entire
  // translated flank. In the control even the right end has ample clearance.
  if (erased) {
    assert.ok(side(q, d - 1e-12, d) < 0n, 'left end must be strictly covered')
    assert.ok(side(p, d - 1e-12, d) < 0n, 'right end must be strictly covered')
  } else assert.ok(side(p, d + 10 * tolerance, d) > 0n, 'right end must be clear')

  const main = expanded(a, b, d)
  const leftArc = expanded(q, left, d)
  const rightArc = expanded(right, p, d)
  const hit = join(main, erased ? leftArc : rightArc)
  const x = wall.x + d
  const y = base.y + d
  const half = Math.sqrt(main.r ** 2 - (x - main.x) ** 2)
  const lower = [
    { x: main.x - Math.sqrt(main.r ** 2 - (y - main.y) ** 2), y },
    { x, y: main.y - half },
    { x, y },
  ]
  const upper = [{ x, y: main.y + half }, hit]
  const radii = [main.r]
  if (erased) {
    assert.ok(x < hit.x && hit.x < q.x - 1e-12, 'main arc must meet the left fillet')
  } else {
    assert.ok(hit.x > p.x + 10 * tolerance && hit.x < right.x, 'finite right fillet survives')
    upper.push({ x: p.x, y: p.y - d }, { x: q.x, y: q.y - d })
    radii.push(rightArc.r, 0)
  }
  upper.push({ x, y: leftArc.y - Math.sqrt(leftArc.r ** 2 - (x - leftArc.x) ** 2) })
  radii.push(leftArc.r, 0)
  return { side, lower, upper, radii }
}

function checkRing(rows, points, radii) {
  assert.equal(rows.length, points.length, 'finite support count')
  for (const [i, a] of rows.entries()) {
    const b = rows[(i + 1) % rows.length]
    near(a.x, points[i].x, `vertex ${i} x`)
    near(a.y, points[i].y, `vertex ${i} y`)
    const chord = Math.hypot(b.x - a.x, b.y - a.y)
    assert.ok(chord > tolerance, 'writable edge')
    if (radii[i]) {
      assert.ok(a.b < 0, 'native clockwise arc')
      near(a.b, -Math.tan(Math.asin(chord / (2 * radii[i])) / 2), 'arc bulge')
    } else assert.equal(Math.abs(a.b), 0, 'straight edge')
  }
}

for (const hole of [false, true]) {
  for (const [name, d, erased] of [
    ['clear', 0.24273600331468526, false],
    ['erased', 0.24273601398701397, true],
    ['past left foot', 0.24273601408601397, true],
  ]) {
    test(`channel flank refeed ${name} hole=${hole} step=${d}`, async () => {
      const first = await offset(source(hole), hole, firstStep)
      const [rows] = read(first, hole, firstStep, 1)
      const ref = reference(rows, d, erased)
      const feed = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      const second = await offset(feed, hole, d)
      const [lower, upper] = read(second, hole, firstStep + d, 2)
      checkRing(lower, ref.lower, [ref.radii[0], 0, 0])
      if (erased) assert.equal(upper.length, 3, 'erased flank must not leave a residual edge')
      for (const p of upper) {
        assert.ok(
          ref.side(p, d - roundoff) > 0n,
          `upper vertex (${p.x}, ${p.y}) intrudes into main disk`,
        )
      }
      checkRing(upper, ref.upper, ref.radii)
      if (!erased) {
        assert.ok(upper[2].x - upper[3].x > tolerance, 'control must retain the finite flank')
        near(upper[2].x - upper[3].x, rows[3].x - rows[4].x, 'shared length')
      }
    })
  }
}
