import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

function offset(rings, distance, tolerance = 1e-7) {
  const contours = rings.map((points) => ({
    closed: true,
    vertices: points.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
  }))
  return computePlanarContours({ operation: 'offset', contours, distance, tolerance })
}

function checkArea(actual, expected, label) {
  const limit = Math.min(1e-7, Math.abs(expected) * 1e-4)
  assert.ok(Math.abs(actual - expected) <= limit, `${label} area ${actual}, expected ${expected}`)
}

// Measure each returned ring in its own frame. A surviving hole can be
// smaller than a single ULP of the total area of the enclosing frame.
function checkRing({ closed, hole, area, vertices }, expected) {
  assert.equal(closed, true)
  assert.equal(hole, expected < 0)
  const [ox, oy] = vertices[0].point
  let measured = 0
  for (const [i, { point, bulge: k }] of vertices.entries()) {
    const [x, y] = point
    const [u, v] = vertices[(i + 1) % vertices.length].point
    measured += ((x - ox) * (v - oy) - (y - oy) * (u - ox)) / 2
    if (k !== 0) {
      const radius = (Math.hypot(u - x, v - y) * (1 + k * k)) / (4 * k)
      const theta = 4 * Math.atan(k)
      measured += (radius ** 2 * (theta - Math.sin(theta))) / 2
    }
  }
  checkArea(area, expected, 'reported ring')
  checkArea(measured, expected, 'integrated ring')
}

// The original major arc lies on x² + (y + 60)² = 61². Its rightmost
// point is (61, -60). Subdivision can move that support by one ULP.
const cap = [
  [-11, 0, 11],
  [11, 0],
]
for (const shallow of [false, true]) {
  const kind = shallow ? 'shallow' : 'straight'
  for (const [contact, shift] of [
    ['crossing', -1],
    ['tangent', 0],
    ['gap', 1],
  ]) {
    const x = 61 + shift * 2 ** -47
    const right = shallow ? 61.25 : 62
    const neighbor = [
      [x, -61, shallow ? -(2 ** -27) : 0],
      [right, -61],
      [right, -59],
      [x, -59],
    ]
    for (const first of ['cap', 'neighbor']) {
      test(`offset original major arc ${kind}/${contact}/${first} first`, async () => {
        const rings = first === 'cap' ? [cap, neighbor] : [neighbor, cap]
        if (shift <= 0) {
          // Contact invalidates the source even if erosion consumes the neighbor.
          await assert.rejects(offset(rings, -0.25), {
            name: 'KJValidationError',
            message: /touch|overlap|intersect|contact/i,
            details: { status: 'refused', code: 'invalid_input' },
          })
          return
        }

        const { contours, area } = await offset(rings, -0.25)
        // The shifted chord clips a small circular segment off the smaller disk.
        const r = 61 - 0.25
        const h = 60 - 0.25
        const capArea = r * r * (Math.PI - Math.acos(h / r)) + h * Math.sqrt((r - h) * (r + h))
        const boxArea = shallow ? 0 : (right - x - 0.5) * 1.5
        const sorted = [...contours].sort((a, b) => b.area - a.area)
        assert.equal(sorted.length, shallow ? 1 : 2, 'surviving exteriors')
        checkRing(sorted[0], capArea)
        if (!shallow) checkRing(sorted[1], boxArea)
        checkArea(area, capArea + boxArea, 'filled')
      })
    }
  }
}

// Rotate and scale a right triangle by (a + ib). Its inward parallel
// triangle is a homothety about the incenter, with inradius equal to gap.
function rightTriangle(w, h, a, b, gap) {
  const world = (x, y) => [a * x - b * y, b * x + a * y]
  const scale = Math.hypot(a, b)
  const r = (w + h - Math.hypot(w, h)) / 2
  const distance = scale * r - gap
  const factor = gap / (scale * r)
  const [cx, cy] = world(r, r)
  const points = [world(0, 0), world(w, 0), world(0, h)]
  const tips = points.map(([x, y]) => [cx + (x - cx) * factor, cy + (y - cy) * factor])
  const area = (w * h * (gap / r) ** 2) / 2
  return { world, points, tips, distance, area, gap, scale, r }
}

function checkTriangle(ring, expected, sign, tolerance) {
  checkRing(ring, sign * expected.area)
  assert.ok(
    ring.vertices.every((v) => v.bulge === 0),
    'straight inset',
  )
  const limit = Math.min(tolerance, expected.gap * 1e-4)
  for (const [x, y] of expected.tips) {
    const found = ring.vertices.some(({ point: [u, v] }) => Math.hypot(u - x, v - y) <= limit)
    assert.ok(found, `missing inset corner (${x}, ${y})`)
  }
}

const frame = [
  [-2048, -2048],
  [2048, -2048],
  [2048, 2048],
  [-2048, 2048],
]
const triangle = rightTriangle(24, 7, 48, 64, 2 ** -22)
const [origin, end, top] = triangle.points
const split = [origin, triangle.world(12, 0), end, top]
for (const tolerance of [1e-7, 1e-9]) {
  for (const points of [triangle.points.toReversed(), split.toReversed()]) {
    for (let start = 0; start < points.length; start++) {
      const hole = points.slice(start).concat(points.slice(0, start))
      for (const first of ['frame', 'hole']) {
        const id = `${points.length} vertices/start=${start}/${first} first/tol=${tolerance}`
        test(`offset triangle hole ${id}`, async () => {
          const d = triangle.distance
          const rings = first === 'frame' ? [frame, hole] : [hole, frame]
          const { contours, area } = await offset(rings, d, tolerance)
          assert.equal(contours.length, 2, 'one exterior and one surviving hole')
          const outer = contours.find((ring) => !ring.hole)
          const inner = contours.find((ring) => ring.hole)
          assert.ok(outer && inner, 'both ring roles')
          const expanded = 4096 ** 2 + 4 * 4096 * d + Math.PI * d ** 2
          checkRing(outer, expanded)
          checkTriangle(inner, triangle, -1, tolerance)
          checkArea(area, expanded - triangle.area, 'filled')
        })
      }
    }
  }
}

// Cut off the far corner at local x=cut. After erosion the cut is
// redundant, so all three original inset corners must survive.
for (const [id, w, h, a, b, gap, cut] of [
  ['lost island', 7, 24, 640, 1536, 3 * 2 ** -24, 6 + 23 * 2 ** -37],
  ['wrong area', 3, 4, 3, 4, 2 ** -23, 2 + 2 ** -24],
]) {
  const expected = rightTriangle(w, h, a, b, gap)
  const { world, distance, scale, r } = expected
  const points = [world(0, 0), world(cut, 0), world(cut, (h * (w - cut)) / w), world(0, h)]
  const tolerance = 1e-7
  for (let start = 0; start < points.length; start++) {
    test(`offset narrow trapezoid ${id}/start=${start}`, async () => {
      const width = scale * cut - 2 * distance
      assert.ok(width > 0 && width < 8 * tolerance, 'narrow pair of parallel supports')
      assert.ok(width > (w * gap) / r, 'cut lies beyond the surviving triangle')
      const ring = points.slice(start).concat(points.slice(0, start))
      const { contours, area } = await offset([ring], -distance, tolerance)
      assert.equal(contours.length, 1, 'one surviving island')
      checkTriangle(contours[0], expected, 1, tolerance)
      checkArea(area, expected.area, 'filled')
    })
  }
}
