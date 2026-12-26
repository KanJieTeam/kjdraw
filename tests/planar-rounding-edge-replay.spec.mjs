import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7
const formats = ['JSON', 'KJD', 'DXF']
const units = 'meter'
const ticks = x => BigInt(x * 2 ** 80)
const lengthSquared = ([x, y]) => ticks(x) ** 2n + ticks(y) ** 2n
const triangle = [[2, 2], [3, 3], [1, 3]]

function union(p) {
  const rows = [[[0, 0], p, [4, 0], [4, 2], [0, 2]], triangle]
  const contours = rows.map(points => ({
    closed: true,
    vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
  }))
  return { operation: 'union', tolerance, contours }
}

function checkWorld({ origin, localContours }, expected, context) {
  assert.equal(origin[2], 0, context)
  assert.equal(localContours.length, 2, context)
  const rings = localContours.toSorted((a, b) => a.vertices.length - b.vertices.length)
  const actual = rings.map(ring => {
    assert.equal(ring.closed, true, context)
    if ('hole' in ring) assert.equal(ring.hole, false, context)
    const points = ring.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0, context)
      assert.equal(bulge, 0, context)
      return [ticks(origin[0]) + ticks(x), ticks(origin[1]) + ticks(y)]
    })
    // Rotate to the common vertex without reversing the directed cycle.
    const start = points.findIndex(([x, y]) => x === ticks(2) && y === ticks(2))
    assert.notEqual(start, -1, context)
    return points.slice(start).concat(points.slice(0, start))
  })
  assert.deepEqual(actual, expected, context)
}

function checkFrame(frame, expected, context) {
  assert.equal(frame.status, 'verified_checked', frame.reason ?? context)
  assert.equal(frame.tolerance, tolerance, context)
  assert.equal(frame.cumulativeDistanceUpper, 0, context)
  assert.equal(frame.symmetricDifferenceUpper, 0, context)
  checkWorld(frame, expected, context)
}

for (const p of [
  [tolerance, 2 ** -52],
  [6e-8, 8e-8],
  [1.25e-8, 9.921567416492215e-8],
  [2.5e-8, 9.682458365518543e-8],
]) {
  test(`lossless files retain the edge to (${p.join(', ')}) just above tolerance`, async () => {
    assert.deepEqual(p.map(x => Number(ticks(x)) * 2 ** -80), p)
    assert.ok(lengthSquared(p) > ticks(tolerance) ** 2n)
    const request = union(p)
    const expected = [triangle, [[2, 2], [0, 2], [0, 0], p, [4, 0], [4, 2]]]
      .map(row => row.map(point => point.map(ticks)))
    checkFrame(await computePlanarContourFrame(request), expected, 'compute')
    for (const format of formats) {
      const file = await exportPlanarContourFrame(request, format, units)
      assert.equal(file.status, 'verified_checked', file.reason ?? format)
      checkFrame(file.frame, expected, `${format} export`)
      const decoded = await readPlanarContourFrame(file.data, format, units)
      checkWorld(decoded, expected, `${format} readback`)
      const proof = await verifyPlanarContourFrameFile(request, file.data, format, units)
      checkFrame(proof, expected, `${format} verification`)
      if (format === 'JSON') {
        const fileData = JSON.parse(file.data)
        const matches = fileData.localContours.flatMap(ring => ring.vertices).filter(({ point }) =>
          p.every((value, i) => ticks(fileData.origin[i]) + ticks(point[i]) === ticks(value)))
        assert.equal(matches.length, 1)
        // Change only the stored x coordinate of p by one binary64 step.
        const { point } = matches[0]
        const x = new Float64Array([point[0]])
        const bits = new BigUint64Array(x.buffer)
        bits[0] += 1n
        point[0] = x[0]
        const replay = await verifyPlanarContourFrameFile(request, JSON.stringify(fileData), format, units)
        assert.deepEqual(replay, { status: 'refused', reason: 'frame-mismatch' })
      }
    }
    assert.deepEqual(request, union(p))
  })
}

test('moving the first endpoint one x ulp lower puts the edge below tolerance', async () => {
  const p = [tolerance - 2 ** -76, 2 ** -52]
  assert.ok(lengthSquared(p) < ticks(tolerance) ** 2n)
  const request = union(p)
  for (const format of formats) {
    const file = await exportPlanarContourFrame(request, format, units)
    assert.deepEqual(file, { status: 'refused', reason: 'source-edge' }, format)
    assert.equal('data' in file, false, format)
  }
})
