import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const frameRadius = 8

function source(hole, { right, left }) {
  const rows = [
    [-4.5, -4, 0],
    [0, -4, -0.5],
    [0, 4, 0],
    [...right, 0],
    [...left, 0],
    [-4.5, 4, 0],
  ]
  const vertices = rows.map(([x, y, bulge], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : bulge,
  }))
  if (hole) vertices.reverse()
  const channel = { closed: true, vertices }
  if (!hole) return [channel]
  const frame = {
    closed: true,
    vertices: [-frameRadius, frameRadius].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
  }
  return [frame, channel]
}

function reference(d, { right, left }) {
  const wall = d - 4.5
  const radius = 5 + d
  // The main circle is centered at (3,0). Compute the gap before the
  // shifted wall and radius each lose the one-ULP perturbation.
  const gap = 2.5 - 2 * d
  const cut = Math.sqrt(Math.max(0, -12.5 * gap))
  const h = 4 - d
  const bottom = [3 - Math.sqrt(radius ** 2 - h ** 2), -h]
  const base = [wall, -h]

  // Derive each outer normal from its actual endpoint. The shared
  // horizontal segment translates by (0,-d) without losing any length.
  const rightSlope = (4 - right[1]) / -right[0]
  const leftSlope = (4 - left[1]) / (4.5 + left[0])
  const alpha = Math.atan(rightSlope)
  const beta = Math.atan(leftSlope)
  const foot = ([x, y], angle) => [x + d * Math.sin(angle), y - d * Math.cos(angle)]
  const a = foot(right, alpha)
  const p = foot(right, 0)
  const q = foot(left, 0)
  const b = foot(left, -beta)
  const corner = [wall, 4 - d * leftSlope - d / Math.cos(beta)]
  // Substitute (3-R*cos(phi),R*sin(phi)) into the shifted right flank.
  const phi = Math.asin(((4 + 3 * rightSlope) * Math.cos(alpha) - d) / radius) - alpha
  const top = [3 - radius * Math.cos(phi), radius * Math.sin(phi)]
  assert.ok(
    wall < b[0] && b[0] < q[0] && q[0] < p[0] && p[0] < a[0] && a[0] < top[0],
    'both finite fillets and their shared flank survive',
  )
  assert.ok(bottom[0] > wall && h > cut && top[1] > cut, 'both lobes survive')

  // Integrate y dx from left to right. Each fillet subtracts a circular
  // segment from its chord trapezoid. Remove the main disk up to each end.
  const trap = ([x, y], [u, v]) => ((u - x) * (y + v)) / 2
  const segment = (angle) => (d ** 2 * (angle - Math.sin(angle))) / 2
  const disk = (y) =>
    (radius ** 2 * Math.asin(y / radius) - y * Math.sqrt(radius ** 2 - y ** 2)) / 2
  const upper =
    trap(corner, b) +
    trap(b, q) +
    trap(q, p) +
    trap(p, a) +
    trap(a, top) -
    segment(alpha) -
    segment(beta) -
    (disk(top[1]) - disk(cut))
  const lower = h * (bottom[0] - wall) - (disk(h) - disk(cut))
  const roof = [top, a, p, q, b, corner]
  const main = (sweep) => ({ center: [3, 0], radius, sweep })
  const joins = {
    2: { center: right, radius: d, sweep: alpha },
    4: { center: left, radius: d, sweep: beta },
  }
  const floorAngle = Math.asin(h / radius)
  const tipAngle = Math.asin(cut / radius)
  const rings =
    gap > 0
      ? [
          {
            points: [bottom, ...roof, base],
            arcs: { 0: main(floorAngle + phi), ...joins },
            area: lower + upper,
          },
        ]
      : [
          {
            points: [bottom, [wall, -cut], base],
            arcs: { 0: main(floorAngle - tipAngle) },
            area: lower,
          },
          {
            points: [[wall, cut], ...roof],
            arcs: { 0: main(phi - tipAngle), ...joins },
            area: upper,
          },
        ]
  return { rings, gap, cut }
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

// Read both windings CCW, starting at the only large arc.
function read(part) {
  const { closed, area, vertices, hole } = part
  assert.ok(closed && (hole ? area < 0 : area > 0), 'closed oriented channel')
  const main = vertices.filter((v) => Math.abs(v.bulge) > 0.1)
  assert.equal(main.length, 1, 'one native channel arc')
  const start = vertices.indexOf(main[0])
  const edges = vertices.map((_, j) => {
    const i = (start + (hole ? 1 - j : j) + vertices.length) % vertices.length
    return { point: vertices[i].point, bulge: hole ? -vertices.at(i - 1).bulge : vertices[i].bulge }
  })
  return { part, edges }
}

// Lift the emitted binary64 values before subtraction. For bulge -k,
// keep the common denominator 4k in both C-A and the radius.
function checkWall(edges, tip) {
  const unit = 1n << 160n
  const lift = (x) => BigInt(x * Number(unit))
  const sub = ([x, y], [u, v]) => [x - u, y - v]
  const dot = ([x, y], [u, v]) => x * u + y * v
  const points = edges.map(({ point: [x, y] }) => [lift(x), lift(y)])
  const [a, b] = points
  const [dx, dy] = sub(b, a)
  const k = lift(-edges[0].bulge)
  const t = 2n * k * unit
  const h = unit ** 2n - k ** 2n
  const center = [t * dx + h * dy, t * dy - h * dx]
  assert.ok(k > 0n && h * dy > t * (dx < 0n ? -dx : dx), 'y-monotone main arc')
  const p = points[tip ?? points.length - 2]
  const wall = sub(points.at(-1), p)
  const cp = center.map((v, i) => v + 2n * t * (a[i] - p[i]))
  const along = dot(cp, wall)
  if (tip !== undefined) {
    assert.ok(along <= 0n, 'wall must not re-enter the main disk at the tip')
    return
  }
  const norm2 = dot(wall, wall)
  assert.ok(along > 0n && along < 2n * t * norm2, 'foot inside finite wall')
  const distance = wall[0] * cp[1] - wall[1] * cp[0]
  assert.ok(
    distance > 0n && distance ** 2n > norm2 * dot(center, center),
    'strict positive clearance after writeback',
  )
}

function checkArc(start, end, { center, radius, sweep }) {
  const {
    point: [x, y],
    bulge: b,
  } = start
  assert.ok(b < 0 && b > -1, 'clockwise native minor arc')
  near(b, -Math.tan(sweep / 4), 'signed bulge', 4e-15)
  const dx = end.point[0] - x
  const dy = end.point[1] - y
  const f = (1 - b ** 2) / (4 * b)
  const r = (Math.hypot(dx, dy) * (1 + b ** 2)) / (-4 * b)
  near(x + dx / 2 - f * dy, center[0], 'arc center x')
  near(y + dy / 2 + f * dx, center[1], 'arc center y')
  near(r, radius, 'arc radius')
  near(-4 * r * Math.atan(b), radius * sweep, 'arc length')
}

function check(result, d, hole, flank) {
  const { rings, gap, cut } = reference(d, flank)
  const parts = result.contours.filter((c) => c.hole === hole).map(read)
  assert.equal(result.receipt.backendTolerance, tolerance)
  assert.equal(result.receipt.resultCount, result.contours.length)
  assert.equal(result.contours.length - parts.length, Number(hole), 'frame count')
  assert.equal(parts.length, rings.length, `channel count at signed clearance ${gap}`)
  parts.sort((a, b) => a.edges[0].point[1] - b.edges[0].point[1])
  if (gap <= 0) {
    const [x, y] = parts[0].edges[1].point
    const [u, v] = parts[1].edges[0].point
    if (gap === 0) {
      assert.ok(x === u && y === v, 'one shared contact')
    } else {
      assert.ok(v > y, `strict separation got ${v - y}, expected ${2 * cut}`)
      near(v - y, 2 * cut, 'projected separation', 2e-14)
      near(Math.hypot(u - x, v - y), 2 * cut, 'tip distance', 2e-14)
    }
  }
  const sign = hole ? -1 : 1
  for (const [i, { part, edges }] of parts.entries()) {
    const { points, arcs, area } = rings[i]
    assert.equal(edges.length, points.length, 'finite support count')
    checkWall(edges, gap > 0 ? undefined : 1 - i)
    for (const [j, [x, y]] of points.entries()) {
      const limit = arcs[2] && j >= 2 && j <= 5 ? 16 * Number.EPSILON : 2e-12
      near(edges[j].point[0], x, `vertex ${j} x`, limit)
      near(edges[j].point[1], y, `vertex ${j} y`, limit)
      if (arcs[j]) checkArc(edges[j], edges[j + 1], arcs[j])
      else assert.equal(Math.abs(edges[j].bulge), 0, 'straight support')
    }
    if (arcs[2]) {
      const [p, q] = [edges[3].point, edges[4].point]
      assert.ok(
        edges[2].point[0] > p[0] && p[0] > q[0] && q[0] > edges[5].point[0],
        'the two joins stay on opposite ends of the shared flank',
      )
      // Both tangent x coordinates are dyadic. At x near -3 the bound
      // below allows two coordinate ULPs, even on the shortest flank.
      const grid = 4 * Number.EPSILON
      assert.ok(p[0] - q[0] > tolerance, 'resolvable shared flank')
      near(p[0], flank.right[0], 'right shared foot', grid)
      near(q[0], flank.left[0], 'left shared foot', grid)
      near(p[1], q[1], 'horizontal shared flank', grid)
      near(p[0] - q[0], flank.width, 'shared flank length', grid)
    }
    near(part.area, sign * area, 'reported area')
    near(measuredArea(part.vertices), sign * area, 'integrated area')
  }
  const frame = hole ? Math.PI * (frameRadius + d) ** 2 : 0
  if (hole) near(result.contours.find((c) => !c.hole).area, frame, 'frame area', 1e-10)
  near(
    result.area,
    frame + sign * rings.reduce((sum, ring) => sum + ring.area, 0),
    'total area',
    1e-10,
  )
}

function registerFlank(leftX, width, suffix = '') {
  const flank = { left: [leftX, 3.9375], right: [leftX + width, 3.9375], width }
  for (const hole of [false, true]) {
    for (const [state, d] of [
      ['open', 1.25 - 2 ** -52],
      ['touch', 1.25],
      ['split', 1.25 + 2 ** -52],
    ]) {
      const distance = hole ? d : -d
      test(`shared flank${suffix} hole=${hole} ${state} distance=${distance}`, async () => {
        const result = await computePlanarContours({
          operation: 'offset',
          contours: source(hole, flank),
          distance,
          tolerance,
        })
        check(result, d, hole, flank)
      })
    }
  }
}

registerFlank(-3.125, 0.25)
for (const n of [20, 26]) registerFlank(-3, 2 ** -n, ` width=2^-${n}`)
