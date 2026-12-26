import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const first = 1.24
const tolerance = 1e-9
const slack = 2 ** -46

function source(width, hole) {
  const rows = [
    [-4.5, -4, 0],
    [0, -4, -0.5],
    [0, 4, 0],
    [-3 + width, 3.9375, 0],
    [-3, 3.9375, 0],
    [-4.5, 4, 0],
  ]
  const vertices = rows.map(([x, y, b], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : b,
  }))
  if (!hole) return [{ closed: true, vertices }]
  return [
    { closed: true, vertices: [-8, 8].map((x) => ({ point: [x, 0, 0], bulge: 1 })) },
    { closed: true, vertices: vertices.reverse() },
  ]
}

function near(actual, expected, label, limit = slack) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

// Read both windings CCW, from the ascending main arc of each component.
function channels(out, hole, count, depth) {
  const parts = out.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, count, 'channel components')
  assert.equal(out.contours.length, count + Number(hole), 'frame count')
  assert.equal(out.receipt.backendTolerance, tolerance)
  if (hole) near(out.contours.find((c) => !c.hole).area, Math.PI * (8 + depth) ** 2, 'frame', 1e-10)
  return parts
    .map(({ vertices, closed, area }) => {
      assert.ok(closed && (hole ? area < 0 : area > 0), 'oriented channel')
      const rows = vertices.map(({ point: [x, y], bulge }, i) => ({
        x,
        y,
        b: hole ? -vertices.at(i - 1).bulge : bulge,
      }))
      if (hole) rows.reverse()
      const start = rows.findIndex((p, i) => p.b < 0 && rows[(i + 1) % rows.length].y - p.y > 0.01)
      assert.ok(start >= 0, 'ascending main arc')
      return rows.slice(start).concat(rows.slice(0, start))
    })
    .sort((a, b) => a[0].y - b[0].y)
}

// At distance t along the translated flank, sign |P-C|²-(R+s)².
// Keep the binary64 inputs exact and clear the denominator 4k of the
// center for bulge -k. Check the unsquared sign before eliminating R.
function flankSide(a, b, left, s) {
  const unit = 1n << 128n
  const lift = (x) => BigInt(x * Number(unit))
  const k = lift(-a.b)
  const q = 4n * k * unit
  const f = unit ** 2n - k ** 2n
  const dx = lift(b.x) - lift(a.x)
  const dy = lift(b.y) - lift(a.y)
  const ax = (-q * dx) / 2n - f * dy
  const ay = (-q * dy) / 2n + f * dx
  const r2 = ax * ax + ay * ay
  const d = q * lift(s)
  const y = ay + q * (lift(left.y) - lift(a.y)) - d
  return (t) => {
    const x = ax + q * (lift(left.x) - lift(a.x) + lift(t))
    assert.ok(x < 0n && ax * y < ay * x && x * (ay + q * dy) < y * (ax + q * dx), 'finite arc')
    const z = x * x + y * y - r2 - d * d
    return z < 0n ? z : z * z - 4n * d * d * r2
  }
}

function expand(a, b, s) {
  assert.ok(a.b < 0 && a.b > -1, 'clockwise minor arc')
  const dx = b.x - a.x
  const dy = b.y - a.y
  const f = (1 - a.b ** 2) / (4 * a.b)
  return {
    x: (a.x + b.x) / 2 - f * dy,
    y: (a.y + b.y) / 2 + f * dx,
    r: s - (Math.hypot(dx, dy) * (1 + a.b ** 2)) / (4 * a.b),
  }
}

// Once the segment vanishes, the main arc meets the left fillet directly.
function intersection(main, fillet) {
  const dx = fillet.x - main.x
  const dy = fillet.y - main.y
  const length = Math.hypot(dx, dy)
  const u = (length ** 2 + main.r ** 2 - fillet.r ** 2) / (2 * length)
  const v = Math.sqrt(main.r ** 2 - u ** 2)
  return [main.x + (u * dx - v * dy) / length, main.y + (u * dy + v * dx) / length]
}

function checkRing(rows, expected) {
  assert.equal(rows.length, expected.length, 'finite supports')
  for (const [i, [x, y, radius]] of expected.entries()) {
    const a = rows[i]
    const b = rows[(i + 1) % rows.length]
    near(a.x, x, `endpoint ${i} x`)
    near(a.y, y, `endpoint ${i} y`)
    const chord = Math.hypot(b.x - a.x, b.y - a.y)
    assert.ok(chord > tolerance, 'writable edge')
    if (radius) near(a.b, -Math.tan(Math.asin(chord / (2 * radius)) / 2), `arc ${i}`, 4e-15)
    else assert.equal(Math.abs(a.b), 0, 'straight support')
  }
}

async function run(width, hole, s, erased) {
  const offset = (contours, d) =>
    computePlanarContours({
      operation: 'offset',
      contours,
      distance: hole ? d : -d,
      tolerance,
    })
  const out = await offset(source(width, hole), first)
  const [rows] = channels(out, hole, 1, first)
  assert.equal(rows.length, 8)
  const [a, b, rightArc, right, left, end, wall, base] = rows
  assert.ok(rightArc.b < 0 && !right.b && left.b < 0 && right.y === left.y, 'shared flank')
  assert.ok(!wall.b && !base.b && wall.x === base.x && base.y === a.y, 'wall and floor')
  near(wall.x, -4.5 + first, 'first wall')
  near(base.y, -4 + first, 'first floor')
  near(left.x, -3, 'left foot')
  near(left.y, 3.9375 - first, 'first flank height')
  near(right.x - left.x, width, 'initial length')

  const side = flankSide(a, b, left, s)
  if (erased) assert.ok(side(-slack) < 0n, 'main disk covers the entire flank')
  else {
    assert.ok(side(tolerance) > 0n, 'more than one tolerance must survive')
    assert.ok(side(right.x - left.x - tolerance) < 0n, 'more than one tolerance must be removed')
  }
  const main = expand(a, b, s)
  near(main.x, 3, 'main center x')
  near(main.y, 0, 'main center y')
  near(main.r - s, 5 + first, 'first main radius')
  const fillet = expand(left, end, s)
  const wallX = wall.x + s
  const floor = base.y + s
  const level = left.y - s
  const cut = Math.sqrt(main.r ** 2 - (wallX - main.x) ** 2)
  const front = (y) => main.x - Math.sqrt(main.r ** 2 - (y - main.y) ** 2)
  const upper = [[wallX, main.y + cut, main.r]]
  if (erased) {
    const hit = intersection(main, fillet)
    assert.ok(wallX < hit[0] && hit[0] < left.x, 'cut inside left fillet')
    upper.push([...hit, fillet.r])
  } else {
    upper.push([front(level), level, 0], [left.x, level, fillet.r])
  }
  upper.push([wallX, fillet.y - Math.sqrt(fillet.r ** 2 - (wallX - fillet.x) ** 2), 0])

  const feed = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
  const [low, high] = channels(await offset(feed, s), hole, 2, first + s)
  checkRing(low, [
    [front(floor), floor, main.r],
    [wallX, main.y - cut, 0],
    [wallX, floor, 0],
  ])
  checkRing(high, upper)
  if (!erased) {
    const length = Math.hypot(high[1].x - high[2].x, high[1].y - high[2].y)
    assert.ok(
      side(length - slack) > 0n && side(length + slack) < 0n,
      `wrong flank length ${length}`,
    )
  }
}

for (const n of [26, 20]) {
  for (const hole of [false, true]) {
    for (const [s, erased] of [
      [0.24273600470411538, false],
      [0.242736013265, false],
      [0.24273601398701397, true],
    ]) {
      test(`partial flank width=2^-${n} hole=${hole} step=${s}`, () =>
        run(2 ** -n, hole, s, erased))
    }
  }
}
