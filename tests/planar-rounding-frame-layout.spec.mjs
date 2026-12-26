import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createKJDrawSDK, exportPlanarContourFrame, KJValidationError,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const units = 'meter'
const { request } = roundingCases()[0]

async function drawing() {
  const file = await exportPlanarContourFrame(request, 'KJD', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  return file
}

// Change only the registries and layout links. The INSERT and its two
// directed polylines stay identical to the verified drawing.
for (const [name, change] of [
  ['frame block listed as paper space', ({ spaces, blockId }) => spaces.paperSpaceIds.push(blockId)],
  ['paper layout referencing the frame block', ({ layout, blockId }) => {
    layout.payload.blockRecordId = blockId
  }],
  ['frame block replacing both paper space and its layout target', ({ spaces, layout, blockId }) => {
    spaces.paperSpaceIds[0] = blockId
    layout.payload.blockRecordId = blockId
  }],
  ['duplicate paper space ID', ({ spaces }) => spaces.paperSpaceIds.push(spaces.paperSpaceIds[0])],
  ['duplicate paper layout ID', ({ spaces, layout }) => spaces.layoutIds.push(layout.id)],
  ['duplicate frame block registration', ({ tables, blockId }) => tables.blockRecords.recordIds.push(blockId)],
  ['paper and model layouts targeting the same block', ({ spaces, layout }) => {
    layout.payload.blockRecordId = spaces.modelSpaceId
  }],
]) {
  test(`KJD frame rejects ${name}`, async () => {
    const { data } = await drawing()
    const doc = JSON.parse(data)
    const { spaces, objects, tables } = doc
    const insert = Object.values(objects).find(o => o.type === 'INSERT')
    const blockId = insert.payload.blockRecordId
    const layout = spaces.layoutIds.map(id => objects[id])
      .find(o => o.payload.blockRecordId === spaces.paperSpaceIds[0])
    assert.ok(layout)
    assert.ok(!spaces.paperSpaceIds.includes(blockId))
    change({ spaces, layout, tables, blockId })
    const changed = JSON.stringify(doc)
    await assert.rejects(readPlanarContourFrame(changed, 'KJD', units), KJValidationError)
    await assert.rejects(verifyPlanarContourFrameFile(request, changed, 'KJD', units), KJValidationError)
  })
}

test('a standalone frame survives KJD to DXF to KJD with its paper layout intact', async () => {
  const sdk = createKJDrawSDK()
  const { frame, data } = await drawing()
  const original = await sdk.readDocument(data, { format: 'KJD' })
  const dxf = await sdk.writeDocument(original, { format: 'DXF', version: '2018' })
  assert.deepEqual(await verifyPlanarContourFrameFile(request, dxf, 'DXF', units), frame)
  const reopened = await sdk.readDocument(dxf, { format: 'DXF' })
  const kjd = await sdk.writeDocument(reopened, { format: 'KJD' })
  assert.deepEqual(await verifyPlanarContourFrameFile(request, kjd, 'KJD', units), frame)
  const { spaces, objects } = JSON.parse(kjd)
  const blockId = Object.values(objects).find(o => o.type === 'INSERT').payload.blockRecordId
  const targets = spaces.layoutIds.map(id => objects[id].payload.blockRecordId)
  assert.ok(spaces.paperSpaceIds.length > 0)
  assert.deepEqual(targets.sort(), [spaces.modelSpaceId, ...spaces.paperSpaceIds].sort())
  assert.ok(!targets.includes(blockId))
})
