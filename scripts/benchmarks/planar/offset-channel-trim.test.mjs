import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const dip = 1 / 16
const height = 4 - dip
const frameRadius = 16

function source(p, hole) {
  const rows = [
    [-4.5, -4, 0],
    [0, -4, -0.5],
    [0, 4, 0],
    [p, height, 0],
    [-4.5, 4, 0],
  ]
  const vertices = rows.map(([x, y, k], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : k,
  }))
  if (!hole) return [{ closed: true, vertices }]
  const frame = {
    closed: true,
    vertices: [-frameRadius, frameRadius].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
  }
  return [frame, { closed: true, vertices: vertices.reverse() }]
}

// For roof y=F(t), the highest admissible disk center at x has height
// min(F(t)-sqrt(d²-(x-t)²)) over |t-x|<=d. A minimum on a flank translates
// that line along its normal. The minimum is at the notch t=p between
// the two normal feet. Intersect this finite interval with x>=wall.
function roof(p, d, kind) {
  const wall = d - 4.5
  const s = d - (4.5 + p)
  const right = Math.atan2(dip, -p)
  const left = -Math.atan2(dip, 4.5 + p)
  const foot = (angle) => [p + d * Math.sin(angle), height - d * Math.cos(angle)]
  const line = (angle) => height + s * Math.tan(angle) - d / Math.cos(angle)
  if (s >= d * Math.sin(right)) {
    assert.equal(kind, 'gone')
    return { points: [[wall, line(right)]], turn: 0 }
  }
  if (s < d * Math.sin(left)) {
    assert.equal(kind, 'full')
    return { points: [foot(right), foot(left), [wall, line(left)]], turn: right - left }
  }
  assert.equal(kind, 'trimmed')
  // Only the lower circle root lies in the notch's normal cone. The
  // shifted right flank would meet the wall strictly below this cut.
  const y = height - Math.sqrt((d - s) * (d + s))
  assert.ok(y > line(right))
  return { points: [foot(right), [wall, y]], turn: right - Math.asin(s / d) }
}

function reference(p, d, kind) {
  const { points, turn } = roof(p, d, kind)
  const wall = d - 4.5
  const h = 4 - d
  const radius = 5 + d
  // Factor (5+d)²-(7.5-d)² before either rounded support loses the ULP.
  const cut = Math.sqrt(Math.max(0, 25 * (d - 1.25)))
  const bottom = [3 - Math.sqrt(radius ** 2 - h ** 2), -h]
  const base = [wall, -h]
  const m = dip / -p
  const c = 4 - d * Math.hypot(1, m)
  const a = 1 + m * m
  const x = (3 - m * c - Math.sqrt(a * radius ** 2 - (3 * m + c) ** 2)) / a
  const top = [x, m * x + c]
  assert.ok(points[0][0] < x && wall < bottom[0], 'finite roof and floor')

  // Integrate the roof from the wall to the disk, subtract the fillet
  // segment, then remove integral y dx along the radius-(5+d) front.
  const angle = (y) => Math.asin(y / radius)
  const disk = (y) => (radius ** 2 * angle(y) - y * Math.sqrt(radius ** 2 - y ** 2)) / 2
  let upper = disk(cut) - disk(top[1]) - (d ** 2 * (turn - Math.sin(turn))) / 2
  let prev = top
  for (const pt of points) {
    upper += ((prev[0] - pt[0]) * (prev[1] + pt[1])) / 2
    prev = pt
  }
  const lower = (bottom[0] - wall) * h - disk(h) + disk(cut)
  const part = (start, end, rest, area, bend) => ({
    points: [start, end, ...rest],
    main: -Math.tan((angle(end[1]) - angle(start[1])) / 4),
    join: -Math.tan(bend / 4),
    area,
  })
  if (d < 1.25) return [part(bottom, top, [...points, base], lower + upper, turn)]
  return [part(bottom, [wall, -cut], [base], lower, 0), part([wall, cut], top, points, upper, turn)]
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

// Read both windings CCW with the large clockwise channel arc first.
function read(part) {
  const { vertices, hole, area } = part
  assert.ok(part.closed && (hole ? area < 0 : area > 0))
  const start = vertices.findIndex((v) => Math.abs(v.bulge) > 0.1)
  assert.ok(start >= 0, 'native channel arc')
  const edges = vertices.map((_, j) => {
    const i = (start + (hole ? 1 - j : j) + vertices.length) % vertices.length
    return { point: vertices[i].point, bulge: hole ? -vertices.at(i - 1).bulge : vertices[i].bulge }
  })
  return { part, edges }
}

// Exact predicates on the written binary64s. For a clockwise arc A->B
// with bulge -k, 4k(C-A) = 2k(B-A) - (1-k²) J(B-A). Use the actual
// finite wall direction even if its two x coordinates rounded differently.
function checkWall(edges, tip) {
  const unit = 1n << 160n
  const lift = (x) => BigInt(x * Number(unit))
  const sub = ([x, y], [u, v]) => [x - u, y - v]
  const dot = ([x, y], [u, v]) => x * u + y * v
  const points = edges.map(({ point: [x, y] }) => [lift(x), lift(y)])
  const [a, b] = points
  const [dx, dy] = sub(b, a)
  const k = lift(-edges[0].bulge)
  const q = 4n * k * unit
  const h = unit ** 2n - k ** 2n
  const center = [2n * k * unit * dx + h * dy, 2n * k * unit * dy - h * dx]
  const from = (p) => center.map((v, i) => v + q * (a[i] - p[i]))
  assert.ok(h * dy > 2n * k * unit * (dx < 0n ? -dx : dx), 'monotone channel arc')
  if (tip !== undefined) {
    // A positive projection gives a second wall root just beyond the tip.
    const p = points[tip]
    assert.ok(dot(from(p), sub(points.at(-1), p)) <= 0n, 'wall re-enters the channel disk')
    return
  }
  const p = points.at(-2)
  const wall = sub(points.at(-1), p)
  const [x, y] = from(p)
  const distance = wall[0] * y - wall[1] * x
  assert.ok(
    distance > 0n && distance ** 2n > dot(wall, wall) * dot(center, center),
    'closed throat',
  )
}

function check(result, p, d, hole, kind) {
  const expected = reference(p, d, kind)
  const parts = result.contours.filter((c) => c.hole === hole).map(read)
  parts.sort((a, b) => a.edges[0].point[1] - b.edges[0].point[1])
  assert.equal(result.receipt.resultCount, result.contours.length)
  assert.equal(result.receipt.backendTolerance, tolerance)
  assert.equal(result.contours.length - parts.length, Number(hole), 'frame count')
  assert.equal(parts.length, expected.length, 'channel component count')
  if (parts.length === 2) {
    const [x, y] = parts[0].edges[1].point
    const [u, v] = parts[1].edges[0].point
    if (d === 1.25) assert.ok(x === u && y === v, 'exact shared tip')
    else {
      assert.ok(v > y, 'separated tips')
      near(v - y, 2 * expected[1].points[0][1], 'tip separation', 2e-14)
    }
  }
  const sign = hole ? -1 : 1
  for (const [i, { part, edges }] of parts.entries()) {
    const { points, main, join, area } = expected[i]
    assert.equal(edges.length, points.length, 'finite supports')
    assert.equal(edges.filter((e) => e.bulge !== 0).length, join ? 2 : 1, 'native arc count')
    for (const [j, { point, bulge }] of edges.entries()) {
      near(point[0], points[j][0], `vertex ${j} x`)
      near(point[1], points[j][1], `vertex ${j} y`)
      const k = j === 0 ? main : j === 2 ? join : 0
      if (k) near(bulge, k, `arc ${j} bulge`, 4e-15)
      else assert.equal(Math.abs(bulge), 0, 'straight support')
    }
    checkWall(edges, parts.length === 1 ? undefined : 1 - i)
    near(part.area, sign * area, 'reported area')
    near(measuredArea(part.vertices), sign * area, 'written area')
  }
  const frame = hole ? Math.PI * (frameRadius + d) ** 2 : 0
  if (hole) near(result.contours.find((c) => !c.hole).area, frame, 'frame area', 1e-10)
  near(
    result.area,
    frame + sign * expected.reduce((sum, e) => sum + e.area, 0),
    'total area',
    1e-10,
  )
}

for (const [p, kind] of [
  [-3.15625, 'full'],
  [-3.21875, 'trimmed'],
  [-3.25, 'trimmed'],
  [-3.375, 'gone'],
]) {
  for (const hole of [false, true]) {
    for (const [state, d] of [
      ['open', 1.25 - 2 ** -52],
      ['touch', 1.25],
      ['split', 1.25 + 2 ** -52],
    ]) {
      test(`channel trim x=${p} ${kind} hole=${hole} ${state}`, async () => {
        const result = await computePlanarContours({
          operation: 'offset',
          contours: source(p, hole),
          distance: hole ? d : -d,
          tolerance,
        })
        check(result, p, d, hole, kind)
      })
    }
  }
}
