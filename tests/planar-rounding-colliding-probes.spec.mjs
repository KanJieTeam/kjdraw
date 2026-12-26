import assert from 'node:assert/strict'
import test from 'node:test'
import { certifyPlanarBoolean, computePlanarContourFrame } from '../packages/kjdraw-sdk/src/index.js'

const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})
const ticks = x => BigInt(x * 2 ** 52)
const height = 2 ** -48

// Perturb the notch depth on a grid that keeps h/2 exact next to 2.
// Vary the half-span by one ulp and across the probe collision threshold.
for (const [h, span] of [
  [height, 128],
  [height - 2 ** -51, 128], [height + 2 ** -51, 128],
  [height, 128 - 2 ** -46], [height, 128 + 2 ** -45],
  [height, 128 - 2 ** -18], [height, 128 + 2 ** -18],
  [height, 128 - 2 ** -17], [height, 128 + 2 ** -17],
]) {
  test(`two close cut pairs on one edge retain exactly nine vertices (h=${h}, span=${span})`, async () => {
    const A = [[0,-2], [span,0], [-span,0]]
    const B = [[0,-h], [1,0.5-h], [2,-h], [1,2-h]]
    const request = { operation: 'difference', tolerance: 1e-7, contours: [ring(A), ring(B)] }

    // Each flank rises by 2 or 1/2 over one horizontal unit. At y=0
    // the cuts are h/2 and 2h inward from each tip, traversed right to left.
    const expected = [
      [0,-2], [span,0], [2-h/2,0], [2,-h], [2-2*h,0],
      [2*h,0], [0,-h], [h/2,0], [-span,0],
    ]
    const proof = certifyPlanarBoolean(request, [ring(expected)])
    assert.equal(proof.status, 'verified_exact', proof.reason)
    assert.equal(proof.symmetricDifferenceAreaBound, 0)

    const frame = await computePlanarContourFrame(request)
    assert.equal(frame.status, 'verified_checked', frame.reason)
    assert.equal(frame.cumulativeDistanceUpper, 0)
    assert.equal(frame.symmetricDifferenceUpper, 0)
    assert.equal(frame.localContours.length, 1)
    const [contour] = frame.localContours
    assert.equal(contour.closed, true)
    assert.equal(contour.vertices.length, 9)
    const [ox, oy, oz] = frame.origin
    assert.equal(oz, 0)
    const actual = contour.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0)
      assert.equal(bulge, 0)
      return [ticks(ox) + ticks(x), ticks(oy) + ticks(y)]
    })
    const start = actual.findIndex(([x, y]) => x === 0n && y === ticks(-2))
    assert.notEqual(start, -1)
    assert.deepEqual(actual.slice(start).concat(actual.slice(0, start)), expected.map(p => p.map(ticks)))
  })
}
