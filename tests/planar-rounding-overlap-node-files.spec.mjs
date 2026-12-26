import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, createKJDrawSDK, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK()
const units = 'meter'
const ring = points => ({
  closed: true, vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})
const request = {
  operation: 'difference', tolerance: 1e-7,
  contours: [ring([[0, 0], [4, 0], [4, 4], [0, 4]]), ring([[4, 1], [5, 1], [5, 3], [4, 3]])],
}
const expected = [[0, 0], [4, 0], [4, 1], [4, 3], [4, 4], [0, 4]]
const write = (doc, format) =>
  sdk.writeDocument(doc, format === 'DXF' ? { format, version: '2018' } : { format })

async function checkFile(data, format, frame, omitted = []) {
  const { origin, localContours } = await readPlanarContourFrame(data, format, units)
  assert.deepEqual(origin, frame.origin)
  assert.equal(localContours.length, 1)
  const [outer] = localContours
  assert.equal(outer.closed, true)
  const [ox, oy] = origin
  const wanted = expected.filter(([x, y]) => x !== 4 || !omitted.includes(y))
  const points = outer.vertices.map(({ point, bulge }) => {
    assert.equal(bulge, 0)
    return point
  })
  const start = points.findIndex(([x, y]) => x === -ox && y === -oy)
  assert.ok(start >= 0)
  assert.deepEqual(points.slice(start).concat(points.slice(0, start)),
    wanted.map(([x, y]) => [x - ox, y - oy, 0]))

  // Removing either overlap endpoint preserves the filled set and changes the directed cycle.
  const world = ring(points.map(([x, y]) => [x + ox, y + oy]))
  assert.equal(certifyPlanarBoolean(request, [world]).status, 'verified_exact')
  const result = await verifyPlanarContourFrameFile(request, data, format, units)
  assert.deepEqual(result, omitted.length ? { status: 'refused', reason: 'frame-mismatch' } : frame)
}

for (const format of ['KJD', 'DXF']) {
  const other = format === 'KJD' ? 'DXF' : 'KJD'
  test(format + ' overlap endpoints survive two round trips through ' + other, async t => {
    const file = await exportPlanarContourFrame(request, format, units)
    assert.equal(file.status, 'verified_checked', file.reason)
    const { frame } = file
    assert.equal(frame.tolerance, request.tolerance)
    assert.equal(frame.cumulativeDistanceUpper, 0)
    assert.equal(frame.symmetricDifferenceUpper, 0)
    let data = file.data
    await checkFile(data, format, frame)
    for (const next of [other, format, other, format]) {
      const doc = await sdk.readDocument(data, { format: next === format ? other : format })
      data = await write(doc, next)
      await checkFile(data, next, frame)
    }

    for (const omitted of [[1], [3], [1, 3]]) await t.test('rejects missing y=' + omitted, async () => {
      const doc = await sdk.readDocument(data, { format })
      const line = doc.listEntities().find(e => e.type === 'LWPOLYLINE')
      const [ox, oy] = frame.origin
      const vertices = line.payload.vertices.filter(({ point: [x, y] }) =>
        x !== 4 - ox || !omitted.some(h => y === h - oy))
      await doc.transact('Remove overlap endpoints', tx => tx.updateObject(line.id, { payload: { vertices } }))
      await checkFile(await write(doc, format), format, frame, omitted)
    })
  })
}
