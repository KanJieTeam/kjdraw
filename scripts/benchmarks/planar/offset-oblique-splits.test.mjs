import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  computePlanarContours,
  computePlanarContourSequence,
} from '../../../packages/kjdraw-sdk/src/planar-contours.js'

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
const frame = [
  [-20, -15],
  [20, -15],
  [20, 15],
  [-20, 15],
]

// Route, direction, rotation/scale (a + ib)/n, gap exponent. The integer
// hypotenuses and power-of-two denominators keep both gaps and inputs exact.
const cases = [
  ['direct', 1, -20, 21, 16, 24],
  ['direct', 1, -20, 21, 32, 23],
  ['direct', 1, -20, 21, 64, 22],
  ['two-step', -1, 29, 420, 256, 24],
  ['two-step', 1, 29, 420, 256, 24],
]

// Evaluate theta - sin(theta) without cancellation for the two tiny arcs.
function segment(theta) {
  if (Math.abs(theta) > 0.01) return theta - Math.sin(theta)
  const u = theta * theta
  return theta * u * (1 / 6 - u * (1 / 120 - u / 5040))
}

function signedArea(vertices, tolerance) {
  const [ox, oy] = vertices[0].point
  let sum = 0
  for (const [i, { point, bulge: k = 0 }] of vertices.entries()) {
    const [x, y] = point
    const [u, v] = vertices[(i + 1) % vertices.length].point
    const chord = Math.hypot(u - x, v - y)
    assert.ok(chord > tolerance, `edge ${i} chord ${chord} <= ${tolerance}`)
    sum += (x - ox) * (v - oy) - (y - oy) * (u - ox)
    if (k) {
      const radius = (chord * (1 + k * k)) / (4 * k)
      sum += radius ** 2 * segment(4 * Math.atan(k))
    }
  }
  return sum / 2
}

// In unrotated coordinates the left room has half-height h. Each circular
// front meets y=0 at the tip and y=+/-h at a clipped corner.
function reference(h, sign, scale, transform) {
  const r = 4 - h
  const back = -11 + r
  const x = Math.sqrt(r * r - 1)
  const edge = Math.sqrt(r * r - (1 - h) ** 2)
  const chord = Math.hypot(h, (h * (2 - h)) / (edge + x))
  const theta = 2 * Math.asin(chord / (2 * r))
  const k = sign * Math.tan(theta / 4)
  const y = sign * h
  // Two trapezoids minus two circular segments, with the output winding.
  const area = h * (2 * (8 - r) - x - edge) - r * r * segment(theta)
  return {
    area: -sign * scale ** 2 * area,
    chord: scale * chord,
    corners: [
      [transform(back, y), 0],
      [transform(-3 - edge, y), k],
      [transform(-3 - x, 0), k],
      [transform(-3 - edge, -y), 0],
      [transform(back, -y), 0],
    ],
  }
}

function checkRoom({ vertices, area }, expected, limit, tolerance) {
  const measured = signedArea(vertices, tolerance)
  const error = Math.max(Math.abs(measured / expected.area - 1), Math.abs(area / expected.area - 1))
  assert.ok(
    error <= 1e-6,
    `${vertices.length} vertices, expected area ${expected.area}, integrated ${measured}, reported ${area}, relative error ${error}`,
  )
  assert.equal(vertices.length, 5, 'three straight sides and two native arcs')
  const distance = ([x, y], [u, v]) => Math.hypot(u - x, v - y)
  const start = vertices.findIndex((v) => distance(v.point, expected.corners[0][0]) <= limit)
  assert.notEqual(start, -1, 'missing back corner')
  for (const [i, [point, k]] of expected.corners.entries()) {
    const v = vertices[(start + i) % vertices.length]
    assert.ok(distance(v.point, point) <= limit, `corner ${i}`)
    assert.ok(Math.abs((v.bulge ?? 0) - k) <= Math.abs(k) * 1e-6, `outgoing bulge ${i}`)
  }
}

for (const [route, sign, a, b, n, exponent] of cases) {
  const hole = sign > 0
  const direction = hole ? 'dilate' : 'erode'
  const label = `oblique bridge ${route}/${direction} n=${n} gap=2^-${exponent}`
  for (const tolerance of [1e-7, 1e-9]) {
    test(`${label} eps=${tolerance}`, async (t) => {
      const transform = (x, y) => [(a * x - b * y) / n, (b * x + a * y) / n, 0]
      const ring = (points) => ({
        closed: true,
        vertices: points.map(([x, y]) => ({ point: transform(x, y), bulge: 0 })),
      })
      const initial = hole ? [ring(frame), ring(bridge.toReversed())] : [ring(bridge)]
      const scale = Math.sqrt(a * a + b * b) / n
      const h = 2 ** -exponent
      const expected = reference(h, sign, scale, transform)
      assert.ok(expected.chord > tolerance, 'both ideal arc chords must survive writeback')
      const step = (d) => ({ operation: 'offset', distance: sign * scale * d })
      const request =
        route === 'direct'
          ? computePlanarContours({ contours: initial, ...step(4 - h), tolerance })
          : computePlanarContourSequence({ initial, steps: [step(2), step(2 - h)], tolerance })
      const result = await request.catch((error) => {
        const detail = error.details?.diagnostic ?? error.details
        if (detail?.status === 'refused') t.diagnostic(`refused ${detail.code} ${error.message}`)
        throw error
      })
      const { contours, receipt } = result.geometry ?? result
      const count = hole ? 3 : 2
      const receipts = result.steps ?? [receipt]
      assert.equal(receipts.length, route === 'direct' ? 1 : 2)
      for (const stepReceipt of receipts) {
        assert.equal(stepReceipt.resultCount, count)
        assert.equal(stepReceipt.tolerance, tolerance)
        assert.equal(stepReceipt.backendTolerance, tolerance)
        assert.ok(stepReceipt.validation?.maxTranslationError <= tolerance)
      }
      assert.equal(contours.length, count)
      for (const c of contours) {
        assert.equal(c.closed, true)
        assert.equal(c.hole, c.area < 0)
      }
      // Locate the two rooms by projection onto the rotated x axis.
      const rooms = contours.filter((c) => c.hole === hole)
      assert.equal(rooms.length, 2)
      const side = (s) =>
        rooms.filter((c) => c.vertices.every(({ point: [x, y] }) => s * (a * x + b * y) > 0))
      assert.equal(side(1).length, 1, 'right room')
      const left = side(-1)
      assert.equal(left.length, 1, 'left room')
      checkRoom(left[0], expected, Math.min(tolerance, scale * h * 1e-6), tolerance)
    })
  }
}
