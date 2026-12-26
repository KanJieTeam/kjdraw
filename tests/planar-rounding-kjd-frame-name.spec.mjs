import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createKJDrawSDK, exportPlanarContourFrame, KJValidationError,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const sdk = createKJDrawSDK(), units = 'meter'
const { request } = roundingCases().find(c => c.label === 'cross/500000000/1/false')
const file = await exportPlanarContourFrame(request, 'KJD', units)
assert.equal(file.status, 'verified_checked', file.reason)
assert.notEqual(file.frame.origin[0], 0)
assert.equal(file.frame.localContours.length, 2)

// Change only the name. All IDs, owners, layout links and coordinates remain valid.
function renamed(name) {
  const state = JSON.parse(file.data)
  const insert = Object.values(state.objects).find(o => o.kind === 'entity' && o.type === 'INSERT')
  state.objects[insert.payload.blockRecordId].name = name
  return JSON.stringify(state)
}

// A space alias can make the INSERT reference its own model space or move
// the two local polylines into paper space on the next DXF import.
for (const name of [
  '$MODEL_SPACE', '$mOdEl_SpAcE', '*MODEL_SPACE',
  '$PAPER_SPACE', '*PAPER_SPACE', '*PAPER_SPACE2', '*PaPeR_sPaCe_2',
  '$PaPeR_SpAcE007', '$PAPER_SPACE_2',
  // DXF also marks these star-prefixed definitions as spaces on import.
  '*MODEL_SPACE2', '*PAPER_SPACE_X',
  '', '   ', '\t', ' Frame', 'Frame ', 'Frame\t', 'A\nB', 'A\rB', 'A\r\nB',
]) {
  test('KJD frame rejects block name ' + JSON.stringify(name), async () => {
    const data = renamed(name)
    await assert.rejects(readPlanarContourFrame(data, 'KJD', units), KJValidationError)
    await assert.rejects(verifyPlanarContourFrameFile(request, data, 'KJD', units), KJValidationError)
  })
}

// Only paper space takes a numeric suffix. An ordinary dollar sign and
// internal spaces must survive an actual exchange with the same proof.
for (const name of [
  'frame-01', 'Sheet  A', 'A.$_9', '$Frame', 'MODEL_SPACE', 'PAPER_SPACE_2',
  '$MODEL_SPACE2', '$PAPER_SPACE_A',
]) {
  test('KJD to DXF to KJD preserves frame block ' + JSON.stringify(name), async () => {
    const original = renamed(name)
    assert.deepEqual(await verifyPlanarContourFrameFile(request, original, 'KJD', units), file.frame)
    let doc = await sdk.readDocument(original, { format: 'KJD' })
    for (const options of [{ format: 'DXF', version: '2018' }, { format: 'KJD' }]) {
      const { format } = options
      const data = await sdk.writeDocument(doc, options)
      assert.deepEqual(await verifyPlanarContourFrameFile(request, data, format, units), file.frame)
      doc = await sdk.readDocument(data, { format })
      const root = doc.listEntities({ ownerId: doc.spaces.modelSpaceId })
      assert.equal(root.length, 1)
      assert.equal(root[0].type, 'INSERT')
      assert.equal(doc.getObject(root[0].payload.blockRecordId).name, name)
    }
  })
}
