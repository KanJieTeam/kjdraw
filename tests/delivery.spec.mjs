import assert from 'node:assert/strict'
import test from 'node:test'
import { KJDocument } from '../packages/kjdraw-sdk/src/document.js'
import {
  exportOfflineDrawing,
  exportDrawingAtlas,
  tileDrawing,
  fitControlPoints,
  plotWindows,
} from '../packages/kjdraw-sdk/src/delivery.js'
import { createDXFFileAdapter } from '../packages/kjdraw-sdk/src/dxf-adapter.js'
import { encodeBinaryDXF } from '../packages/kjdraw-sdk/src/format-tools-binary.js'
async function sample() {
  const doc = KJDocument.create({ units: 'meter' })
  await doc.transact('Site', (tx) => {
    tx.createEntity('LINE', { start: [0, 0, 0], end: [35, 15, 0] })
    tx.createEntity('CIRCLE', { center: [22, 10, 0], radius: 3 })
  })
  return doc
}
test('control points expose every residual including disabled checks', () => {
  const r = fitControlPoints([
    { source: [0, 0], target: [1e7, 2e7] },
    { source: [10, 0], target: [1e7, 2e7 + 20] },
    { source: [0, 10], target: [1e7 - 20, 2e7] },
    { source: [0, 0], target: [1e7 + 12, 2e7], disabled: true },
  ])
  assert.ok(r.rms < 1e-7)
  assert.equal(r.residuals[3].error, 12)
  assert.deepEqual(r.map([5, 5]), [1e7 - 10, 2e7 + 10])
  assert.throws(() => fitControlPoints(Array(2).fill({ source: [1, 1], target: [2, 3] })))
})
test('fixed-scale tiling covers a drawing, retains per-page clip IDs and preserves input', async () => {
  const doc = await sample(),
    before = doc.serialize()
  const o = { widthMm: 200, heightMm: 100, mmPerUnit: 10, overlapMm: 10 }
  const frames = tileDrawing([0, 0, 35, 15], o)
  assert.equal(frames.length, 4)
  assert.deepEqual(frames[0].bounds, [0, 5, 20, 15])
  assert.deepEqual(frames[3].bounds, [19, -4, 39, 6])
  assert.throws(() => tileDrawing([0, 0, 35, 15], { ...o, overlapMm: 100 }))
  const out = await exportDrawingAtlas(doc, frames, o)
  assert.equal(out.sheets.length, 4)
  assert.ok(out.sheets.every((s) => s.paper.millimetersPerDrawingUnit === 10))
  assert.match(out.html, /url\(#s3-kj-paper\)/)
  assert.equal(doc.serialize(), before)
})
test('offline export includes local measurement and layer controls', async () => {
  const doc = await sample()
  const result = await exportOfflineDrawing(doc)
  assert.match(result.html, /getScreenCTM/)
  assert.match(result.html, /data-layer-id/)
  assert.doesNotMatch(result.html, /<script.+src=/)
  assert.equal(result.report.rendered, 2)
  assert.equal(plotWindows(doc).length, 1)
})
test('binary DXF detection and non-worker document import for buffers and files', async () => {
  const dx = createDXFFileAdapter(),
    doc = await sample()
  const bytes = encodeBinaryDXF(await dx.write(doc, { version: '2018' }))
  for (const input of [bytes, new Blob([bytes]), bytes.buffer]) {
    assert.ok(await dx.sniff(input))
    const copy = await dx.read(input, { dxfWorker: false, onDxfPreview() {} })
    assert.equal(copy.listEntities({ type: 'CIRCLE' })[0].payload.radius, 3)
  }
})
