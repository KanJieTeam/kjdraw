import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createKJDrawSDK, exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK()
const units = 'meter'
const ring = points => ({
  closed: true, vertices: points.map(([x, y]) => ({ point: [5e8 + x, y, 0], bulge: 0 })),
})

async function* chain(json) {
  yield ['JSON', json]
  const { origin, localContours: [line] } = await readPlanarContourFrame(json, 'JSON', units)
  const doc = sdk.createDocument({ units })
  await doc.transact('Restore local turn', tx => {
    const block = tx.upsertTableRecord('blockRecords', {
      name: 'LOCAL_TURN', payload: { basePoint: [0, 0, 0], entityIds: [] },
    })
    tx.createEntity('LWPOLYLINE', line, { ownerId: block.id })
    tx.createEntity('INSERT', { blockRecordId: block.id, position: origin, scale: [1, 1, 1], rotation: 0 })
  })
  const dxf = await sdk.writeDocument(doc, { format: 'DXF', version: '2018' })
  yield ['DXF', dxf]
  yield ['KJD', await sdk.writeDocument(await sdk.readDocument(dxf, { format: 'DXF' }), { format: 'KJD' })]
}

for (const n of [48, 50]) test(`turn h=2^-${n} retains both interior cuts through JSON → DXF → KJD`, async () => {
  const h = 2 ** -n
  const request = {
    operation: 'intersection', tolerance: 1e-7,
    contours: [
      ring([[-5,-6],[5,-6],[5,4-h],[4,4-h],[0,-h],[-2,-4],[2,4],[-5,4]]),
      ring([[-6,-9],[-2,-8-4*h],[2,8-4*h],[-6,9]]),
    ],
  }
  const file = await exportPlanarContourFrame(request, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  assert.equal(file.frame.cumulativeDistanceUpper, 0)
  assert.equal(file.frame.symmetricDifferenceUpper, 0)

  // x = y/4 + h. Add the INSERT in integer ticks so neither cut rounds to 5e8.
  const ticks = x => BigInt(x / h)
  const expected = [[h,0],[0,-h],[-2,-4],[2*h,4*h],[1+h,4],[-5,4],[-5,-6],[-1.5+h,-6]]
    .map(p => p.map(ticks))
  for await (const [format, data] of chain(file.data)) {
    const { origin, localContours } = await readPlanarContourFrame(data, format, units)
    assert.deepEqual(origin, file.frame.origin)
    assert.equal(localContours.length, 1)
    assert.equal(localContours[0].closed, true)
    const points = localContours[0].vertices.map(({ point: [x,y,z], bulge }) => {
      assert.equal(z, 0)
      assert.equal(bulge, 0)
      return [ticks(x) + ticks(origin[0]) - ticks(5e8), ticks(y) + ticks(origin[1])]
    })
    const i = points.findIndex(([x,y]) => x === 1n && y === 0n)
    assert.deepEqual(points.slice(i).concat(points.slice(0,i)), expected, format)
    assert.deepEqual(await verifyPlanarContourFrameFile(request, data, format, units), file.frame)
  }

  for (const edit of ['merge', 'drop', 'move']) {
    const damaged = JSON.parse(file.data)
    const vs = damaged.localContours[0].vertices
    const at = y => vs.findIndex(v => ticks(v.point[1]) + ticks(damaged.origin[1]) === ticks(y))
    const i = at(4*h)
    if (edit === 'merge') vs[i].point = vs[at(0)].point
    if (edit === 'drop') vs.splice(i, 1)
    if (edit === 'move') vs[i].point[1] += h
    for await (const [format, data] of chain(JSON.stringify(damaged))) {
      const proof = verifyPlanarContourFrameFile(request, data, format, units)
      if (edit === 'merge') await assert.rejects(proof, { name: 'KJValidationError', message: /repeated vertices/ })
      else assert.deepEqual(await proof, { status: 'refused', reason: 'frame-mismatch' }, `${edit} ${format}`)
    }
  }
})
