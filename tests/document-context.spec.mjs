import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { KJDocument } from '../packages/kjdraw-sdk/src/document.js'
import { openKJCoreDocumentBatches, openKJCoreDocumentBatchStream } from '../packages/kjdraw-sdk/src/kernel/wasm-document.js'

async function seed() {
  const drawing = KJDocument.create({ units: 'millimeter' })
  await drawing.transact('create', tx => {
    for (let i = 0; i < 12; i++) {
      tx.createEntity('CIRCLE', { center: [i, 2, 0], radius: 4 }, { id: '圆孔-' + i })
    }
  })
  return drawing
}

const edit = doc => doc.transact('resize', tx => tx.updateObject('圆孔-0', { payload: { radius: 5 } }))

test('Document context and revision records are immutable, detached and current after undo/redo', async () => {
  const doc = await seed()
  const before = doc.snapshotContext()
  assert.deepEqual(Object.keys(before).sort(), ['header', 'spaces'])
  assert.equal(before, doc.snapshotContext())
  assert.equal(before.header.units, 'millimeter')
  assert.equal(before.spaces.modelSpaceId, doc.modelSpaceId)
  assert.throws(() => { before.header.units = 'meter' }, TypeError)
  assert.throws(() => { before.spaces.modelSpaceId = 'other' }, TypeError)
  const cursor = doc.revision
  const rows = doc.getRevisionsAfter(0)
  assert.equal(rows.length, 1)
  assert.throws(() => rows.pop(), TypeError)
  assert.throws(() => { rows[0].operations[0].type = 'erase' }, TypeError)
  await edit(doc)
  await doc.undo()
  await doc.redo()
  assert.notEqual(before, doc.snapshotContext())
  assert.deepEqual(doc.getRevisionsAfter(cursor).map(r => [r.revision, r.kind]), [[2, 'commit'], [3, 'undo'], [4, 'redo']])
  assert.deepEqual(doc.getRevisionsAfter(doc.revision), [])
  assert.equal(rows.length, 1)
  assert.throws(() => doc.getRevisionsAfter(NaN), /cursor/)
})

test('A retained batch iterator keeps the captured revision, uses UTF-8 byte budgets and keeps complete objects', async () => {
  const doc = await seed()
  const source = doc.serialize()
  const envelope = doc.serializeObjectBatches(900)
  assert.deepEqual(JSON.parse(envelope.metadata).objects, {})
  await edit(doc)
  const batches = [...envelope.batches]
  assert.ok(batches.length > 1)
  assert.equal(typeof batches[0], 'string')
  for (const raw of batches) {
    const size = Object.keys(JSON.parse(raw)).length
    assert.ok(size && (size === 1 || Buffer.byteLength(raw) <= 900))
  }
  const recovered = await KJDocument.openObjectBatches({ ...envelope, batches })
  assert.equal(recovered.serialize(), source)
  assert.equal(recovered.usesStreamedFingerprint, true)
  assert.equal(doc.usesStreamedFingerprint, false)
  assert.throws(() => doc.serializeObjectBatches(1), RangeError)
})

test('Worker export accepts byte pages and empty revision history without changing document identity', async () => {
  const doc = await seed()
  const envelope = doc.serializeObjectBatches(2, { includeRevisions: false, utf8: true })
  async function* stream() {
    for (const page of envelope.batches) {
      assert.ok(page instanceof Uint8Array)
      yield page
    }
  }
  const recovered = await KJDocument.openObjectBatches({ ...envelope, batches: stream() })
  assert.equal(recovered.fingerprint(), doc.fingerprint())
  assert.equal(recovered.revision, doc.revision)
  assert.deepEqual(recovered.getRevisionsAfter(0), [])
  assert.equal(recovered.serialize(), doc.serialize({ includeRevisions: false }))
  const bytes = new TextEncoder().encode(doc.serialize())
  const reopened = KJDocument.openBytes(bytes)
  assert.equal(reopened.usesStreamedFingerprint, true)
  assert.equal(reopened.serialize(), doc.serialize())
  assert.throws(() => KJDocument.openBytes(Uint8Array.of(255)))
})

test('Batch reader refuses mixed metadata, missing or duplicate objects, malformed UTF-8 and cancellation', async () => {
  const doc = await seed()
  const { metadata, objectCount, batches } = doc.serializeObjectBatches(2)
  const pages = [...batches]
  for (const bad of [null, [], { hidden: {} }, false, 1]) {
    await assert.rejects(KJDocument.openObjectBatches({ metadata: { ...JSON.parse(metadata), objects: bad }, objectCount, batches: pages }), /metadata/)
  }
  await assert.rejects(KJDocument.openObjectBatches({ metadata, objectCount, batches: pages.slice(1) }), /Incomplete/)
  await assert.rejects(KJDocument.openObjectBatches({ metadata, objectCount, batches: [pages[0], ...pages] }), /duplicate/)
  await assert.rejects(KJDocument.openObjectBatches({ metadata, objectCount, batches: [Uint8Array.of(0xff)] }))
  const abort = new AbortController()
  async function* cancelled() {
    yield pages[0]
    abort.abort()
    yield pages[1]
  }
  await assert.rejects(KJDocument.openObjectBatches({ metadata, objectCount, batches: cancelled() }, { signal: abort.signal }), { name: 'AbortError' })
})

test('Serialized text batches also open through the native WASM importer', async () => {
  const doc = await seed()
  const bytes = await readFile(new URL('../web/public/kjcore/kjcore.wasm', import.meta.url))
  const { instance } = await WebAssembly.instantiate(bytes, {})
  const session = openKJCoreDocumentBatches(instance, doc.serializeObjectBatches(1024))
  try {
    const restored = KJDocument.open(session.serialize())
    assert.equal(restored.fingerprint(), doc.fingerprint())
    assert.equal(restored.revision, doc.revision)
  } finally { session.close() }
})

test('Native Worker imports UTF-8 subarrays without treating bytes as object keys', async () => {
  const doc = await seed()
  const bytes = await readFile(new URL('../web/public/kjcore/kjcore.wasm', import.meta.url))
  const { instance } = await WebAssembly.instantiate(bytes, {})
  const source = doc.serializeObjectBatches(900, { utf8: true })
  async function* channel() {
    for (const page of source.batches) {
      const packet = new Uint8Array(page.length + 4).fill(0xff)
      packet.set(page, 2)
      yield packet.subarray(2, packet.length - 2)
    }
  }
  const opened = await openKJCoreDocumentBatchStream(instance, { ...source, batches: channel() })
  try {
    assert.equal(KJDocument.open(opened.serialize()).fingerprint(), doc.fingerprint())
  } finally { opened.close() }
  const metadata = JSON.parse(source.metadata)
  metadata.objects = { disguised: {} }
  await assert.rejects(openKJCoreDocumentBatchStream(instance, { ...source, metadata }), /metadata/)
  await assert.rejects(openKJCoreDocumentBatchStream(instance, { ...source, batches: [Uint8Array.of(0xff)] }))
})

test('Large ordinary drawings opt into batches before the host requests a whole-file string', async () => {
  const doc = KJDocument.create()
  await doc.transact('grid', tx => {
    for (let i = 0; i < 8192; i++) {
      tx.createEntity('LINE', { start: [i, 0, 0], end: [i, 1, 0] }, { id: 'row-' + i })
    }
  })
  assert.equal(doc.usesStreamedFingerprint, true)
  const source = doc.serializeObjectBatches(undefined, { includeRevisions: false })
  const opened = await KJDocument.openObjectBatches(source)
  assert.equal(opened.fingerprint(), doc.fingerprint())
  assert.equal(opened.listEntities().length, 8192)
})
