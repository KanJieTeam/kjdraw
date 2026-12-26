import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { projection } from './identities.mjs'

const tolerance = 2 ** -19
const slanted = {
  name: '3:4:5',
  a: 3,
  b: 4,
  shift: -(2 ** 27),
  extent: 2 ** 25,
  width: 2.5,
  d: 6.25 + 2 ** -20,
}
const axial = { ...slanted, name: '5:0', a: 5, b: 0 }
const halfUlp = {
  name: 'half ULP',
  a: 1,
  b: 0,
  shift: 0,
  extent: 2 ** 28,
  width: 2.5 - 2 ** -19,
  // In the centered frame the left inset wall is halfway between two
  // binary64 values at -2^27 + 1.25. The source translation is exact.
  d: 1.25 + 2 ** -27,
}

function channel({ a, b, shift, extent: s, width: w }, { turn, reverse, start }) {
  // Integer coefficients keep the entire source, including the remote
  // concave arc, exact under rotation, scaling and world translation.
  const rows = [
    [0, -s, 0],
    [s, -s, -0.25],
    [s, -1, 0],
    [w, -1, 0],
    [w, 1, 0],
    [s, 1, 0],
    [s, s, 0],
    [0, s, 0],
  ]
  return rows.map((_, j) => {
    const i = (start + (reverse ? -j : j) + rows.length) % rows.length
    const [u, v, k] = rows[i]
    const x = shift + a * u - b * v
    const y = shift + b * u + a * v
    return { point: turn ? [-y, x, 0] : [x, y, 0], bulge: reverse ? -rows.at(i - 1)[2] : k }
  })
}

// Expand the complement with a padded CCW frame sharing the same box center.
function frame(vertices) {
  const xs = vertices.map((v) => v.point[0])
  const ys = vertices.map((v) => v.point[1])
  const x = Math.min(...xs) - 32
  const y = Math.min(...ys) - 32
  const u = Math.max(...xs) + 32
  const v = Math.max(...ys) + 32
  return {
    closed: true,
    vertices: [
      [x, y],
      [u, y],
      [u, v],
      [x, v],
    ].map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
  }
}

function near(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label} got ${actual}, expected ${expected}`,
  )
}

function checkOpen(vertices, h, d, width) {
  const walls = []
  for (const [i, vertex] of vertices.entries()) {
    const [x, y] = vertex.point
    const [u, v] = vertices[(i + 1) % vertices.length].point
    if (Math.min(y, v) >= 0 || Math.max(y, v) <= 0) continue
    assert.ok(!vertex.bulge && Math.min(y, v) <= -h + tolerance && Math.max(y, v) >= h - tolerance)
    walls.push((t) => x + ((u - x) * (t - y)) / (v - y))
  }
  assert.equal(walls.length, 2)
  const [left, right] = walls.sort((a, b) => a(0) - b(0))
  for (const y of [-h, h]) {
    near(left(y), d, 'left wall')
    near(right(y), width - d, 'right wall')
    assert.ok(right(y) > left(y), 'positive opening along the entire straight span')
  }
}

function check(out, shape, { turn, hole }) {
  const { a, b, shift, extent, d } = shape
  const h = Math.hypot(a, b)
  const width = h * shape.width
  const gap = width - 2 * d
  const parts = out.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, gap > 0 ? 1 : 2, 'channel components')
  assert.equal(out.contours.length, parts.length + Number(hole))
  if (hole) assert.ok(out.contours.some((c) => c.closed && !c.hole && c.area > 0))
  const faces = parts
    .map((c) => {
      assert.ok(c.closed && (hole ? -c.area : c.area) > (extent * h) ** 2 / 2)
      // Undo the world shift before projecting onto the two unit directions.
      const vertices = c.vertices.map(({ point: [x, y], bulge }) => {
        const u = (turn ? y : x) - shift
        const v = (turn ? -x : y) - shift
        return { point: [(a * u + b * v) / h, (a * v - b * u) / h, 0], bulge }
      })
      // Include finite arc extrema. Two rings can still share a spurious
      // vertex and leave a backtracking edge through the blocked channel.
      return { vertices, low: -projection(vertices, 0, 0, -1), high: projection(vertices, 0, 0, 1) }
    })
    .sort((p, q) => p.low - q.low)
  near(faces[0].low, d - extent * h, 'bottom')
  near(faces.at(-1).high, extent * h - d, 'top')
  if (gap > 0) return checkOpen(faces[0].vertices, h, d, width)

  // Intersect x=d with the radius-d joins centered at (width, +/-h).
  // At exact closure the center line has no area and the two faces split.
  const lip = h + Math.sqrt(-gap * width)
  assert.ok(faces[0].high < faces[1].low, 'split faces must be strictly separated')
  near(faces[0].high, -lip, 'lower cut')
  near(faces[1].low, lip, 'upper cut')
  for (const [i, { vertices }] of faces.entries()) {
    const y = i ? lip : -lip
    const j = vertices.findIndex(({ point: [u, v] }) => Math.hypot(u - d, v - y) <= tolerance)
    assert.ok(j >= 0, 'missing analytic wall cut')
    const before = vertices.at(j - 1)
    const after = vertices[j]
    assert.notEqual(Boolean(before.bulge), Boolean(after.bulge), 'native arc meets a line')
    const wallEnd = after.bulge ? before : vertices[(j + 1) % vertices.length]
    near(wallEnd.point[0], d, 'inset wall support')
    assert.ok((i ? 1 : -1) * (wallEnd.point[1] - y) > 0, 'wall points away from the channel')
  }
}

function register(shape, { turn = false, hole = false, reverse = hole, start = 0 } = {}) {
  const variant = { turn, hole, reverse, start }
  const distance = hole ? shape.d : -shape.d
  const label = `${shape.name} distance=${distance} turn=${turn} reverse=${reverse} start=${start}`
  test(`slanted channel ${label}`, async () => {
    const vertices = channel(shape, variant)
    const contours = [{ closed: true, vertices }]
    if (hole) contours.unshift(frame(vertices))
    const out = await computePlanarContours({ operation: 'offset', contours, distance, tolerance })
    check(out, shape, variant)
  })
}

for (const shape of [slanted, axial, halfUlp]) {
  register(shape)
  register(shape, { reverse: true })
  register(shape, { start: 3 })
  register(shape, { turn: true, reverse: true, start: 2 })
  register(shape, { hole: true })
  register(shape, { hole: true, turn: true, start: 7 })
  const critical = (shape.width * Math.hypot(shape.a, shape.b)) / 2
  for (const hole of [false, true]) {
    register({ ...shape, d: critical }, { hole })
    register({ ...shape, d: critical - tolerance }, { hole })
  }
}
register({ ...slanted, name: '3:4:5 at origin', shift: 0 })
register({ ...halfUlp, name: 'shorter span', extent: 2 ** 26 })

// The middle holes have short arcs but very long sides. Accumulate the
// binary64 chord determinants exactly, including the world coordinates.
function middleHoleArea(vertices) {
  const scale = 2 ** 52
  const lift = (x) => BigInt(x * scale)
  let twice = 0n
  let segments = 0
  for (const [i, vertex] of vertices.entries()) {
    const [x, y] = vertex.point
    const [u, v] = vertices[(i + 1) % vertices.length].point
    twice += lift(x) * lift(v) - lift(y) * lift(u)
    const b = vertex.bulge
    if (!b) continue
    const angle = 4 * Math.atan(b)
    const radius = (Math.hypot(u - x, v - y) * (1 + b * b)) / (4 * Math.abs(b))
    segments += (radius ** 2 * (angle - Math.sin(angle))) / 2
  }
  return Number(twice) / (2 * scale ** 2) + segments
}

test('slanted channel 2:3 three necks preserve both written middle hole areas', async () => {
  const s = 2 ** 25
  const shift = -(2 ** 27)
  const stations = [-8, 0, 8]
  const rows = [
    [0, -s, 0],
    [s, -s, -0.25],
  ]
  for (const y of stations) {
    rows.push([s, y - 1, 0], [2, y - 1, 0], [2, y + 1, 0], [s, y + 1, -0.25])
  }
  rows.push([s, s, 0], [0, s, 0])
  const vertices = rows.map((_, j) => {
    const i = (rows.length - j) % rows.length
    const [u, v] = rows[i]
    return { point: [shift + 2 * u - 3 * v, shift + 3 * u + 2 * v, 0], bulge: -rows.at(i - 1)[2] }
  })
  // One ULP above rounded sqrt(13) closes all three necks.
  const norm = Math.sqrt(13)
  const out = await computePlanarContours({
    operation: 'offset',
    contours: [frame(vertices), { closed: true, vertices }],
    distance: norm + 2 ** -51,
    tolerance,
  })
  assert.equal(out.contours.length, 5)
  assert.ok(out.contours.some((c) => c.closed && !c.hole && c.area > 0))
  // Project onto the station axis, including the interiors of the arcs.
  const bound = (c, sign) =>
    (sign * projection(c.vertices, 0, (-3 * sign) / norm, (2 * sign) / norm) + shift / norm) / norm
  const holes = out.contours.filter((c) => c.hole).sort((a, b) => bound(a, -1) - bound(b, -1))
  assert.equal(holes.length, 4)
  assert.ok(holes.every((c) => c.closed && c.area < 0))
  for (const [i, y] of stations.entries()) {
    assert.ok(bound(holes[i], 1) < y && bound(holes[i + 1], -1) > y, `closed neck at ${y}`)
  }
  for (const hole of holes.slice(1, 3)) {
    assert.equal(hole.vertices.filter((v) => v.bulge).length, 3)
    const expected = middleHoleArea(hole.vertices)
    assert.ok(
      Math.abs(hole.area - expected) <= 8 * Number.EPSILON * Math.abs(expected),
      `reported hole area ${hole.area}, integrated ${expected}`,
    )
  }
})
