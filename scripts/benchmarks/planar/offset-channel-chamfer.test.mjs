import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const chamfer = 1 / 8
const rows = [
  [-4.5, -4, 0],
  [0, -4, -0.5],
  [0, 4, 0],
  [-4.5 + chamfer, 4, 0],
  [-4.5, 4 - chamfer, 0],
]

function source(a, b, hole, start) {
  const vertices = rows.map(([x, y, bulge], i) => ({
    point: [a * x - b * y, b * x + a * y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : bulge,
  }))
  if (hole) vertices.reverse()
  const channel = { closed: true, vertices: vertices.slice(start).concat(vertices.slice(0, start)) }
  if (!hole) return [channel]
  const frame = {
    closed: true,
    vertices: [-8, 8].map((x) => ({ point: [a * x, b * x, 0], bulge: 1 })),
  }
  return [frame, channel]
}

// In wall-aligned world units the inset corner has x+4.5s >= d and
// 4s-y >= d. Their sum strictly exceeds the shifted chamfer constraint
// s/8 + sqrt(2)*d, so the five-edge source reduces to four supports.
function reference(s, d) {
  assert.ok(2 * d > s * chamfer + Math.SQRT2 * d, 'chamfer is strictly redundant')
  const wall = d - 4.5 * s
  const height = 4 * s - d
  const radius = 5 * s + d
  const foot = 3 * s - Math.sqrt(radius ** 2 - height ** 2)
  // Center (3s,0). Factor the discriminant before rounding the shifted
  // radius or wall. The subtraction in gap is exact at all three steps.
  const gap = 2.5 * s - 2 * d
  const cut = gap < 0 ? Math.sqrt(-gap * 12.5 * s) : 0
  assert.ok(foot > wall && height > cut, 'both lobes survive')
  const angle = Math.asin(height / radius)
  // Integrate (3s-wall) - sqrt(radius²-y²) from the cut to the flank.
  const integral = (y) =>
    (3 * s - wall) * y -
    (y * Math.sqrt(radius ** 2 - y ** 2) + radius ** 2 * Math.asin(y / radius)) / 2
  const area = integral(height) - integral(cut)
  if (gap > 0) {
    return [
      {
        points: [
          [foot, -height],
          [foot, height],
          [wall, height],
          [wall, -height],
        ],
        bulge: -Math.tan(angle / 2),
        area: 2 * area,
      },
    ]
  }
  const bulge = -Math.tan((angle - Math.asin(cut / radius)) / 4)
  return [
    {
      points: [
        [foot, -height],
        [wall, -cut],
        [wall, -height],
      ],
      bulge,
      area,
    },
    {
      points: [
        [wall, cut],
        [foot, height],
        [wall, height],
      ],
      bulge,
      area,
    },
  ]
}

// Test the actual returned arc against the actual wall without rotating
// or rounding their coordinates. Clear the denominator 4k of the native
// center and radius before comparing squared perpendicular distances.
function checkOpening(points, bulge) {
  const unit = 1n << 80n
  const lift = (x) => BigInt(x * Number(unit))
  const [a, b, p, q] = points.map(([x, y]) => [lift(x), lift(y)])
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1]]
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1]
  const cross = (x, y) => x[0] * y[1] - x[1] * y[0]
  const u = sub(b, a)
  const v = sub(q, p)
  const k = lift(-bulge)
  const sum = cross(v, sub(a, p)) + cross(v, sub(b, p))
  const h = 2n * k * unit * sum - (unit ** 2n - k ** 2n) * dot(v, u)
  const radius2 = dot(v, v) * dot(u, u) * (unit ** 2n + k ** 2n) ** 2n
  assert.ok(h > 0n && h * h > radius2, 'strict positive clearance after writeback')
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label}: ${actual} vs ${expected}`)
}

// Read each cycle in CCW order starting with the concave arc.
function read(part) {
  const { closed, hole, vertices } = part
  assert.ok(closed && (hole ? part.area < 0 : part.area > 0), 'closed and oriented')
  const arcs = vertices.filter((v) => v.bulge)
  assert.equal(arcs.length, 1, 'one native arc')
  const index = vertices.indexOf(arcs[0])
  const points = vertices.map((_, j) => {
    const i = index + (hole ? 1 - j : j)
    return vertices[(i + vertices.length) % vertices.length].point
  })
  return { part, points, bulge: hole ? -arcs[0].bulge : arcs[0].bulge }
}

function checkContact(parts, along, state, separation) {
  if (state === 'open') return checkOpening(parts[0].points, parts[0].bulge)
  const lower = parts[0].points[1]
  const upper = parts[1].points[0]
  if (state === 'touch') return assert.deepEqual(lower, upper, 'one shared contact')
  const gap = along(upper) - along(lower)
  assert.ok(gap > 0, `separated tips, expected ${separation} but got ${gap}`)
  near(gap, separation, 'projected separation')
  near(Math.hypot(upper[0] - lower[0], upper[1] - lower[1]), separation, 'tip distance')
}

function check(result, a, b, d, hole, state) {
  const s = Math.hypot(a, b)
  const along = ([x, y]) => (-b * x + a * y) / s
  const across = ([x, y]) => (a * x + b * y) / s
  const expected = reference(s, d)
  const parts = result.contours.filter((c) => c.hole === hole).map(read)
  assert.equal(result.contours.length - parts.length, Number(hole), 'frame count')
  assert.equal(parts.length, expected.length, `channel topology at ${state}`)
  parts.sort((x, y) => along(x.points[0]) - along(y.points[0]))
  for (const [i, { points, bulge }] of parts.entries()) {
    assert.equal(points.length, expected[i].points.length, 'no residual chamfer edge')
    // Both end tangents advance along the wall, so the returned arcs
    // cannot reach past the measured tips.
    const dx = across(points[1]) - across(points[0])
    const dy = along(points[1]) - along(points[0])
    assert.ok((1 - bulge ** 2) * dy > Math.abs(2 * bulge * dx), 'monotone native arc')
  }
  checkContact(parts, along, state, state === 'split' ? 2 * expected[1].points[0][1] : 0)
  const sign = hole ? -1 : 1
  for (const [i, { part, points, bulge }] of parts.entries()) {
    const target = expected[i]
    near(bulge, target.bulge, 'signed native bulge')
    near(part.area, sign * target.area, 'reported area')
    near(measuredArea(part.vertices), sign * target.area, 'integrated area')
    for (const [j, [x, y]] of target.points.entries()) {
      near(across(points[j]), x, 'normal coordinate')
      near(along(points[j]), y, 'wall coordinate')
    }
  }
  const frame = hole ? Math.PI * (8 * s + d) ** 2 : 0
  if (hole) near(result.contours.find((c) => !c.hole).area, frame, 'frame area', 1e-10)
  near(
    result.area,
    frame + sign * expected.reduce((sum, c) => sum + c.area, 0),
    'total area',
    1e-10,
  )
}

// Take adjacent binary64 values in world units. Scaling a one-ULP
// perturbation at 1.25 by five would not give the ULP at 6.25.
for (const [a, b, contact, ulp] of [
  [1, 0, 1.25, 2 ** -52],
  [3, 4, 6.25, 2 ** -50],
]) {
  for (const hole of [false, true]) {
    for (let start = 0; start < rows.length; start++) {
      for (const [state, d] of [
        ['open', contact - ulp],
        ['touch', contact],
        ['split', contact + ulp],
      ]) {
        test(`extinct chamfer ${a}:${b} hole=${hole} start=${start} ${state} d=${d}`, async () => {
          const result = await computePlanarContours({
            operation: 'offset',
            contours: source(a, b, hole, start),
            distance: hole ? d : -d,
            tolerance,
          })
          check(result, a, b, d, hole, state)
        })
      }
    }
  }
}
