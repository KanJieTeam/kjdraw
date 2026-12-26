import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const rows = [
  [-4.5, -4, 0],
  [0, -4, -0.5],
  [0, 4, 0],
  [-3, 4 - 2 ** -51, 0],
  [-4.5, 4, 0],
]

// Lift the binary64 world coordinates before subtracting. In the rotated
// case the notch rounds to (-25, -2^-49), changing both flank directions.
const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const fixed = ([x, y]) => [lift(x), lift(y)]
const sub = ([x, y], [u, v]) => [x - u, y - v]
const dot = ([x, y], [u, v]) => x * u + y * v
const cross = ([x, y], [u, v]) => x * v - y * u
const square = (p) => dot(p, p)

function source(a, b, hole, start) {
  const points = rows.map(([x, y]) => [a * x - b * y, b * x + a * y, 0])
  const vertices = points.map((point, i) => ({
    point,
    bulge: hole ? -rows.at(i - 1)[2] : rows[i][2],
  }))
  if (hole) vertices.reverse()
  const channel = { closed: true, vertices: vertices.slice(start).concat(vertices.slice(0, start)) }
  const contours = [channel]
  if (hole) {
    contours.unshift({
      closed: true,
      vertices: [-8, 8].map((x) => ({ point: [a * x, b * x, 0], bulge: 1 })),
    })
  }
  return { contours, original: points.map(fixed) }
}

function checkMiter(original, written, d) {
  const [, , right, vertex, left] = original
  const u = sub(vertex, right)
  const v = sub(left, vertex)
  const distance = lift(d)
  const eps = lift(tolerance)
  assert.ok(cross(u, v) < 0n && dot(u, v) > 0n, 'strict reflex input')
  // The two normal feet are less than one tolerance apart. Compare
  // 2d²(1 - cos(turn)) with eps² without rounding cos(turn) to one.
  const twice = 2n * distance ** 2n
  assert.ok(
    (twice - eps ** 2n) ** 2n * square(u) * square(v) < (twice * dot(u, v)) ** 2n,
    'sub-tolerance join chord',
  )

  const [, before, miter, after] = written
  const q = sub(miter, vertex)
  const turn = cross(sub(miter, before), sub(after, miter))
  const clears = (edge) => {
    const h = cross(edge, q)
    // Also bound the along-line displacement. Near-parallel supports
    // alone would allow the corner to slide far away from the notch.
    assert.ok(dot(edge, q) ** 2n <= eps ** 2n * square(edge), 'local miter position')
    assert.ok(h ** 2n <= (distance + eps) ** 2n * square(edge), 'local support error')
    return h > 0n && h ** 2n >= distance ** 2n * square(edge)
  }
  assert.deepEqual(
    { reflex: turn < 0n, incoming: clears(u), outgoing: clears(v) },
    { reflex: true, incoming: true, outgoing: true },
    `written miter must remain reflex and clear both supports at d=${d}`,
  )
}

// Read both windings in CCW order starting at the single surviving arc.
function read(part, axis) {
  const { vertices, hole } = part
  assert.ok(part.closed && (hole ? part.area < 0 : part.area > 0))
  const arcs = vertices.filter((v) => v.bulge !== 0)
  assert.equal(arcs.length, 1, 'native channel arc and straight miter flanks')
  const start = vertices.indexOf(arcs[0])
  const k = lift(hole ? arcs[0].bulge : -arcs[0].bulge)
  assert.ok(k > 0n && k < unit, 'concave minor arc')
  const points = vertices.map((_, j) => {
    const i = start + (hole ? 1 - j : j)
    return fixed(vertices[(i + vertices.length) % vertices.length].point)
  })
  // Both endpoint tangents progress along the wall. The minor arc has
  // no interior extremum that could pass a tip of the opposite lobe.
  const chord = sub(points[1], points[0])
  const rise = (unit ** 2n - k ** 2n) * dot(chord, axis)
  const turn = 2n * k * cross(chord, axis)
  assert.ok(rise > turn && rise > -turn, 'monotone arc along the wall')
  return { points, k }
}

function checkOpening({ points, k }) {
  const [a, b, , p, q] = points
  const wall = sub(q, p)
  const chord = sub(b, a)
  // Clear 4k from the center-to-wall projection and the radius of
  // the returned arc. A zero gap must fail even below one world ULP.
  const sum = cross(wall, sub(a, p)) + cross(wall, sub(b, p))
  const h = 2n * k * unit * sum - (unit ** 2n - k ** 2n) * dot(wall, chord)
  const r2 = square(wall) * square(chord) * (unit ** 2n + k ** 2n) ** 2n
  assert.ok(h > 0n && h * h > r2, 'strictly open written wall and arc')
}

function checkTips(upper, lower, axis, gap, s) {
  const top = upper.points[0]
  const bottom = lower.points[1]
  for (const p of upper.points.slice(1)) assert.ok(dot(sub(p, top), axis) > 0n)
  for (const p of [lower.points[0], lower.points[2]]) assert.ok(dot(sub(bottom, p), axis) > 0n)
  if (gap === 0n) {
    assert.deepEqual(top, bottom, 'single shared tip at exact contact')
    return
  }

  // Tip separation squared is 4((5s+d)² - (7.5s-d)²) = -50s*gap.
  const span = sub(top, bottom)
  const projection = dot(span, axis)
  assert.ok(projection > 0n, 'strictly separated lobes')
  const expected2 = -lift(50 * s) * gap
  const slack = expected2 / 1000000n
  assert.ok(projection ** 2n >= (expected2 - slack) * square(axis), 'projected tip gap')
  assert.ok(square(span) <= expected2 + slack, 'tip distance')
}

function check(result, original, hole, s, d, state) {
  const axis = sub(original[4], original[0])
  // The radius-5s disk center is 7.5s from the opposite wall. The
  // shifted wall and the expanded arc each consume d of that clearance.
  const gap = lift(2.5 * s) - 2n * lift(d)
  assert.equal(gap > 0n ? 'open' : gap === 0n ? 'touch' : 'split', state)
  const parts = result.contours.filter((c) => c.hole === hole)
  assert.equal(result.receipt.resultCount, result.contours.length)
  assert.equal(result.contours.length - parts.length, Number(hole), 'frame count')
  assert.equal(parts.length, gap > 0n ? 1 : 2, `channel count at ${state}`)
  const [upper, lower] = parts
    .map((c) => read(c, axis))
    .sort((a, b) => b.points.length - a.points.length)
  assert.equal(upper.points.length, gap > 0n ? 5 : 4, 'one miter vertex between two flanks')
  if (gap > 0n) checkOpening(upper)
  else {
    assert.equal(lower.points.length, 3, 'lower lobe')
    checkTips(upper, lower, axis, gap, s)
  }
  checkMiter(original, upper.points, d)

  // Integrate the channel width from the tip to the flat roof. The dip
  // changes the upper area by less than 1e-12 even at fivefold scale.
  const radius = 5 * s + d
  const primitive = (y) =>
    (7.5 * s - d) * y -
    (y * Math.sqrt(radius ** 2 - y ** 2) + radius ** 2 * Math.asin(y / radius)) / 2
  const cut = gap < 0n ? Math.sqrt((-12.5 * s * Number(gap)) / Number(unit)) : 0
  const area = (primitive(4 * s - d) - primitive(cut)) * (gap > 0n ? 2 : 1)
  for (const part of parts) {
    assert.ok(Math.abs(Math.abs(part.area) - area) <= 1e-10, 'analytic channel area')
    assert.ok(Math.abs(measuredArea(part.vertices) - part.area) <= 2e-12, 'integrated area')
  }
  const frame = hole ? Math.PI * (8 * s + d) ** 2 : 0
  const total = frame + (hole ? -1 : 1) * parts.length * area
  assert.ok(Math.abs(result.area - total) <= 1e-10, 'filled area')
}

// Neighbours are taken in world units, including at the scaled contact.
for (const [a, b, s, ulp] of [
  [1, 0, 1, 2 ** -52],
  [3, 4, 5, 2 ** -50],
]) {
  const contact = 1.25 * s
  for (const hole of [false, true]) {
    for (let start = 0; start < rows.length; start++) {
      for (const [state, d] of [
        ['open', contact - ulp],
        ['touch', contact],
        ['split', contact + ulp],
      ]) {
        test(`channel miter ${a}:${b} hole=${hole} start=${start} ${state} d=${d}`, async () => {
          const { contours, original } = source(a, b, hole, start)
          const result = await computePlanarContours({
            operation: 'offset',
            contours,
            distance: hole ? d : -d,
            tolerance,
          })
          check(result, original, hole, s, d, state)
        })
      }
    }
  }
}
