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

async function largeModel(count = 8192) {
  const file = '0\nSECTION\n2\nENTITIES\n' +
    '0\nLINE\n10\n0\n20\n0\n11\n4\n21\n2\n'.repeat(count) +
    '0\nENDSEC\n0\nEOF'
  const source = await createDXFFileAdapter().read(file)
  const { objects, ...metadata } = source.toJSON()
  const model = objects[metadata.spaces.modelSpaceId]
  const ids = model.payload.entityIds
  const records = Object.values(objects)
  const open = async (values = records) => {
    async function* batches() {
      for (let start = 0; start < values.length; start += 512) {
        yield JSON.stringify(Object.fromEntries(values.slice(start, start + 512).map(row => [row.id, row])))
      }
    }
    return KJDocument.openObjectPages(JSON.stringify(metadata), values.length, batches())
  }
  return { model, objects, ids, records, open }
}

test('ordered page imports own nested data and retain entity membership through edits and history', async () => {
  const { open, model, objects, ids } = await largeModel()
  const id = ids[0]
  objects[id].extension.xdata.example = [{ nested: [1] }]
  objects[id].payload.vendor = [{ code: 'LF', list: [{ value: 42 }] }]
  const doc = await open()
  const inModel = () => doc.listEntities({ ownerId: model.id })
  const all = doc.listEntities()
  assert.equal(all.length, 8192)
  assert.deepEqual(inModel().map(record => record.id), ids)
  assert.equal(doc.history.canUndo, false)
  objects[id].payload.end[0] = 99
  assert.equal(doc.getObject(id).payload.end[0], 4)
  assert.throws(() => { all[0].payload.end[0] = 99 }, TypeError)
  assert.throws(() => { inModel()[0].extension.xdata.example[0].nested.push(2) }, TypeError)
  assert.throws(() => { all[0].payload.vendor[0].list[0].value = 0 }, TypeError)
  assert.equal(doc.getObject(id).payload.vendor[0].list[0].value, 42)
  assert.throws(() => { doc.getObject(model.id).payload.entityIds.pop() }, TypeError)
  assert.throws(() => { all.pop() }, TypeError)
  await doc.transact('edit', tx => tx.updateObject(id, { payload: { end: [8, 3, 0] } }))
  assert.equal(inModel()[0].payload.end[0], 8)
  assert.equal(all[0].payload.end[0], 4)
  await doc.undo()
  assert.equal(inModel()[0].payload.end[0], 4)
  await doc.redo()
  assert.equal(inModel()[0].payload.end[0], 8)
  await doc.transact('append', tx => tx.createEntity('CIRCLE', { center: [1,2], radius: 2 }, { id: 'finish' }))
  assert.equal(inModel().at(-1).id, 'finish')
  await doc.undo()
  assert.deepEqual(inModel().map(record => record.id), ids)
})

test('interleaved model and paper pages retain independent ordering, frozen records and complete graph checks', async () => {
  const { open, model, objects, ids, records } = await largeModel(8194)
  const paper = records.find(record => record.kind === 'block-record' && record.id !== model.id)
  const original = ids.slice()
  const last = ids.pop(), [first] = ids.splice(512, 1)
  const paperIds = paper.payload.entityIds
  paperIds.push(first, last)
  objects[first].ownerId = objects[last].ownerId = paper.id
  const doc = await open()
  const query = { ownerId: paper.id }
  const all = doc.listEntities()
  assert.deepEqual(all.map(row => row.id), original)
  assert.deepEqual(doc.listEntities({ ownerId: model.id }).map(row => row.id), ids)
  assert.deepEqual(doc.listEntities(query).map(row => row.id), paperIds)
  assert.equal(doc.listEntities(query)[0], all[512])
  assert.throws(() => { all[512].payload.end[0] = 42 }, TypeError)
  assert.throws(() => { all.pop() }, TypeError)
  await doc.transact('edit paper', tx => tx.updateObject(first, { payload: { end: [8, 3, 0] } }))
  assert.equal(doc.listEntities(query)[0].payload.end[0], 8)
  await doc.undo()
  assert.equal(doc.listEntities(query)[0].payload.end[0], 4)

  // A duplicate suffix must not turn into a duplicate query result. A
  // missing member is restored by the general owner index in handle order.
  paperIds.push(first)
  assert.deepEqual((await open()).listEntities(query).map(row => row.id), [first, last])
  paperIds.splice(0, 3, last)
  assert.deepEqual((await open()).listEntities(query).map(row => row.id), [last, first])
  paperIds.push(ids[0])
  await assert.rejects(open(), /validation/)
  paperIds.splice(0, 2, first, last)
  objects[last].handle = objects[ids[0]].handle
  await assert.rejects(open(), /validation/)
})

test('large page assembly falls back on reordered, erased and missing members and rejects malformed links', async () => {
  const { open, model, objects, ids, records } = await largeModel()
  const first = objects[ids[0]], second = objects[ids[1]]
  const swapped = records.map(record => record === first ? second : record === second ? first : record)
  const doc = await open(swapped)
  assert.equal(doc.listEntities()[0].id, second.id)
  assert.equal(doc.listEntities({ ownerId: model.id })[0].id, first.id)
  second.erased = true
  ids.shift()
  ids.push(ids[0])
  const incomplete = await open()
  assert.equal(incomplete.listEntities({ ownerId: model.id }).length, 8191)
  assert.equal(incomplete.listEntities({ ownerId: model.id }).at(-1).id, first.id)
  assert.equal(incomplete.listEntities({ ownerId: model.id, includeErased: true })[0].id, second.id)
  ids.pop()
  ids.unshift(first.id)
  second.erased = false
  const last = objects[ids.at(-1)]
  const layout = records.find(record => record.kind === 'layout')
  const dictionary = records.find(record => record.kind === 'dictionary')
  for (const [record, field, bad] of [
    [last.payload, 'layerId', 'absent'], [last, 'handle', first.handle],
    [last.payload, 'linetypeScale', 0], [model, 'ownerId', last.id],
    [last, 'ownerId', 'absent'], [ids, ids.length - 1, 'absent'],
    [layout.payload, 'blockRecordId', 'absent'], [dictionary.payload, 'entries', { missing: ['absent'] }],
  ]) {
    const previous = record[field]
    record[field] = bad
    await assert.rejects(open(), /validation/)
    record[field] = previous
  }
})

test('a public transaction with the DXF source label retains ordinary payload validation and ownership', async context => {
  const document = KJDocument.create()
  const clone = globalThis.structuredClone
  let created = false, checked = false
  context.mock.method(globalThis, 'structuredClone', (value, options) => {
    if (created && value?.owned?.name === 'caller') checked = true
    return clone(value, options)
  })
  const owned = { name: 'caller' }
  await document.transact('Public edit', tx => {
    tx.createEntity('LINE', { start: [0, 0], end: [1, 1], owned })
    created = true
    owned.name = 'changed'
  }, { source: 'adapter:dxf-ascii' })
  assert.ok(checked)
  assert.equal(document.listEntities()[0].payload.owned.name, 'caller')
  assert.equal(document.history.canUndo, true)
})

test('abort after the final progress callback cancels validation before the DXF transaction commits', async context => {
  const cancel = new AbortController()
  const original = KJDocument.prototype.transact
  let committed = false
  context.mock.method(KJDocument.prototype, 'transact', function (...args) {
    this.on('document:after-commit', () => { committed = true })
    return original.apply(this, args)
  })
  const file = '0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n2\n21\n3\n0\nENDSEC\n0\nEOF'
  await assert.rejects(createDXFFileAdapter().read(file, {
    signal: cancel.signal,
    onProgress({ phase, completed, total }) {
      if (phase === 'import' && completed === total) queueMicrotask(() => cancel.abort())
    },
  }), /DXF read aborted/)
  assert.equal(committed, false)
})

test('the last object page and detached graph validation still honor cancellation', async () => {
  const { objects, ...metadata } = KJDocument.create().toJSON()
  const cancel = new AbortController()
  async function* finalPage() {
    yield JSON.stringify(objects)
    cancel.abort()
  }
  await assert.rejects(KJDocument.openObjectPages(JSON.stringify(metadata), Object.keys(objects).length, finalPage(), cancel.signal),
    { name: 'AbortError' })
})
