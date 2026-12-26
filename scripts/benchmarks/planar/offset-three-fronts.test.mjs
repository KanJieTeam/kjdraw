import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const circles = [
  [120000, -5, 60000],
  [-5, 120000, 60000],
  [-44996, -60003, 15000],
]
const distance = 60000
const tolerance = 1e-7
const cross = ([x, y], [u, v]) => x * v - y * u
const chord = ([x, y], [u, v]) => Math.hypot(x - u, y - v)

// The hole sweeps are below 1e-8 radians, where theta - sin(theta) rounds to zero.
function segment(radius, theta) {
  const delta =
    Math.abs(theta) < 1e-3 ? theta ** 3 * (1 / 6 - theta ** 2 / 120) : theta - Math.sin(theta)
  return (radius ** 2 * delta) / 2
}

function referenceHole() {
  // The centers surround the origin. Equal positive powers rule out a common
  // point (a convex combination of the three powers at p is |p|² + 25).
  const tips = circles.map(([x, y, r], i) => {
    const power = x * x + y * y - (r + distance) ** 2
    assert.equal(power, 25)
    const [u, v] = circles[(i + 1) % 3]
    // The radical axis is t*n. Rationalize the smaller root of
    // |n|² t² - 2 h t + power = 0 to retain the near intersection.
    const nx = v - y,
      ny = x - u
    const h = x * nx + y * ny
    assert.ok(h > 0, 'origin inside the triangle of centers')
    const discriminant = h * h - power * (nx * nx + ny * ny)
    assert.ok(discriminant > 0, 'each pair of fronts crosses twice')
    const t = power / (h + Math.sqrt(discriminant))
    return [t * nx, t * ny]
  })

  let area = 0
  for (const [i, tip] of tips.entries()) {
    const previous = tips.at(i - 1)
    const radius = circles[i][2] + distance
    const theta = 2 * Math.asin(chord(previous, tip) / (2 * radius))
    assert.ok(cross(previous, tip) > 0, 'near intersections enclose the origin')
    area += cross(previous, tip) / 2 - segment(radius, theta)
  }
  assert.ok(Math.abs(area - 1.01723438648e-7) < 1e-18, `reference hole area ${area}`)
  return { tips, area }
}

function signedArea({ closed, hole, vertices }) {
  assert.equal(closed, true)
  let area = 0
  let angle = 0
  for (const [i, { point, bulge }] of vertices.entries()) {
    assert.ok(Number.isFinite(bulge) && bulge > 0, 'preserve the expanding circular arcs')
    const next = vertices[(i + 1) % vertices.length].point
    const length = chord(point, next)
    const det = cross(point, next)
    // A positive bulge bows right by at most length * bulge / 2. Check that
    // replacing the arc by its chord preserves winding about the origin.
    assert.ok(det > 0 || -det > (length ** 2 * bulge) / 2, 'origin clear of the circular segment')
    angle += Math.atan2(det, point[0] * next[0] + point[1] * next[1])
    const radius = (length * (1 + bulge ** 2)) / (4 * bulge)
    area += det / 2 + segment(radius, 4 * Math.atan(bulge))
  }
  assert.equal(Math.round(angle / (2 * Math.PI)), hole ? -1 : 1, 'winding about the origin')
  return area
}

async function offset(order, d) {
  const contours = order.map((i) => {
    const [x, y, r] = circles[i]
    return {
      closed: true,
      vertices: [-r, r].map((dx) => ({ point: [x + dx, y, 0], bulge: 1 })),
    }
  })
  const result = await computePlanarContours({
    operation: 'offset',
    contours,
    distance: d,
    tolerance,
  })
  const exteriors = result.contours.filter((ring) => !ring.hole)
  assert.equal(exteriors.length, 1, 'one exterior')
  assert.ok(exteriors[0].area > 0 && signedArea(exteriors[0]) > 0, 'counterclockwise exterior')
  return result.contours.filter((ring) => ring.hole)
}

const expected = referenceHole()
for (const order of [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
]) {
  test(`offset three fronts ${order.join('')} retains the central hole`, async () => {
    const holes = await offset(order, distance)
    assert.equal(holes.length, 1, 'one hole')
    const [hole] = holes
    for (const tip of expected.tips) {
      assert.ok(
        hole.vertices.some(({ point }) => chord(point, tip) <= tolerance),
        `missing tip ${tip}`,
      )
    }
    // The hole is smaller than one ULP of the filled area. Check it separately.
    for (const [label, area] of [
      ['reported', hole.area],
      ['integrated', signedArea(hole)],
    ]) {
      const error = Math.abs(area / -expected.area - 1)
      assert.ok(error <= 1e-6, `${label} signed hole area ${area}, relative error ${error}`)
    }
  })
}

test('offset three fronts closes the central hole at 60000.001', async () => {
  const d = 60000.001
  // All three disks now contain the origin, so their union is star-shaped.
  assert.ok(circles.every(([x, y, r]) => Math.hypot(x, y) < r + d))
  const holes = await offset([0, 1, 2], d)
  assert.equal(holes.length, 0, 'no remaining hole')
})
