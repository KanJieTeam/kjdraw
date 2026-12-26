import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createKJDrawSDK, exportPlanarContourApproximation, exportPlanarContourFrame, KJValidationError,
  readPlanarContourFrame, verifyPlanarContourApproximationFile, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const units = 'meter'
const square = (a, b) => ({
  closed: true,
  vertices: [[a, a], [b, a], [b, b], [a, b]].map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})
const request = { operation: 'intersection', tolerance: 1e-7, contours: [square(0, 3), square(1, 4)] }
const rounded = '1.00000000000000001'

// Select fields by their owning object so the same key elsewhere stays untouched.
function tokens(doc, fields, text) {
  const marked = JSON.stringify(doc, function (key, value) {
    return fields.some(([, target, k]) => this === target && key === String(k)) ? 'RAW_NUMBER' : value
  })
  assert.equal(marked.match(/"RAW_NUMBER"/g)?.length, fields.length)
  const data = marked.replaceAll('"RAW_NUMBER"', text)
  assert.deepEqual(JSON.parse(data), doc)
  return data
}

for (const [kind, save, verify] of [
  ['world', exportPlanarContourApproximation, verifyPlanarContourApproximationFile],
  ['frame', exportPlanarContourFrame, verifyPlanarContourFrameFile],
]) {
  test('KJD ' + kind + ' checks structural numbers before binary64 rounding', async t => {
    const file = await save(request, 'KJD', units)
    assert.equal(file.status, 'verified_checked', file.reason)
    const doc = JSON.parse(file.data)
    const entities = Object.values(doc.objects).filter(e => e.kind === 'entity')
    const line = entities.find(e => e.type === 'LWPOLYLINE').payload
    line.dxfFlags = 1
    const fields = [['schemaVersion', doc, 'schemaVersion'], ['LWPOLYLINE.dxfFlags', line, 'dxfFlags']]
    for (const { type, payload } of entities) {
      payload.normal = [0, 0, 1]
      fields.push([type + '.contractVersion', payload, 'contractVersion'], [type + '.normal.z', payload.normal, 2])
    }
    const replay = data => verify(request, data, 'KJD', units)
    async function reject(field, text) {
      const data = tokens(doc, [field], text)
      await assert.rejects(replay(data), KJValidationError)
      if (kind === 'frame') await assert.rejects(readPlanarContourFrame(data, 'KJD', units), KJValidationError)
    }

    await t.test('preserves exact decimal ones and ordinary binary64 coordinates', async () => {
      for (const text of ['1e0', '0.1e1']) {
        assert.equal((await replay(tokens(doc, fields, text))).status, 'verified_checked')
      }
      const { point } = line.vertices.find(v => v.point[0] === 1)
      assert.equal((await replay(tokens(doc, [['point.x', point, 0]], rounded))).status, 'verified_checked')
    })
    await t.test('allows rounded unity in a non-entity INSERT payload', async () => {
      const sdk = createKJDrawSDK()
      const drawing = await sdk.readDocument(file.data, { format: 'KJD' })
      let id
      await drawing.transact('Add custom INSERT data', tx => {
        id = tx.createObject({
          kind: 'custom', type: 'INSERT',
          payload: { scale: [1, 1, 1], normal: [0, 0, 1], contractVersion: 1 },
        }).id
      })
      const state = JSON.parse(await sdk.writeDocument(drawing, { format: 'KJD' }))
      const { payload } = state.objects[id]
      const custom = [['scale.y', payload.scale, 1], ['normal.z', payload.normal, 2], ['contractVersion', payload, 'contractVersion']]
      for (const text of [rounded, '0.99999999999999999']) {
        assert.equal((await replay(tokens(state, custom, text))).status, 'verified_checked')
      }
    })
    for (const field of fields) {
      await t.test('rejects rounded unity in ' + field[0], () => reject(field, rounded))
    }
    await t.test('rejects underflow in the normal', () => reject(['normal.x', line.normal, 0], '1e-500'))
  })
}
