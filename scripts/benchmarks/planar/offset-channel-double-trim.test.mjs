import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const dip = 1 / 16
const frameRadius = 16
const trimmed = -3.21875
const gone = -3.375

function source(lowX, highX, hole) {
  const rows = [
    [-4.5, -4, 0],
    [lowX, -4 + dip, 0],
    [0, -4, -0.5],
    [0, 4, 0],
    [highX, 4 - dip, 0],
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

// Solve each end above the x axis and reflect the lower one. The two
// normal feet bound the finite circle about (p,4-dip). The wall removes
// the left flank in every fixture and can also pass the right foot.
function half(p, sign, d, cut) {
  const wall = d - 4.5
  const s = d - (4.5 + p)
  const left = (-d * dip) / Math.hypot(4.5 + p, dip)
  const right = (d * dip) / Math.hypot(p, dip)
  assert.ok(s > left, 'left flank consumed')
  assert.equal(s < right, p === trimmed, 'finite fillet intersects the inset wall')

  const m = dip / -p
  const c = 4 - d * Math.hypot(1, m)
  const line = (x) => c + m * x
  const radius = 5 + d
  const a = 1 + m * m
  const x = (3 - m * c - Math.sqrt(a * radius ** 2 - (3 * m + c) ** 2)) / a
  const y = line(x)
  const foot = p + right
  assert.ok(x > Math.max(wall, foot) && y > cut, 'surviving right flank')
  const hasArc = s < right
  const end = hasArc ? 4 - dip - Math.sqrt((d - s) * (d + s)) : line(wall)
  const turn = hasArc ? Math.atan(m) - Math.asin(s / d) : 0
  if (hasArc) assert.ok(end > line(wall) && turn > 0, 'wall cuts the lower circle branch')

  // Integrate y dx from the wall to the channel. Remove the fillet
  // segment below its chord and the part inside the expanded disk.
  const start = hasArc ? foot : wall
  const trapezoids = ((start - wall) * (end + line(start)) + (x - start) * (line(start) + y)) / 2
  const angle = (v) => Math.asin(v / radius)
  const disk = (v) => (radius ** 2 * angle(v) - v * Math.sqrt(radius ** 2 - v ** 2)) / 2
  const area = trapezoids - (d ** 2 * (turn - Math.sin(turn))) / 2 - (disk(y) - disk(cut))
  assert.ok(area > 0, 'positive half area')
  return {
    hit: [x, sign * y],
    foot: [foot, sign * line(foot)],
    wall: [wall, sign * end],
    bulge: -Math.tan(turn / 4),
    sweep: angle(y) - angle(cut),
    area,
  }
}

function reference(lowX, highX, d) {
  // (5+d)² - (7.5-d)² = 25(d-1.25). Factor before rounding either support.
  const cut = Math.sqrt(Math.max(0, 25 * (d - 1.25)))
  const lower = half(lowX, -1, d, cut)
  const upper = half(highX, 1, d, cut)
  // CCW order starts with the large clockwise arc. The lower join runs
  // from the wall to its foot, the upper join from the foot to the wall.
  function ring(lo, hi) {
    const sweep = (lo?.sweep ?? 0) + (hi?.sweep ?? 0)
    const edges = [
      [lo?.hit ?? [d - 4.5, cut], -Math.tan(sweep / 4)],
      [hi?.hit ?? [d - 4.5, -cut], 0],
    ]
    if (hi?.bulge) edges.push([hi.foot, hi.bulge])
    if (hi) edges.push([hi.wall, 0])
    const wall = edges.length - 1
    if (lo) edges.push([lo.wall, lo.bulge])
    if (lo?.bulge) edges.push([lo.foot, 0])
    return { edges, wall, area: (lo?.area ?? 0) + (hi?.area ?? 0) }
  }
  const rings = d < 1.25 ? [ring(lower, upper)] : [ring(lower, null), ring(null, upper)]
  return { rings, cut }
}

function read(part) {
  const { closed, hole, area, vertices } = part
  assert.ok(closed && (hole ? area < 0 : area > 0), 'closed and oriented')
  const main = vertices.filter((v) => Math.abs(v.bulge) > 0.1)
  assert.equal(main.length, 1, 'one native channel arc')
  const start = vertices.indexOf(main[0])
  const edges = vertices.map((_, j) => {
    const i = (start + (hole ? 1 - j : j) + vertices.length) % vertices.length
    return [vertices[i].point, hole ? -vertices.at(i - 1).bulge : vertices[i].bulge]
  })
  return { part, edges }
}

// Lift the actual binary64 coordinates before subtracting. For the main
// clockwise arc A->B of bulge -k, 4k(C-A) = 2k(B-A) - (1-k²) J(B-A).
function checkWall(edges, wall, d) {
  const unit = 1n << 160n
  const lift = (v) => BigInt(v * Number(unit))
  const sub = ([x, y], [u, v]) => [x - u, y - v]
  const dot = ([x, y], [u, v]) => x * u + y * v
  const points = edges.map(([[x, y]]) => [lift(x), lift(y)])
  const [a, b] = points
  const [dx, dy] = sub(b, a)
  const k = lift(-edges[0][1])
  const den = 4n * k * unit
  const h = unit ** 2n - k ** 2n
  const center = [2n * k * unit * dx + h * dy, 2n * k * unit * dy - h * dx]
  const from = (p) => center.map((v, i) => v + den * (a[i] - p[i]))
  assert.ok(h * dy > 2n * k * unit * (dx < 0n ? -dx : dx), 'monotone main arc')
  const p = points[wall]
  const q = points[(wall + 1) % points.length]
  if (wall === 1 || wall === points.length - 1) {
    // A wall ray must leave the disk immediately, even at a shared tip.
    const [tip, next] = wall === 1 ? [b, q] : [a, p]
    assert.ok(dot(from(tip), sub(next, tip)) <= 0n, 'wall re-enters the disk at the tip')
    return
  }
  const v = sub(q, p)
  const offset = from(p)
  const foot = dot(v, offset)
  assert.ok(foot > 0n && foot < den * dot(v, v), 'projection on finite wall')
  assert.ok(dot(v, from(a)) < 0n && dot(v, from(b)) > 0n, 'normal within finite channel arc')
  const distance = v[0] * offset[1] - v[1] * offset[0]
  const power = distance ** 2n - dot(v, v) * dot(center, center)
  assert.ok(distance > 0n && power > 0n, 'positive throat clearance')
  // Rationalize H-R using the squared residual above. The nominal
  // center distance H and radius R sum to 12.5 at all three depths.
  const residual = Number(power / (dot(v, v) * den ** 2n)) / Number(unit ** 2n)
  near(residual / 12.5, 2.5 - 2 * d, 'written throat clearance', 2e-14)
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function check(result, hole, state, d, { rings, cut }) {
  const parts = result.contours.filter((c) => c.hole === hole).map(read)
  const frames = result.contours.filter((c) => c.hole !== hole)
  assert.equal(result.receipt.resultCount, result.contours.length)
  assert.equal(result.receipt.backendTolerance, tolerance)
  assert.equal(frames.length, Number(hole), 'enclosing disk count')
  assert.equal(parts.length, rings.length, `channel count at ${state}`)
  parts.sort((a, b) => a.edges[0][0][1] - b.edges[0][0][1])
  if (state !== 'open') {
    const [x, y] = parts[0].edges[1][0]
    const [u, v] = parts[1].edges[0][0]
    if (state === 'touch') assert.ok(x === u && y === v, 'exact shared contact')
    else {
      assert.ok(v > y, 'strictly separated tips')
      near(v - y, 2 * cut, 'projected separation', 2e-14)
      near(Math.hypot(u - x, v - y), 2 * cut, 'tip distance', 2e-14)
    }
  }

  let total = hole ? Math.PI * (frameRadius + d) ** 2 : 0
  if (hole) near(frames[0].area, total, 'enclosing disk area', 1e-10)
  for (const [i, { part, edges }] of parts.entries()) {
    const expected = rings[i]
    assert.equal(edges.length, expected.edges.length, 'surviving supports')
    const arcCount = (rows) => rows.filter(([, k]) => k !== 0).length
    assert.equal(arcCount(edges), arcCount(expected.edges), 'native arc count')
    for (const [j, [[x, y], k]] of edges.entries()) {
      const [[u, v], bulge] = expected.edges[j]
      near(Math.hypot(x - u, y - v), 0, `ring ${i} endpoint ${j}`)
      const [nx, ny] = edges[(j + 1) % edges.length][0]
      assert.ok(Math.hypot(nx - x, ny - y) > tolerance, 'writable edge')
      if (bulge) near(k, bulge, `ring ${i} arc ${j}`, 4e-15)
      else assert.equal(Math.abs(k), 0, 'straight support')
    }
    checkWall(edges, expected.wall, d)
    const signed = hole ? -expected.area : expected.area
    near(part.area, signed, 'reported area')
    near(measuredArea(part.vertices), signed, 'integrated area')
    total += signed
  }
  near(result.area, total, 'filled area', 1e-10)
}

for (const lowX of [trimmed, gone]) {
  for (const highX of [trimmed, gone]) {
    for (const hole of [false, true]) {
      for (const [state, d] of [
        ['open', 1.25 - 2 ** -52],
        ['touch', 1.25],
        ['split', 1.25 + 2 ** -52],
      ]) {
        test(`double trim lowX=${lowX} highX=${highX} hole=${hole} ${state}`, async () => {
          const expected = reference(lowX, highX, d)
          const result = await computePlanarContours({
            operation: 'offset',
            contours: source(lowX, highX, hole),
            distance: hole ? d : -d,
            tolerance,
          })
          check(result, hole, state, d, expected)
        })
      }
    }
  }
}
