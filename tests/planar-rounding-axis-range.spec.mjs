import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, comparePlanarContourReadback, computePlanarContourFrame,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

// All fixture coordinates lie on this grid. Check translations without
// rounding the sum of a large origin and a small local coordinate.
const ticks = x => BigInt(x * 2 ** 76)
function localRing(points, [ox, oy] = [0, 0]) {
  return {
    closed: true,
    vertices: points.map(([x, y]) => {
      assert.equal(ticks(x - ox) + ticks(ox), ticks(x))
      assert.equal(ticks(y - oy) + ticks(oy), ticks(y))
      return { point: [x - ox, y - oy, 0], bulge: 0 }
    }),
  }
}

for (const { name, p, x, y, tolerance } of [
  { name: 'wide frame with a shared tip', p: [6e-8, 8e-8], x: 1e7, y: 2, tolerance: 1e-7 },
  { name: 'tall frame with an interior triangle', p: [1e-2, 2 ** -52], x: 4, y: 6e8, tolerance: 1e-2 },
]) {
  test(`${name} preserves every vertex across the axis range limit`, async () => {
    const a = [[0, 0], p, [x, 0], [x, y], [0, y]]
    const b = [[2, 2], [3, 3], [1, 3]]
    const request = { operation: 'union', tolerance, contours: [localRing(a), localRing(b)] }
    const expected = y === 2 ? [[...a.slice(0, 4), b[0], a[4]], b] : [a]
    assert.ok(ticks(p[0]) ** 2n + ticks(p[1]) ** 2n > ticks(tolerance) ** 2n)

    const frame = await computePlanarContourFrame(request)
    assert.equal(frame.status, 'verified_checked', frame.reason)
    assert.equal(frame.tolerance, tolerance)
    assert.equal(frame.cumulativeDistanceUpper, 0)
    assert.equal(frame.symmetricDifferenceUpper, 0)
    const local = { ...request, contours: [localRing(a, frame.origin), localRing(b, frame.origin)] }
    const proof = certifyPlanarBoolean(local, frame.localContours)
    assert.equal(proof.status, 'verified_exact', proof.reason)
    assert.equal(proof.symmetricDifferenceAreaBound, 0)

    const cycles = expected.map(points => localRing(points, frame.origin))
    function checkPoints({ origin, localContours }) {
      assert.deepEqual(origin, frame.origin)
      assert.equal(comparePlanarContourReadback(cycles, localContours).status, 'verified_checked')
      for (const ring of localContours) if ('hole' in ring) assert.equal(ring.hole, false)
    }
    checkPoints(frame)
    for (const format of ['JSON', 'KJD', 'DXF']) {
      const file = await exportPlanarContourFrame(request, format, 'meter')
      assert.equal(file.status, 'verified_checked', file.reason ?? format)
      checkPoints(await readPlanarContourFrame(file.data, format, 'meter'))
      const verified = await verifyPlanarContourFrameFile(request, file.data, format, 'meter')
      assert.deepEqual(verified, frame, format)
    }
  })
}
