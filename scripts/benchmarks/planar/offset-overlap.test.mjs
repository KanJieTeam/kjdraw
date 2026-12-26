import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const spokes = [
  [6, 8],
  [-8, 6],
  [-6, -8],
  [8, -6],
]
const circle = (x, y, r, bulge) => ({
  closed: true,
  vertices: [-r, r].map((dx) => ({ point: [x + dx, y, 0], bulge })),
})

function input(sign, joined, count) {
  // All center distances are >= 10 > 2*4. The K4 square's center is sqrt(50)
  // from all four corners. Only the 18-unit bridge to (-8,6) can join the groups.
  const x = joined ? -26 : -30
  const centers = [[x, 6], [x, 16], [x - 10, 6], [x - 10, 16], ...spokes]
  // A second square centered at (14,2) shares the edge (6,8)--(8,-6).
  if (count === 2) centers.push([20, 10], [22, -4])
  const contours = centers.map(([u, v]) => circle(u, v, 4, sign))
  if (sign < 0) contours.unshift(circle(0, 0, 64, 1))
  return contours
}

function checkPocket(rings, sign, gap, cx, cy) {
  const matches = rings.filter(({ vertices }) =>
    vertices.every(({ point: [x, y] }) => Math.hypot(x - cx, y - cy) < 2 * gap),
  )
  assert.equal(matches.length, 1, `pocket at (${cx},${cy})`)
  const [{ vertices, hole, area }] = matches
  assert.equal(hole, sign > 0, 'hole on dilation, island on erosion')
  assert.equal(vertices.length, 4)

  // Each arc is symmetric about its spoke. Its midpoint is the nearest point
  // to the pocket center, at clearance 10 - (4 + |distance|) = gap.
  const mids = vertices.map(({ point: [x, y], bulge: k }, i) => {
    assert.ok(sign * k > 0, 'expected a circular front')
    const [u, v] = vertices[(i + 1) % 4].point
    return [x - cx + (u - x + k * (v - y)) / 2, y - cy + (v - y - k * (u - x)) / 2]
  })
  for (const [x, y] of spokes) {
    const error = Math.min(
      ...mids.map(([u, v]) => Math.hypot(u - (gap * x) / 10, v - (gap * y) / 10)),
    )
    assert.ok(error <= Math.min(tolerance, gap * 1e-6), `clearance error ${error} at (${cx},${cy})`)
  }

  // The chord square has half-side a, (10-a)^2 + a^2 = r^2. Subtract
  // four circular segments using the series for theta - sin(theta).
  const r = 10 - gap
  const a = (gap * (10 + r)) / (10 + Math.sqrt(2 * r * r - 100))
  const theta = 2 * Math.asin(a / r)
  const segment = theta ** 3 * (1 / 6 - theta ** 2 / 120)
  const expected = -sign * (4 * a * a - 2 * r * r * segment)
  for (const value of [area, measuredArea(vertices)]) {
    assert.ok(Math.abs(value / expected - 1) <= 1e-6, `pocket area ${value} vs ${expected}`)
  }
}

for (const sign of [-1, 1]) {
  const direction = sign < 0 ? 'erode' : 'dilate'
  for (const joined of [false, true]) {
    for (const count of [1, 2]) {
      for (const power of [12, 24]) {
        const layout = joined ? 'joined' : 'separate'
        test(`offset K4 ${direction}/${layout}/pockets=${count}/gap=2^-${power}`, async (t) => {
          const gap = 2 ** -power
          const distance = sign * (6 - gap)
          const contours = input(sign, joined, count)
          const out = await computePlanarContours({
            operation: 'offset',
            contours,
            distance,
            tolerance,
          }).catch((error) => {
            if (error.details?.status === 'refused') t.diagnostic(`refused ${error.details.code}`)
            throw error
          })
          const components = joined ? 1 : 2
          const holes = out.contours.filter((ring) => ring.hole).length
          const expected = sign > 0 ? [components, count] : [1 + count, components]
          assert.deepEqual([out.contours.length - holes, holes], expected, 'exteriors and holes')
          checkPocket(out.contours, sign, gap, 0, 0)
          if (count === 2) checkPocket(out.contours, sign, gap, 14, 2)
        })
      }
    }
  }
}
