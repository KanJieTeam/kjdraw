import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const relative = 1e-10

// The long edge runs from (-m,-d) to (m,d). The lower semicircle runs
// clockwise from (15u,y) to (11u,y). Keep the tiny original y ordinate
// even when the world origin moves.
function fixture(scale, tx, ty) {
  const m = scale * 2 ** 29
  const u = scale * 2 ** -28
  const d = scale * 7 * 2 ** -32
  const y = scale * 9 * 2 ** -86
  const points = [
    [-m, -d],
    [m, d],
    [15 * u, y],
    [11 * u, y],
  ].map(([x, y]) => {
    const point = [tx + x, ty + y, 0]
    assert.equal(point[0] - tx, x, 'exact x translation')
    assert.equal(point[1] - ty, y, 'exact y translation')
    return point
  })
  return { points, d, u, m, y, tx, ty }
}

function outline(points, reverse, start) {
  const vertices = points.map((_, i) => {
    const index = (start + 4 + (reverse ? -i : i)) % 4
    const arc = index === (reverse ? 3 : 2)
    return { point: points[index], bulge: arc ? (reverse ? 1 : -1) : 0 }
  })
  return { closed: true, vertices }
}

function reference({ d, u, m, y }) {
  const slope = d / m
  // Outside the diameter, the vertical thickness tapers linearly to zero.
  // A surviving disk center must be below y (the highest input point is
  // at height d), so its radial projection hits the lower semicircle.
  // Conversely a disk inside the circle and below the long edge stays
  // within the diameter's horizontal span, entirely inside the outline.
  assert.ok(slope * (11 * u) > y && slope * (15 * u) - y < d)
  const center = [13 * u, y]
  const radius = 2 * u - d
  const norm = Math.hypot(1, slope)
  const h = d - (slope * center[0] - y) / norm
  assert.ok(h > 0 && radius - h > tolerance, 'surviving minor segment')
  const half = Math.sqrt((radius - h) * (radius + h))
  const endpoint = (t) => [center[0] + (h * slope + t) / norm, center[1] + (t * slope - h) / norm]
  return {
    center,
    radius,
    left: endpoint(-half),
    right: endpoint(half),
    bulge: half / (radius + h),
    area: radius ** 2 * Math.atan2(half, h) - h * half,
  }
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual / expected - 1) <= relative, `${label}: ${actual} vs ${expected}`)
}

function check(out, target, { tx, ty }) {
  assert.equal(out.receipt.resultCount, 1)
  assert.equal(out.contours.length, 1, 'one surviving cap')
  const [cap] = out.contours
  assert.equal(cap.closed, true)
  assert.equal(cap.hole, false)
  const { vertices } = cap
  assert.equal(vertices.length, 2, 'one native circular arc and one line')
  const i = vertices.findIndex((v) => v.bulge > 0)
  assert.notEqual(i, -1, 'missing CCW native arc')
  const { point: a, bulge: b } = vertices[i]
  const { point: z, bulge: line } = vertices[1 - i]
  assert.ok(line === 0, 'the closing edge must be straight')
  near(b, target.bulge, 'arc bulge')

  // Measure relative to the small radius, never the length of the source
  // edge or the world coordinates of the translated cap.
  const position = (x, y, [px, py], label) => {
    const error = Math.hypot(x - px, y - py)
    assert.ok(error <= relative * target.radius, `${label} error ${error}`)
  }
  position(a[0] - tx, a[1] - ty, target.left, 'left endpoint')
  position(z[0] - tx, z[1] - ty, target.right, 'right endpoint')

  const dx = z[0] - a[0]
  const dy = z[1] - a[1]
  const radius = (Math.hypot(dx, dy) * (1 + b * b)) / (4 * b)
  const f = (1 / b - b) / 4
  near(radius, target.radius, 'arc radius')
  position(a[0] - tx + dx / 2 - f * dy, a[1] - ty + dy / 2 + f * dx, target.center, 'arc center')

  // Integrate the emitted arc and its chord independently of both area
  // reports. The entire cap is smaller than an absolute 1e-15 area floor.
  const sweep = 4 * Math.atan(b)
  const integrated = (radius ** 2 * (sweep - Math.sin(sweep))) / 2
  near(integrated, target.area, 'integrated area')
  near(cap.area, target.area, 'ring area')
  near(out.area, target.area, 'filled area')
}

for (const [name, scale, tx, ty] of [
  ['original', 1, 0, 0],
  ['smaller', 0.75, 0, 0],
  ['larger', 1.5, 0, 0],
  ['translated', 1, -(2 ** -12), 2 ** -35],
  ['scaled and translated', 1.5, 2 ** -13, -(2 ** -35)],
]) {
  for (const reverse of [false, true]) {
    for (let start = 0; start < 4; start++) {
      test(`offset cap winding ${name} ${reverse ? 'CCW' : 'CW'} start=${start}`, async () => {
        const input = fixture(scale, tx, ty)
        const target = reference(input)
        const out = await computePlanarContours({
          operation: 'offset',
          contours: [outline(input.points, reverse, start)],
          distance: -input.d,
          tolerance,
        })
        check(out, target, input)
      })
    }
  }
}
