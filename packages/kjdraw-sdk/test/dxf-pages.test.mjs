import test from 'node:test'
import assert from 'node:assert/strict'
import { KJDocument, getDocumentSnapSettings, createDXFFileAdapter, createKJDrawSDK } from '../src/index.js'
import { stableHash, fnv1a64, canonicalStringify } from '../src/utils.js'

async function* pages(records) {
  for (const record of records) yield JSON.stringify({ [record.id]: record })
}

test('object pages preserve ownership across boundaries and start with a clean edit history', async () => {
  const source = KJDocument.create()
  await source.transact('Add', tx => tx.createEntity('LINE', { start: [0, 0], end: [2, 3] }))
  const { objects, ...metadata } = source.toJSON()
  const records = Object.values(objects)
  const doc = await KJDocument.openObjectPages(JSON.stringify(metadata), records.length, pages(records))
  assert.equal(doc.serialize(), source.serialize())
  assert.equal(doc.history.canUndo, false)
  const line = doc.listEntities()[0]
  await doc.transact('Edit', tx => tx.updateObject(line.id, { payload: { end: [4, 5, 0] } }))
  assert.deepEqual(doc.getObject(line.id).payload.end, [4, 5, 0])
  await doc.undo()
  assert.deepEqual(doc.getObject(line.id).payload.end, line.payload.end)
  await doc.redo()
  assert.deepEqual(doc.getObject(line.id).payload.end, [4, 5, 0])
})

test('object pages reject incomplete, duplicated, oversized and invalid graphs', async () => {
  const { objects, ...metadata } = KJDocument.create().toJSON()
  const records = Object.values(objects)
  const open = (values, count = values.length) => KJDocument.openObjectPages(JSON.stringify(metadata), count, pages(values))
  await assert.rejects(open(records, records.length + 1), /Incomplete/)
  await assert.rejects(open(records, records.length - 1), /page length/)
  await assert.rejects(open([...records, records[0]]), /duplicate/)
  await assert.rejects(open(records.filter(record => record.id !== metadata.spaces.modelSpaceId)), /validation/)
  await assert.rejects(KJDocument.openObjectPages('{"objects":{}}', 0, pages([])), /metadata/)
})

test('system variables are frozen, revision-local and independent of full snapshots', async () => {
  const doc = KJDocument.create()
  doc.snapshot = () => { throw Error('unexpected full snapshot') }
  const header = doc.header
  assert.equal(header, doc.header)
  assert.throws(() => { header.systemVariables.APERTURE = 3 }, TypeError)
  await doc.transact('Set', tx => tx.setSystemVariable('APERTURE', 11))
  assert.notEqual(header, doc.header)
  assert.equal(getDocumentSnapSettings(doc).aperture, 11)
  await doc.undo()
  assert.deepEqual(doc.header, header)
})

test('large operation digests are byte-identical across UTF-8 page boundaries', () => {
  for (const n of [1024, 1025, 1536, 1537]) {
    const values = Array.from({ length: n }, (_, i) => i % 7 ? { z: i, a: ['Ω图', i, undefined] } : undefined)
    assert.equal(stableHash(values), fnv1a64(canonicalStringify(values)))
  }
})

test('format discovery never asks for the entire DXF Blob as text or bytes', async () => {
  const file = new Blob(['0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n999\n', 'x'.repeat(1024 ** 2)])
  let fullReads = 0
  file.text = file.arrayBuffer = async () => { fullReads++; throw Error('Whole-file read') }
  const doc = await createKJDrawSDK().readDocument(file)
  assert.equal(doc.listEntities().length, 0)
  assert.equal(fullReads, 0)
})

test('worker mode is optional in Node and byte limits apply before launch', async () => {
  const file = new Blob(['0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF'])
  const adapter = createDXFFileAdapter()
  assert.equal((await adapter.read(file)).listEntities().length, 0)
  await assert.rejects(adapter.read(file, { dxfWorker: true }), /Worker is unavailable/)
  await assert.rejects(adapter.read(file, { dxfWorker: true, maxBytes: 4 }), /byte read limit/)
})

test('paged primitive checks reject the same invalid geometry as synchronous graph validation', async () => {
  const doc = KJDocument.create()
  await doc.transact('curves', tx => {
    tx.createEntity('LINE', { start: [1,2], end: [3,4] }, { id: 'line' })
    tx.createEntity('CIRCLE', { center: [0,0], radius: 3 }, { id: 'circle' })
  })
  for (const [id, invalid] of [['line', { start: [] }], ['line', { end: [1,2,'bad'] }],
    ['line', { linetypeScale: 0 }], ['circle', { normal: [0,0,0] }], ['circle', { radius: -1 }],
    ['circle', { center: null }], ['circle', { contractVersion: 2 }]]) {
    const { objects, ...metadata } = doc.toJSON()
    Object.assign(objects[id].payload, invalid)
    const records = Object.values(objects)
    await assert.rejects(KJDocument.openObjectPages(JSON.stringify(metadata), records.length, pages(records)), /validation/)
  }
})
