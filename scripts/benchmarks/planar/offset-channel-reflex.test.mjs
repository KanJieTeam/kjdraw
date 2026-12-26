import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9

function source(dip, hole) {
  const rows = [
    [-4.5, -4, 0],
    [0, -4, -0.5],
    [0, 4, 0],
    [-3, 4 - dip, 0],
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
    vertices: [-8, 8].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
  }
  return [frame, channel]
}

function reference(dip, d) {
  // The original arc is the left branch of the circle (3,0), R=5.
  // Factor the discriminant before rounding either shifted support.
  const gap = 2.5 - 2 * d
  const cut = gap < 0 ? Math.sqrt(-12.5 * gap) : 0
  const wall = d - 4.5
  const radius = 5 + d
  const h = 4 - d
  const bottom = [3 - Math.sqrt(radius ** 2 - h ** 2), -h]

  // Each upper line y=m*x+c shifts down by d*hypot(1,m). The reflex
  // join follows the circle about (-3,4-dip) between its normal feet.
  const mr = dip / 3
  const ml = -dip / 1.5
  const center = [-3, 4 - dip]
  const foot = (m) => {
    const t = d / Math.hypot(1, m)
    return [center[0] + m * t, center[1] - t]
  }
  const right = foot(mr)
  const left = foot(ml)
  const turn = Math.atan(mr) - Math.atan(ml)
  const corner = [wall, 4 + ml * (wall + 4.5) - d * Math.hypot(1, ml)]
  const c = 4 - d * Math.hypot(1, mr)
  const a = 1 + mr ** 2
  const x = (3 - mr * c - Math.sqrt(a * radius ** 2 - (3 * mr + c) ** 2)) / a
  const top = [x, mr * x + c]
  assert.ok(wall < left[0] && right[0] < x && wall < bottom[0], 'both flanks survive')

  // Integrate the roof and floor down to y=0. Remove the circular
  // segment under the reflex chord and the disk from the cut to each end.
  const trapezoid = ([x0, y0], [x1, y1]) => ((x1 - x0) * (y0 + y1)) / 2
  const angle = (y) => Math.asin(y / radius)
  const disk = (y) => (radius ** 2 * angle(y) - y * Math.sqrt(radius ** 2 - y ** 2)) / 2
  const upper =
    trapezoid(corner, left) +
    trapezoid(left, right) +
    trapezoid(right, top) -
    (d ** 2 * (turn - Math.sin(turn))) / 2 -
    (disk(top[1]) - disk(cut))
  const lower = (bottom[0] - wall) * h - (disk(h) - disk(cut))
  const base = [wall, -h]
  const join = { center, right, left, turn }
  if (gap > 0) {
    return [
      {
        points: [bottom, top, corner, base],
        bulge: -Math.tan((angle(h) + angle(top[1])) / 4),
        area: lower + upper,
        join,
      },
    ]
  }
  return [
    {
      points: [bottom, [wall, -cut], base],
      bulge: -Math.tan((angle(h) - angle(cut)) / 4),
      area: lower,
    },
    {
      points: [[wall, cut], top, corner],
      bulge: -Math.tan((angle(top[1]) - angle(cut)) / 4),
      area: upper,
      join,
    },
  ]
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label}: ${actual} vs ${expected}`)
}

function checkPoint([x, y], [u, v], label) {
  near(x, u, `${label} x`)
  near(y, v, `${label} y`)
}

// Normalize both windings to CCW, beginning at the large concave arc.
function read(part) {
  const { closed, hole, vertices } = part
  assert.ok(closed && (hole ? part.area < 0 : part.area > 0), 'closed and oriented')
  const start = vertices.findIndex((v) => Math.abs(v.bulge) > 0.1)
  assert.ok(start >= 0, 'native channel arc')
  const edges = vertices.map((_, j) => {
    const i = (start + (hole ? 1 - j : j) + vertices.length) % vertices.length
    return { point: vertices[i].point, bulge: hole ? -vertices.at(i - 1).bulge : vertices[i].bulge }
  })
  return { part, edges }
}

// Compare the actual center-to-wall distance with the actual radius.
// All four endpoints and the main bulge here lift exactly by 2^80.
// Clear the common denominator 4k before squaring, k = -bulge.
function checkOpening(edges) {
  const unit = 1n << 80n
  const lift = (x) => BigInt(x * Number(unit))
  const [a, b, p, q] = [edges[0], edges[1], edges.at(-2), edges.at(-1)].map(({ point: [x, y] }) => [
    lift(x),
    lift(y),
  ])
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1]]
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1]
  const cross = (x, y) => x[0] * y[1] - x[1] * y[0]
  const u = sub(b, a)
  const v = sub(q, p)
  const k = lift(-edges[0].bulge)
  const sum = cross(v, sub(a, p)) + cross(v, sub(b, p))
  const h = 2n * k * unit * sum - (unit ** 2n - k ** 2n) * dot(v, u)
  const radius2 = dot(v, v) * dot(u, u) * (unit ** 2n + k ** 2n) ** 2n
  assert.ok(h > 0n && h * h > radius2, 'strict positive clearance after writeback')
}

function checkContact(parts, state, separation) {
  if (state === 'open') return checkOpening(parts[0].edges)
  const lower = parts[0].edges[1].point
  const upper = parts[1].edges[0].point
  if (state === 'touch') {
    assert.ok(lower[0] === upper[0] && lower[1] === upper[1], 'one shared contact')
    return
  }
  const gap = upper[1] - lower[1]
  assert.ok(gap > 0, `strict separation: ${gap} vs ${separation}`)
  near(gap, separation, 'projected separation')
  near(Math.hypot(upper[0] - lower[0], gap), separation, 'tip distance')
}

function checkJoin(edges, { center, right, left, turn }, d) {
  const chord = 2 * d * Math.sin(turn / 2)
  assert.ok(edges.length > 0, 'reflex position present')
  assert.equal(Math.abs(edges.at(-1).bulge), 0, 'straight left flank')
  if (chord < tolerance) {
    assert.ok(edges.length === 1 || edges.length === 2, 'sub-tolerance reflex join')
    for (const edge of edges) checkPoint(edge.point, right, 'reflex position')
    return
  }
  assert.equal(edges.length, 2, 'two reflex tangencies')
  const [start, end] = edges
  checkPoint(start.point, right, 'right tangency')
  checkPoint(end.point, left, 'left tangency')
  const b = start.bulge
  assert.ok(b < 0, 'native reflex arc')
  near(b, -Math.tan(turn / 4), 'reflex bulge', 8 * Number.EPSILON)
  const dx = end.point[0] - start.point[0]
  const dy = end.point[1] - start.point[1]
  const length = Math.hypot(dx, dy)
  near(length, chord, 'reflex chord')
  // Reconstructing the circle amplifies endpoint roundoff by 1/(4|b|).
  const limit = Math.max(2e-12, (8 * Number.EPSILON) / Math.abs(b))
  const f = (1 - b ** 2) / (4 * b)
  near(start.point[0] + dx / 2 - f * dy, center[0], 'reflex center x', limit)
  near(start.point[1] + dy / 2 + f * dx, center[1], 'reflex center y', limit)
  near((length * (1 + b ** 2)) / (4 * Math.abs(b)), d, 'reflex radius', limit)
}

function check(result, dip, d, hole, state) {
  const expected = reference(dip, d)
  const parts = result.contours.filter((c) => c.hole === hole).map(read)
  assert.equal(result.contours.length - parts.length, Number(hole), 'frame count')
  assert.equal(parts.length, expected.length, `channel topology at ${state}`)
  parts.sort((a, b) => a.edges[0].point[1] - b.edges[0].point[1])
  checkContact(parts, state, state === 'split' ? 2 * expected[1].points[0][1] : 0)
  const sign = hole ? -1 : 1
  for (const [i, { part, edges }] of parts.entries()) {
    const { points, bulge, area, join } = expected[i]
    const b = edges[0].bulge
    near(b, bulge, 'signed channel bulge')
    const dx = edges[1].point[0] - edges[0].point[0]
    const dy = edges[1].point[1] - edges[0].point[1]
    assert.ok((1 - b ** 2) * dy > Math.abs(2 * b * dx), 'arc cannot extend past tips')
    if (join) checkJoin(edges.splice(2, edges.length - points.length), join, d)
    assert.equal(edges.length, points.length, 'line and main arc supports')
    for (const [j, point] of points.entries()) {
      checkPoint(edges[j].point, point, 'support intersection')
      if (j > 0) assert.equal(Math.abs(edges[j].bulge), 0, 'straight support')
    }
    near(part.area, sign * area, 'reported area')
    near(measuredArea(part.vertices), sign * area, 'integrated area')
  }
  const frame = hole ? Math.PI * (8 + d) ** 2 : 0
  if (hole) near(result.contours.find((c) => !c.hole).area, frame, 'frame area', 1e-10)
  near(
    result.area,
    frame + sign * expected.reduce((sum, c) => sum + c.area, 0),
    'total area',
    1e-10,
  )
}

for (const dip of [2 ** -51, 2 ** -25, 0.0625]) {
  for (const hole of [false, true]) {
    for (const [state, d] of [
      ['open', 1.25 - 2 ** -52],
      ['touch', 1.25],
      ['split', 1.25 + 2 ** -52],
    ]) {
      const distance = hole ? d : -d
      test(`reflex channel dip=${dip} ${state} distance=${distance}`, async () => {
        const result = await computePlanarContours({
          operation: 'offset',
          contours: source(dip, hole),
          distance,
          tolerance,
        })
        check(result, dip, d, hole, state)
      })
    }
  }
}
