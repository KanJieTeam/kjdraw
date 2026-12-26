import assert from 'node:assert/strict'
import test from 'node:test'
import { computePlanarContourFrame } from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7
// The binary64 tolerance and all fixture coordinates are exact on this grid.
const ticks = x => BigInt(x * 2 ** 76)
const threshold = 2n * ticks(tolerance) ** 2n
const ring = rows => ({
  closed: true,
  vertices: rows.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function twiceSignedArea({ vertices }) {
  return vertices.reduce((sum, { point: [x, y] }, i) => {
    const [u, v] = vertices[(i + 1) % vertices.length].point
    return sum + ticks(x) * ticks(v) - ticks(y) * ticks(u)
  }, 0n)
}

for (const [dx, above] of [[5.75, true], [5.5, false]]) {
  for (let start = 0; start < 3; start++) {
    test(`frame source area ${above ? 'above' : 'below'} tolerance squared, triangle start ${start}`, async () => {
      const a = ring([[0, 0], [4, 0], [4, 2], [0, 2]])
      const triangle = [[2, 2], [2 + dx, 18], [2 + 0.75 * dx, 14 + 2 ** -48]]
      const b = ring(triangle.slice(start).concat(triangle.slice(0, start)))
      const area = twiceSignedArea(b)
      assert.equal(area, ticks(dx) * ticks(2 ** -48))
      assert.ok(above ? area > threshold : area < threshold)

      const frame = await computePlanarContourFrame({ operation: 'union', tolerance, contours: [a, b] })
      if (!above) {
        assert.deepEqual(frame, { status: 'refused', reason: 'source-area' })
        return
      }
      assert.equal(frame.status, 'verified_checked', frame.reason)
      assert.equal(frame.cumulativeDistanceUpper, 0)
      assert.equal(frame.symmetricDifferenceUpper, 0)
      assert.deepEqual(frame.localContours.map(twiceSignedArea).sort(), [twiceSignedArea(a), area].sort())
    })
  }
}
