import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  computePlanarContours,
  computePlanarContourSequence,
} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea, projection } from './identities.mjs'
import { certifyNested } from './offset-clearance.mjs'

const tolerance = 1e-7
const areaTolerance = 1e-7
const ring = (points) => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})
const box = (w, h) => [
  [-w, -h],
  [w, -h],
  [w, h],
  [-w, h],
]

// w and h are half extents. Dilation adds four strips and four quarter
// disks. Erosion keeps sharp corners. Arc length carries the sweep sign.
function rectangle(w, h, d, sign = 1) {
  const area = d > 0 ? 4 * w * h + 4 * (w + h) * d + Math.PI * d * d : 4 * (w + d) * (h + d)
  return {
    area: sign * area,
    bounds: [-w - d, -h - d, w + d, h + d],
    arcLength: sign * 2 * Math.PI * Math.max(0, d),
  }
}

// Splitting an arc into several native bulges preserves its length.
function checkEdges(vertices, expected, label, eps) {
  let length = 0
  for (const [i, { point, bulge: k = 0 }] of vertices.entries()) {
    const [x, y] = point
    const [u, v] = vertices[(i + 1) % vertices.length].point
    const chord = Math.hypot(u - x, v - y)
    assert.ok(chord > eps, `${label} edge ${i}: chord ${chord} <= ${eps}`)
    if (k === 0) continue
    assert.equal(Math.sign(k), Math.sign(expected), label + ' arc direction')
    const radius = (chord * (1 + k * k)) / (4 * Math.abs(k))
    length += radius * 4 * Math.atan(k)
  }
  assert.ok(Math.abs(length - expected) <= eps, `${label} arc length: ${length} vs ${expected}`)
}

// Tiny rings have known corners and outgoing bulges in CCW order. Reverse
// the edges of holes as well as their vertices and allow any cyclic start.
function checkBoundary({ vertices, hole }, corners, limit, label) {
  assert.equal(vertices.length, corners.length, label + ' corner count')
  const ordered = hole ? vertices.toReversed() : vertices
  const distance = ([x, y], [u, v]) => Math.hypot(x - u, y - v)
  const start = ordered.findIndex(({ point }) => distance(point, corners[0]) <= limit)
  assert.notEqual(start, -1, label + ' missing first corner')
  for (const [i, corner] of corners.entries()) {
    const current = ordered[(start + i) % ordered.length]
    const next = ordered[(start + i + 1) % ordered.length]
    assert.ok(distance(current.point, corner) <= limit, `${label} corner ${i}`)
    const actual = hole ? -(next.bulge ?? 0) : (current.bulge ?? 0)
    const expected = corner[2] ?? 0
    assert.ok(
      Math.abs(actual - expected) <= Math.abs(expected) * 1e-6,
      `${label} bulge ${i}: ${actual} vs ${expected}`,
    )
  }
}

function check(
  { contours, area, receipt },
  expected,
  label,
  { nested = false, eps = tolerance } = {},
) {
  const near = (a, b, what, limit) =>
    assert.ok(Math.abs(a - b) <= limit, `${label} ${what}: ${a} vs ${b}`)
  assert.equal(receipt.resultCount, expected.length, label + ' result count')
  assert.equal(contours.length, expected.length, label)
  if (!expected.length) return assert.equal(area, 0, label)
  // Absolute areas are distinct at every stage. Ignore SDK ring order.
  const sorted = [...contours].sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
  let integrated = 0
  for (const [i, { closed, hole, vertices, area: reported }] of sorted.entries()) {
    const { area: signed, bounds, arcLength, corners } = expected[i]
    assert.equal(closed, true, label)
    assert.equal(hole, signed < 0, label)
    const actual = measuredArea(vertices)
    assert.equal(Math.sign(actual), Math.sign(signed), label + ' winding')
    // An absolute area budget alone can hide the loss of half a thin room.
    const ringLimit = Math.min(areaTolerance, Math.abs(signed) * 1e-6)
    near(reported, signed, 'reported ring ' + i, ringLimit)
    near(actual, signed, 'integrated ring ' + i, ringLimit)
    checkEdges(vertices, arcLength, `${label} ring ${i}`, eps)
    if (corners) {
      const limit = Math.min(eps, (bounds[3] - bounds[1]) * 1e-6)
      checkBoundary(sorted[i], corners, limit, `${label} ring ${i}`)
    }
    integrated += actual
    const span = (x, y) => projection(vertices, 0, x, y)
    const extrema = [-span(-1, 0), -span(0, -1), span(1, 0), span(0, 1)]
    bounds.forEach((b, j) => near(extrema[j], b, `ring ${i} bound ${j}`, eps))
  }
  const total = expected.reduce((sum, ring) => sum + ring.area, 0)
  const totalLimit = Math.min(areaTolerance, Math.abs(total) * 1e-6)
  near(area, total, 'filled area', totalLimit)
  near(integrated, total, 'integrated filled area', totalLimit)
  if (nested && expected.length > 1) certifyNested(contours)
}

// A sequence also wraps ordinary input errors in "step ... refused".
// Record backend refusals separately and propagate them to the test.
async function observe(t, label, request) {
  try {
    return await request
  } catch (e) {
    const detail = e.details?.diagnostic ?? e.details
    if (
      detail?.status === 'refused' ||
      /^(?:Contour step \d+ refused: )?Contour operation refused:/.test(e.message)
    ) {
      t.diagnostic(`refused [${label}] ${detail?.code ?? 'unknown'} ${e.message}`)
    }
    throw e
  }
}

function direct(t, contours, distance, eps = tolerance) {
  return observe(
    t,
    'direct ' + distance,
    computePlanarContours({
      operation: 'offset',
      contours,
      distance,
      tolerance: eps,
    }),
  )
}

function sequence(t, initial, steps, eps) {
  const label = steps.map((s) => s.distance).join(',')
  return observe(t, label, computePlanarContourSequence({ initial, steps, tolerance: eps }))
}

async function checkPath(
  t,
  initial,
  path,
  { nested = false, eps = tolerance, compare = true } = {},
) {
  const steps = []
  const counts = []
  let cumulative = 0
  let start = initial
  let previous
  for (const [distance, expected] of path) {
    // Restart the direct comparison at each reversal. Offsets compose
    // by adding distances only within a run of the same sign.
    const sameDirection = Math.sign(cumulative) === Math.sign(distance)
    if (previous && !sameDirection) {
      start = previous.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      cumulative = 0
    }
    steps.push({ operation: 'offset', distance })
    counts.push(expected.length)
    cumulative += distance
    // Replay every prefix so intermediate geometry is checked as well.
    const label = steps.map((s) => s.distance).join(',')
    const { geometry, steps: receipts } = await sequence(t, initial, steps, eps)
    assert.deepEqual(
      receipts.map((r) => r.resultCount),
      counts,
      label,
    )
    check(geometry, expected, label, { nested, eps })
    previous = geometry
    if (compare && sameDirection) {
      const out = await direct(t, start, cumulative, eps)
      check(out, expected, 'direct ' + cumulative, { nested, eps })
    }
  }
}

// Two squares of sides 8 and 12 joined by a 6 x 2 bridge.
const bridge = [
  [-11, -4],
  [-3, -4],
  [-3, -1],
  [3, -1],
  [3, -6],
  [15, -6],
  [15, 6],
  [3, 6],
  [3, 1],
  [-3, 1],
  [-3, 4],
  [-11, 4],
]

function rooms(r, sign = 1) {
  if (r < 1) {
    // The neck reaches the two inset squares. Its four concave corners
    // each contribute a square of side r minus a quarter disk.
    const neck = (6 + 2 * r) * (2 - 2 * r) + (4 - Math.PI) * r * r
    return [
      {
        area: sign * ((8 - 2 * r) ** 2 + (12 - 2 * r) ** 2 + neck),
        bounds: [-11 + r, -6 + r, 15 - r, 6 - r],
        arcLength: -sign * 2 * Math.PI * r,
      },
    ]
  }
  // At r=1 the bridge has zero width. The strip beyond the inset square
  // has width r - sqrt(r² - (1-y)²) for 0 <= y <= min(1,h).
  const x = Math.sqrt(r * r - 1)
  const result = []
  function room(h, minX, maxX) {
    if (h <= 0) return
    const height = Math.min(1, h)
    const lo = 1 - height
    const edge = Math.sqrt(r * r - lo * lo)
    // Rationalize edge - x for the tiny chord near extinction.
    const chord = Math.hypot(height, (height * (2 - height)) / (edge + x))
    const angle = 2 * Math.asin(chord / (2 * r))
    // Two trapezoids minus two circular segments. This avoids subtracting
    // nearly equal antiderivative values when the room is about to vanish.
    const tip = height * (2 * r - x - edge) - r * r * (angle - Math.sin(angle))
    const row = {
      area: sign * (4 * h * h + tip),
      bounds: [minX, -h, maxX, h],
      arcLength: -sign * 2 * r * angle,
    }
    if (h < 1) {
      // The two surviving concave arcs run from the clipped corners to
      // the tip on the x axis. Rotate by pi for the right-hand room.
      const side = minX < 0 ? -1 : 1
      const back = side < 0 ? minX : maxX
      const k = -Math.tan(angle / 4)
      row.corners = [
        [back, side * h],
        [side * (3 + edge), side * h, k],
        [side * (3 + x), 0, k],
        [side * (3 + edge), -side * h],
        [back, -side * h],
      ]
    }
    result.push(row)
  }
  room(6 - r, 3 + x, 15 - r)
  room(4 - r, -11 + r, -3 - x)
  return result
}

// The first path hits the split and both extinctions exactly. The second
// clips each room's arcs half a unit before that room disappears.
const paths = [
  [0.5, 1, 1.25, 4, 6],
  [3.5, 5.5],
]

// Positive offsets shrink a clockwise hole in a growing frame.
function input(points, sign) {
  return sign < 0 ? [ring(points)] : [ring(box(20, 15)), ring(points.toReversed())]
}

function frame(sign, r) {
  return sign < 0 ? [] : [rectangle(20, 15, r)]
}

function bridgePath(sign, radii) {
  return radii.map((r, i) => [
    sign * (r - (radii[i - 1] ?? 0)),
    [...frame(sign, r), ...rooms(r, -sign)],
  ])
}

test('erosion splits a narrow bridge and eliminates the smaller room first', async (t) => {
  for (const radii of paths) await checkPath(t, input(bridge, -1), bridgePath(-1, radii))
})

test('dilation splits a bridged hole and closes both voids in turn', async (t) => {
  for (const radii of paths) await checkPath(t, input(bridge, 1), bridgePath(1, radii))
})

// Keep direct and chained requests independent. A failure in either must
// not prevent checking the other at the same cumulative distance.
const routes = [
  ['two-step', [2]],
  ['split-chain', [0.5, 1, 1.25]],
  ['direct', []],
]
const thin = 4 - 2 ** -24
const control = 4 - 2 ** -23
for (const sign of [-1, 1]) {
  const direction = sign < 0 ? 'erode' : 'dilate'
  // Feed the three lines and two shallow arcs back into the final offset.
  // At 4.25 only the larger room survives inside the original bridge.
  test(`offset bridge ${direction}/shallow-arc extinction eps=1e-9`, async (t) => {
    await checkPath(t, input(bridge, sign), bridgePath(sign, [2, thin, 4.25]), {
      eps: 1e-9,
      compare: false,
    })
  })

  for (const [route, prefix] of routes) {
    const label = `offset bridge ${direction}/${route}`
    for (const [radius, eps] of [
      [thin, 1e-9],
      [control, 1e-7],
    ]) {
      const gap = radius === thin ? '2^-24' : '2^-23'
      test(`${label}/gap=${gap} eps=${eps}`, async (t) => {
        const initial = input(bridge, sign)
        const path = bridgePath(sign, [...prefix, radius])
        if (prefix.length) {
          await checkPath(t, initial, path, { eps, compare: false })
        } else {
          const out = await direct(t, initial, sign * radius, eps)
          check(out, path[0][1], label, { eps })
        }
      })
    }

    // At gap 2^-24 each native chord is about 6.16e-8. With eps=1e-7
    // the last step must reject writeback, including for the direct call.
    test(`${label}/reject-short-writeback gap=2^-24 eps=1e-7`, async (t) => {
      const initial = input(bridge, sign)
      const steps = bridgePath(sign, [...prefix, thin]).map(([distance]) => ({
        operation: 'offset',
        distance,
      }))
      const diagnostic = { status: 'refused', code: 'validation_failed' }
      const message = 'Contour operation refused: World writeback collapsed a boundary edge'
      const index = prefix.length
      await assert.rejects(
        index ? sequence(t, initial, steps, 1e-7) : direct(t, initial, sign * thin, 1e-7),
        {
          name: 'KJValidationError',
          message: index ? `Contour step ${index + 1} refused: ${message}` : message,
          details: index ? { stepIndex: index, completedSteps: index, diagnostic } : diagnostic,
        },
      )
    })
  }
}

// Name, incenter, inradius, original area and CCW vertices. The offset sides
// remain parallel and meet at the vertices scaled about the incenter.
const triangles = [
  ['3-4-5', [1, 1], 1, 6, [0, 0], [4, 0], [0, 3]],
  ['rotated-3-4-5', [5, 3], 1, 6, [6, 2], [6, 6], [3, 2]],
  ['5-12-13', [2, 2], 2, 30, [0, 0], [12, 0], [0, 5]],
  ['isosceles', [0, 1.5], 1.5, 12, [-3, 0], [3, 0], [0, 4]],
  ['13-14-15', [0, 0], 4, 84, [-6, -4], [8, -4], [-1, 8]],
]

function triangle(points, [cx, cy], scale, area) {
  const corners = points.map(([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale])
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  return {
    area: area * scale ** 2,
    bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    arcLength: 0,
    corners,
  }
}

const gaps = [
  ['2^-13', 2 ** -13],
  ['2^-14', 2 ** -14],
  ['2^-15', 2 ** -15],
  ['at-extinction', 0],
  ['past-extinction', -(2 ** -15)],
]
for (const sign of [-1, 1]) {
  const direction = sign < 0 ? 'erode' : 'dilate'
  for (const [name, center, radius, area, ...points] of triangles) {
    for (const [stage, gap] of gaps) {
      const label = `offset triangle ${direction}/${name}/${stage}`
      test(label, async (t) => {
        const r = radius - gap
        const expected = frame(sign, r)
        if (gap > 0) expected.push(triangle(points, center, gap / radius, -sign * area))
        const out = await direct(t, input(points, sign), sign * r)
        check(out, expected, label, { nested: sign > 0 })
      })
    }
  }
}

test('reversing erosion cannot restore an extinct island inside a rectangular frame', async (t) => {
  const initial = [
    ring([
      [-1, -2],
      [5, -2],
      [5, 0],
      [-1, 0],
    ]),
    ring(box(10, 8).reverse()),
    ring(box(16, 12)),
  ]
  await checkPath(
    t,
    initial,
    [
      [
        -0.5,
        [
          rectangle(16, 12, -0.5),
          rectangle(10, 8, 0.5, -1),
          { area: 5, bounds: [-0.5, -1.5, 4.5, -0.5], arcLength: 0 },
        ],
      ],
      [-0.5, [rectangle(16, 12, -1), rectangle(10, 8, 1, -1)]],
      // The reduced 30 x 22 exterior now grows round corners. The expanded
      // hole returns to a sharp rectangle and closes after another 8 units.
      [1, [rectangle(15, 11, 1), rectangle(10, 8, 0, -1)]],
      [8, [rectangle(15, 11, 9)]],
    ],
    { nested: true },
  )
})
