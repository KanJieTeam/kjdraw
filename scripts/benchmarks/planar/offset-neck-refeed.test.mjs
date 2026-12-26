import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea, projection } from './identities.mjs'

const g = 2 ** -40
const tolerance = 1e-9

function source(opposed, hole) {
  const roof = [
    [4, 2 + g, 0],
    [1, 2 + g, -1],
    [-1, 2 + g, 0],
    [-4, 2 + g, 0],
  ]
  const floor = opposed
    ? roof.map(([x, y, b]) => [-x, -y, b])
    : [
        [-4, -1 - g, 0],
        [4, -1 - g, 0],
      ]
  const rows = floor.concat(roof)
  const vertices = rows.map(([x, y, b], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : b,
  }))
  if (!hole) return [{ vertices }]
  const frame = [-16, 16].map((x) => ({ point: [x, 0, 0], bulge: 1 }))
  return [{ vertices: frame }, { vertices: vertices.reverse() }]
}

function offset(rings, distance) {
  return computePlanarContours({
    operation: 'offset',
    distance,
    tolerance,
    contours: rings.map(({ vertices }) => ({ closed: true, vertices })),
  })
}

// Integrate the width of the right face from the floor (or mirror axis)
// to the roof. At depth 1 the two halves still share an open strip.
function reference(opposed, d) {
  const radius = 2 + d
  const base = opposed ? 0 : d - g
  const height = 1 + g - d - base
  const overlap = Math.max(0, (opposed ? 1 : 2) * (d - g))
  const cut = Math.sqrt(overlap * (2 * radius - overlap))
  // Primitive of sqrt(radius^2 - z^2), with z measured down from the center.
  const sector = (z, x) => (z * x + radius ** 2 * Math.atan2(z, x)) / 2
  const removed = sector(radius - overlap, cut) - sector(1 + d, Math.sqrt(3 + 2 * d))
  const area = (opposed ? 2 : 1) * ((3 - d) * height - removed)
  return { area, base, cut }
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function check(out, opposed, hole, d) {
  const { area, base, cut } = reference(opposed, d)
  const sign = hole ? -1 : 1
  const parts = out.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, d === 0 ? 1 : 2)
  assert.equal(out.contours.length, parts.length + Number(hole))
  const frame = hole ? Math.PI * (17 + d) ** 2 : 0
  if (hole) {
    const outer = out.contours.find((c) => !c.hole)
    assert.ok(outer.closed && outer.area > 0)
    near(outer.area, frame, 'frame area', 2e-11)
    near(measuredArea(outer.vertices), frame, 'integrated frame', 2e-11)
  }
  near(out.area, frame + sign * 2 * area, 'filled area', 2e-11)
  for (const c of parts) {
    const expected = (sign * 2 * area) / parts.length
    assert.ok(c.closed && sign * c.area > 0)
    near(c.area, expected, 'face area')
    near(measuredArea(c.vertices), expected, 'integrated face')
  }
  if (d === 0) {
    const { vertices } = parts[0]
    // The shared arc endpoint lies exactly above the wall midpoint.
    assert.ok(vertices.some(({ point: [x, y] }) => x === 0 && y === g))
    if (opposed) assert.ok(vertices.some(({ point: [x, y] }) => x === 0 && y === -g))
    return
  }
  for (const side of [-1, 1]) {
    const part = parts.find((c) => c.vertices.every(({ point }) => side * point[0] > 0))
    assert.ok(part, `missing face on side ${side}`)
    const arcs = part.vertices.filter((v) => v.bulge)
    assert.equal(arcs.length, opposed ? 2 : 1)
    assert.ok(arcs.every((v) => sign * v.bulge < 0))
    near(projection(part.vertices, 0, side, 0), 3 - d, 'outer wall')
    near(-projection(part.vertices, 0, -side, 0), cut, 'inner lip', 1e-11)
    assert.ok(
      part.vertices.some(({ point: [x, y] }) => Math.hypot(x - side * cut, y - base) < 1e-11),
    )
  }
}

function refeed(first, hole, variant) {
  if (variant === 'mirror') return first.contours
  const neck = first.contours.find((c) => c.hole === hole)
  const v = neck.vertices
  const i = v.findIndex(({ point: [x, y], bulge }, j) => {
    const [u, w] = v[(j + 1) % v.length].point
    return !bulge && y === -g && w === -g && x === -u && Math.abs(x) === 3
  })
  assert.ok(i >= 0, 'intact straight wall')
  if (variant === 'flat') return first.contours
  // Only subdivide the returned wall. Keep all native arc seams unchanged.
  const vertices = v.slice()
  vertices.splice(i + 1, 0, { point: [0, -g, 0], bulge: 0 })
  return first.contours.map((c) => (c === neck ? { vertices } : c))
}

for (const variant of ['flat', 'subdivided', 'mirror']) {
  for (const hole of [false, true]) {
    for (const d of [1e-6, 0.1]) {
      test(`neck refeed ${variant} hole=${hole} d=${d}`, async () => {
        const opposed = variant === 'mirror'
        const sign = hole ? 1 : -1
        const first = await offset(source(opposed, hole), sign)
        check(first, opposed, hole, 0)
        const next = await offset(refeed(first, hole, variant), sign * d)
        check(next, opposed, hole, d)
      })
    }
  }
}
