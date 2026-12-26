import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { chord, covers, intersections, point } from './algebraic-audit-geometry.mjs'
import { measuredArea } from './identities.mjs'

// Both the diagonal pair and the shell/hole have clearance 2^-52 here.
// Only the area and support estimates below may round 4 + near to 5.
const near = 1 - 2 ** -53
const diagonal = [
  [-3, -4],
  [3, 4],
]
const remote = [
  [20, 0],
  [29, 0],
]
const disk = ([x, y], r = 4, bulge = 1) => ({
  closed: true,
  vertices: [-r, r].map((dx) => ({ point: [x + dx, y, 0], bulge })),
})

// A merged pair contributes two disk areas minus two circular caps.
function front(centers, radius, hole = false) {
  let area = Math.PI * radius ** 2
  if (centers.length === 2) {
    const [[x, y], [u, v]] = centers
    const a = Math.hypot(u - x, v - y) / 2
    const h = Math.sqrt((radius - a) * (radius + a))
    area = 2 * (area - radius ** 2 * Math.atan2(h, a) + a * h)
  }
  return { centers, radius, hole, area: hole ? -area : area }
}

// Lift the emitted endpoints onto a common integer grid. BigInt rejects
// nonintegral values. The audit helpers retain the exact binary bulges.
const grid = 2 ** 128
function arcs({ vertices }) {
  const points = vertices.map(({ point: [x, y] }) => point(BigInt(x * grid), BigInt(y * grid)))
  return vertices.map(({ point: [x, y], bulge }, i) => {
    assert.ok(Number.isFinite(bulge) && bulge !== 0, 'expected native arcs')
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const support = chord(a, b, bulge)
    const cx = Number(support.cx) / Number(support.d) / grid
    const cy = Number(support.cy) / Number(support.d) / grid
    const [lo, hi] = bulge > 0 ? [a, b] : [b, a]
    return { support, lo, hi, cx, cy, radius: Math.hypot(x - cx, y - cy) }
  })
}

function checkClearance(a, b) {
  assert.notEqual(a.support.key, b.support.key, 'coincident supports')
  for (const p of intersections(a.support, b.support)) {
    assert.ok(!covers(a.support, a, p) || !covers(b.support, b, p), 'lost strict clearance')
  }
}

function check({ contours, area }, expected, tolerance) {
  function checkArea(actual, target, label) {
    assert.ok(Math.abs(actual - target) <= tolerance, `${label}: ${actual} vs ${target}`)
  }

  assert.equal(contours.length, expected.length, 'boundary count')
  const remaining = new Set(expected)
  let integrated = 0
  const rings = contours.map((ring) => {
    assert.ok(ring.closed && ring.vertices.length >= 2, 'closed boundary')
    const pieces = arcs(ring)
    const matches = ({ cx, cy, radius }, [x, y], r) =>
      Math.hypot(cx - x, cy - y) + Math.abs(radius - r) <= tolerance
    const target = [...remaining].find(({ centers, radius }) =>
      centers.some((c) => matches(pieces[0], c, radius)),
    )
    assert.ok(target, 'unexpected circular support')
    remaining.delete(target)
    const { centers, radius, hole } = target
    assert.equal(ring.hole, hole, 'boundary role')
    const direction = hole ? -1 : 1
    assert.ok(
      ring.vertices.every((v) => direction * v.bulge > 0),
      'arc direction',
    )
    const used = pieces.map((p) => centers.findIndex((c) => matches(p, c, radius)))
    assert.ok(!used.includes(-1) && new Set(used).size === centers.length, 'exposed supports')
    const measured = measuredArea(ring.vertices)
    checkArea(ring.area, target.area, 'reported ring area')
    checkArea(measured, target.area, 'integrated ring area')
    integrated += measured
    return pieces
  })
  const total = expected.reduce((sum, r) => sum + r.area, 0)
  checkArea(area, total, 'reported filled area')
  checkArea(integrated, total, 'integrated filled area')

  // The matched centers, radii and roles distinguish containment from
  // disjoint islands. Exclude even a single shared point on the actual
  // sweeps, including tangencies strictly between the emitted endpoints.
  const previous = []
  for (const ring of rings) {
    for (const a of ring) {
      for (const b of previous) checkClearance(a, b)
    }
    previous.push(...ring)
  }
}

const pair = {
  name: 'diagonal pair',
  initial: diagonal.map((c) => disk(c)),
  distance: near,
  expected: diagonal.map((c) => front([c], 5)),
  after: [front(diagonal, 5.25)],
}
const cases = [
  pair,
  {
    name: 'diagonal pair with remote merger',
    initial: [...pair.initial, ...remote.map((c) => disk(c))],
    distance: near,
    expected: [...pair.expected, front(remote, 5)],
    after: [...pair.after, front(remote, 5.25)],
  },
  {
    name: 'shell and hole',
    initial: [disk([0, 0], 10), disk([4, 0], 4, -1)],
    distance: -near,
    expected: [front([[0, 0]], 9), front([[4, 0]], 5, true)],
    after: [front([[0, 0]], 9.25), front([[4, 0]], 4.75, true)],
  },
]

for (const tolerance of [1e-7, 1e-9]) {
  const offset = (contours, distance) =>
    computePlanarContours({ operation: 'offset', contours, distance, tolerance })
  test(`offset independent disks mixed gap and tangency tolerance=${tolerance}`, async () => {
    const d = 1 - 2 ** -30
    const centers = [
      [99999998, 0],
      [100000002, 0],
      [100000002, 2 * (1 + d)],
    ]
    // B must stay tangent to C even when its nearest horizontal
    // endpoint would coincide with the endpoint of A.
    for (const [i, j, k] of [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ]) {
      const out = await offset(
        [i, j, k].map((index) => disk(centers[index], 1)),
        d,
      )
      assert.equal(out.contours.length, 3)
      const observed = out.contours.map((ring) => {
        assert.equal(ring.hole, false)
        assert.ok(ring.vertices.length === 2 && ring.vertices.every((v) => v.bulge === 1))
        const [[x, y], [u, v]] = ring.vertices.map((vertex) => vertex.point)
        assert.equal(Math.hypot(x - u, y - v), 2 * (1 + d))
        return [(x + u) / 2, (y + v) / 2]
      })
      assert.deepEqual(
        observed.sort(([x, y], [u, v]) => x - u || y - v),
        centers,
      )
      assert.ok(Math.abs(out.area - 3 * Math.PI * (1 + d) ** 2) < tolerance)
    }
  })
  for (const { name, initial, distance, expected, after } of cases) {
    const label = `offset independent disks ${name} tolerance=${tolerance}`

    test(`${label} strict clearance`, async () => {
      check(await offset(initial, distance), expected, tolerance)
    })

    test(`${label} refeed +0.25`, async () => {
      const { contours } = await offset(initial, distance)
      const next = await offset(
        contours.map(({ closed, vertices }) => ({ closed, vertices })),
        0.25,
      )
      check(next, after, tolerance)
    })
  }
}

test('offset independent disks preserve a gap across two world coordinate spacings', async () => {
  const y = 450000000 + 2 ** -24
  const centers = [
    [899999998, y],
    [900000002, y],
  ]
  const d = 1 - 2 ** -25
  const out = await computePlanarContours({
    operation: 'offset',
    contours: centers.map((c) => disk(c, 1)),
    distance: d,
    tolerance: 1e-7,
  })
  assert.equal(out.contours.length, 2)
  for (const ring of out.contours) {
    assert.ok(!ring.hole && ring.vertices.length === 2 && ring.vertices.every((v) => v.bulge === 1))
    const [[x, y], [u, v]] = ring.vertices.map((vertex) => vertex.point)
    assert.ok(centers.some(([a, b]) => x - a === a - u && y - b === b - v))
    const r = Math.hypot(x - u, y - v) / 2
    assert.ok(r < 2 && Math.abs(r - (1 + d)) <= 1e-7)
  }
  assert.ok(Math.abs(out.area - 2 * Math.PI * (1 + d) ** 2) <= 1e-7)
})
