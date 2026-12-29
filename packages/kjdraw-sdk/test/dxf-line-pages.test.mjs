import { createHash } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { KJDocument, createDXFFileAdapter, stableHash } from '../src/index.js'
import { collectLinePages, DxfLinePages } from '../src/import-scheduler.js'

const count = 8192
const normal = '0\nLINE\n8\n0\n10\n0\n20\n1\n11\n2\n21\n3\n'
function fixture(lines = normal.repeat(count), tables = '') {
  return new Blob([tables, '0\nSECTION\n2\nENTITIES\n', lines,
    '0\nENDSEC\n', '999\npadding-for-stream-threshold\n'.repeat(35000), '0\nEOF\n'])
}
async function collect(blob, options = {}) {
  let packet
  const doc = await createDXFFileAdapter().read(blob, {
    dxfWorker: false, ...options, [collectLinePages]: result => { packet = result },
  })
  return { packet, doc }
}
function open(packet, signal) {
  return KJDocument.openObjectPages(packet.metadata, packet.count, new DxfLinePages(packet), signal)
}

test('compact LINE pages retain resource order, operation digest, frozen ownership and undo', async () => {
  const { packet } = await collect(fixture())
  const document = await open(packet)
  const all = document.listEntities()
  assert.equal(all.length, count)
  assert.equal(all, document.listEntities({ ownerId: document.spaces.modelSpaceId }))
  assert.equal(document.history.canUndo, false)
  const operations = all.map(({id, handle, kind, type, ownerId}) =>
    ({ type: 'object.create', id, handle, kind, objectType: type, ownerId }))
  const revision = document.snapshot().revisions[0]
  assert.equal(revision.operationCount, count)
  assert.deepEqual(revision.operations, [{ type: 'operations.compacted', operationCount: count,
    byType: { 'object.create': count }, digest: stableHash(operations) }])
  assert.equal(document.header.handseed, (parseInt(all.at(-1).handle, 16) + 1).toString(16).toUpperCase())
  assert.throws(() => { all[0].payload.start[0] = 3 }, TypeError)
  packet.coordinates[0][0] = 123
  assert.equal(all[0].payload.start[0], 0)
  await document.transact('move', tx => tx.updateObject(all[0].id, { payload: { start: [3,2,1] } }))
  assert.deepEqual(document.listEntities()[0].payload.start, [3,2,1])
  assert.equal(await document.undo(), true)
  assert.deepEqual(document.listEntities()[0].payload.start, [0,1,0])
  assert.equal(await document.redo(), true)
  assert.deepEqual(document.listEntities()[0].payload.start, [3,2,1])
})

test('compact LINE approval binds every byte after edits, forks and undo', async () => {
  const { packet } = await collect(fixture())
  const document = await open(packet)
  const branch = document.fork()
  async function verify(doc) {
    const state = doc.toJSON()
    const expected = createHash('sha256').update(doc.serialize()).digest('hex')
    assert.equal(await doc.contentDigest(), expected)
    assert.equal(doc.fingerprint(), stableHash({ ...state, revision: 0, revisions: [],
      metadata: { ...state.metadata, modifiedAt: null } }))
    return expected
  }
  const original = await verify(document)
  const last = branch.listEntities().at(-1)
  await branch.transact('replace last', tx => tx.updateObject(last.id, {
    payload: { start: [7, 9, 3], custom: { z: 1, a: '圆' } },
  }))
  assert.notEqual(await verify(branch), original)
  assert.equal(await document.contentDigest(), original)
  assert.equal(await branch.undo(), true)
  assert.notEqual(await verify(branch), original, 'history still binds the new revision')
  assert.equal(branch.fingerprint(), document.fingerprint())
})

test('packed layer, XYZ, negative zero and source handle parity against the ordinary JSON page path', async () => {
  const file = fixture(Array.from({ length: count }, (_, i) =>
    '0\nLINE\n5\n' + (i + 1).toString(16) + '\n100\nAcDbEntity\n8\n' + (i % 2 ? 'Loop' : '0') +
    '\n100\nAcDbLine\n10\n10000000.000000002\n20\n-0\n30\n-3\n11\n10000000.000000002\n21\n0\n31\n' + (i % 3 ? '3' : '-3') + '\n').join(''),
    '0\nSECTION\n2\nTABLES\n0\nLAYER\n2\nLoop\n62\n2\n0\nENDSEC\n')
  const { packet, doc: resources } = await collect(file)
  const packed = await open(packet)
  const regular = await createDXFFileAdapter().read(file, { dxfWorker: false })
  function canonical(document) {
    return document.listEntities().map(({ payload, source, handle, extension }) => ({
      payload: { ...payload, layerId: document.getObject(payload.layerId).name }, source, handle, extension,
    }))
  }
  assert.deepEqual(canonical(packed), JSON.parse(JSON.stringify(canonical(regular))))
  assert.equal(packed.header.handseed, regular.header.handseed)
  assert.equal(packed.snapshot().revisions[0].operationCount, regular.snapshot().revisions[0].operationCount)
  const creates = packed.listEntities().map(({id, handle, kind, type, ownerId}) =>
    ({ type: 'object.create', id, handle, kind, objectType: type, ownerId }))
  assert.equal(packed.snapshot().revisions[0].operations[0].digest,
    stableHash([...resources.snapshot().revisions[0].operations, ...creates]))
  assert.equal(packed.listEntities()[0].payload.degenerate, true)
  assert.equal(packed.listEntities()[1].payload.degenerate, false)
})

test('unsupported records and duplicate handles fall back without losing style or identity', async () => {
  const { doc, packet } = await collect(fixture(normal.repeat(count) + '62\n1\n'))
  assert.equal(packet, undefined)
  assert.equal(doc.listEntities().at(-1).payload.color, 1)
  const duplicates = await collect(fixture((normal + '5\n2F\n').repeat(count)))
  assert.equal(duplicates.packet, undefined)
  assert.equal(new Set(duplicates.doc.listEntities().map(e => e.handle)).size, count)
})

test('compact path obeys source limits, validates detached coordinates and supports cancellation', async () => {
  const blob = fixture()
  await assert.rejects(collect(blob, { limits: { maxEntities: count - 1 } }), /entity count/)
  const { packet } = await collect(blob)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(open(packet, controller.signal), /abort/i)
  await assert.rejects(open({ ...packet, count: packet.count + 1 }), /Incomplete/)
  packet.coordinates[0][0] = Infinity
  await assert.rejects(open(packet), /validation/)
  packet.coordinates[0][0] = 0
  await assert.rejects(open({ ...packet, layers: ['missing-layer'] }), /validation/)
})

test('compact scanner retains preview, progress and cancellation and rejects invalid tags', async () => {
  const blob = fixture()
  const preview = [], progress = []
  const { packet } = await collect(blob, {
    onDxfPreview: segment => preview.push(...segment),
    onProgress: event => progress.push(event),
  })
  assert.ok(packet)
  assert.equal(preview.length, count * 4)
  assert.deepEqual(preview.slice(-4), [0,1,2,3])
  assert.deepEqual(Array.from(new Set(progress.map(event => event.phase))), ['source','parse','import'])
  assert.deepEqual(progress.at(-1), { phase: 'import', unit: 'entities', completed: count, total: count })
  const control = new AbortController()
  await assert.rejects(collect(blob, { signal: control.signal,
    onProgress: event => { if (event.phase === 'import' && event.completed === count) control.abort() },
  }), /aborted/)
  await assert.rejects(collect(blob, { limits: { maxTags: 4000 } }), /tag count/)
  await assert.rejects(collect(blob, { limits: { maxBytes: 40 } }), /byte read limit/)
  await assert.rejects(collect(fixture(normal.repeat(count) + 'bad\nvalue\n')), /group code/)
  await assert.rejects(collect(fixture(normal.repeat(count) + '0\nLINE\n10\nInfinity\n')), /numeric group/)
})

test('extreme differences, nonuniform handles and mixed entities use the regular import', async () => {
  const records = normal.repeat(count)
  const overflow = await collect(fixture(records + '0\nLINE\n10\n1e308\n11\n-1e308\n'))
  assert.equal(overflow.packet, undefined)
  assert.equal(overflow.doc.listEntities().at(-1).type, 'PROXY_ENTITY')
  const mixed = await collect(fixture(records + normal + '5\n55\n'))
  assert.equal(mixed.packet, undefined)
  assert.equal(mixed.doc.listEntities().at(-1).handle, '55')
  const arcs = await collect(fixture(records + '0\nARC\n10\n3\n20\n4\n40\n2\n50\n45\n51\n90\n'))
  assert.equal(arcs.packet, undefined)
  assert.equal(arcs.doc.listEntities().at(-1).type, 'ARC')
})
