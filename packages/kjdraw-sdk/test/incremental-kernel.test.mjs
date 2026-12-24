import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  KJDocument, createKJDrawSDK, createKJCoreDocumentAuthority,
  openKJCoreDocumentSession, openKJCoreDocumentBatches, openKJCoreDocumentBatchStream,
} from '../src/index.js'

const compiled = await WebAssembly.compile(await readFile(new URL('../../../web/public/kjcore/kjcore.wasm', import.meta.url)))
async function kernel() {
  const instance = await WebAssembly.instantiate(compiled)
  const counters = { begin: 0, append: 0, abort: 0, finish: 0, full: 0, patches: [], opens: 0 }
  const api = { ...instance.exports }
  counters.pages = 0
  api.kjcore_document_export_page = (...args) => {
    counters.pages++
    return instance.exports.kjcore_document_export_page(...args)
  }
  for (const name of ['begin', 'append', 'finish', 'abort']) {
    const key = 'kjcore_document_import_' + name
    api[key] = (...args) => { counters[name]++; return instance.exports[key](...args) }
  }
  api.kjcore_document_open_kjd = (...args) => { counters.opens++; return instance.exports.kjcore_document_open_kjd(...args) }
  api.kjcore_document_commit_kjd = (...args) => { counters.full++; return instance.exports.kjcore_document_commit_kjd(...args) }
  api.kjcore_document_commit_object_delta = (handle, ptr, length, revision) => {
    const text = new TextDecoder().decode(new Uint8Array(api.memory.buffer, ptr, length))
    counters.patches.push(JSON.parse(text))
    return instance.exports.kjcore_document_commit_object_delta(handle, ptr, length, revision)
  }
  return { api, counters, instance }
}

async function fixture(count = 4) {
  const doc = KJDocument.create({ documentId: 'batch-图纸' })
  await doc.transact('Synthetic lines', tx => {
    for (let i = 0; i < count; i++) tx.createEntity('LINE', { start: [i, 0], end: [i + 1, 1] }, {
      id: 'line-' + i, source: { label: '注释 🧭', extra: [1, null, false] },
    })
  })
  return doc
}

test('batch and async imports match full KJD including foreign keys, history, Unicode and snapshots', async () => {
  const { api, counters } = await kernel()
  const doc = await fixture(1010)
  const original = openKJCoreDocumentSession(api, doc.serialize())
  const snapshot = doc.objectBatches(63)
  const { metadata, objectCount, batches } = doc.objectBatches(17)
  const parts = Array.from(batches).reverse()
  await doc.transact('Later', tx => tx.eraseObject('line-0'))
  const sync = openKJCoreDocumentBatches(api, snapshot)
  const asyncSession = await openKJCoreDocumentBatchStream(api, {
    metadata, objectCount, batches: (async function* () {
      for (const part of parts) yield JSON.stringify(part)
    })(),
  })
  for (const imported of [sync, asyncSession]) {
    assert.equal(imported.serialize(), original.serialize())
    assert.equal(imported.fingerprint(), original.fingerprint())
    assert.equal(imported.validate(), true)
    assert.equal(imported.close(), true)
  }
  assert.equal(counters.opens, 1)
  assert.equal(counters.finish, 2)
  assert.equal(counters.append, Math.ceil(objectCount / 63) + parts.length)
  assert.equal(counters.abort, 0)
  assert.throws(() => doc.objectBatches(0))
  original.close()
})

test('no partial session survives missing records, duplicate IDs, bad shapes, cancellation or producer failure', async () => {
  const { api, counters } = await kernel()
  const doc = await fixture()
  const { metadata, objectCount, batches } = doc.objectBatches(1)
  const parts = [...batches]
  const run = (items, count = objectCount) => openKJCoreDocumentBatches(api, { metadata, objectCount:count, batches:items })
  assert.throws(() => run([parts[0], parts[0]]), e => e.details.code === 104)
  assert.throws(() => run(parts.slice(1)))
  assert.throws(() => run(parts, objectCount - 1))
  assert.throws(() => run(parts, 2 ** 32))
  assert.throws(() => run(['{']))
  assert.throws(() => run(['{"a":null,"a":null}']))
  assert.throws(() => run([{ wrong: Object.values(parts[0])[0] }]))
  assert.throws(() => run([{}]))
  assert.throws(() => openKJCoreDocumentBatches(api, { metadata:doc.toJSON(), objectCount, batches:parts }))
  const bad = structuredClone(parts)
  bad.find(part => part['line-0'])['line-0'].ownerId = 'missing-block'
  assert.throws(() => run(bad), e => e.details.code === 102)
  const controller = new AbortController()
  const before = counters.abort
  await assert.rejects(openKJCoreDocumentBatchStream(api, {
    metadata, objectCount, signal:controller.signal,
    batches:(async function* () { yield parts[0]; controller.abort(); yield parts[1] })(),
  }), { name:'AbortError' })
  await assert.rejects(openKJCoreDocumentBatchStream(api, {
    metadata, objectCount, batches:(async function* () { yield parts[0]; throw Error('read failed') })(),
  }), /read failed/)
  assert.equal(counters.abort, before + 2)
  assert.equal(run(parts).close(), true)
})

test('abort releases a suspended iterator and frees its native staging area immediately', { timeout:3000 }, async () => {
  const { api, counters } = await kernel()
  const input = (await fixture()).objectBatches()
  const controller = new AbortController()
  let disposed = false
  const pending = openKJCoreDocumentBatchStream(api, {
    ...input, signal:controller.signal, batches:{
      [Symbol.asyncIterator]() { return this },
      next() { return new Promise(() => {}) },
      return() { disposed = true; return new Promise(() => {}) },
    },
  })
  controller.abort()
  await assert.rejects(pending, { name:'AbortError' })
  assert.equal(disposed, true)
  assert.equal(counters.abort, 1)
  assert.equal(counters.finish, 0)
})

test('SDK sends only changed objects through real WASM, with full commits as an independent control', async () => {
  const { api, counters, instance } = await kernel()
  const doc = await fixture(1024)
  const sdk = createKJDrawSDK({ documentAuthority:createKJCoreDocumentAuthority(api) })
  const full = openKJCoreDocumentSession(instance, doc.serialize())
  sdk.attachDocument(doc)
  assert.equal(counters.opens, 0)
  assert.equal(counters.append, 3)
  assert.equal(counters.pages, 3)
  const original = doc.fingerprint()
  const verify = () => {
    const control = full.commit(doc.serialize())
    assert.deepEqual(JSON.parse(control), doc.toJSON())
    assert.equal(full.revision, doc.revision)
  }
  await sdk.executeCommand('MOVE', { id:'line-7', dx:2, dy:3 })
  assert.deepEqual(Object.keys(counters.patches.at(-1).objects), ['line-7'])
  const moved = doc.fingerprint()
  verify()
  await sdk.executeCommand('UNDO')
  assert.equal(doc.fingerprint(), original)
  verify()
  await sdk.executeCommand('REDO')
  assert.equal(doc.fingerprint(), moved)
  verify()
  const model = doc.spaces.modelSpaceId
  await doc.transact('Add', tx => tx.createEntity('CIRCLE', { center:[0,0], radius:3 }, { id:'ring' }))
  assert.deepEqual(Object.keys(counters.patches.at(-1).objects).sort(), [model, 'ring'].sort())
  verify()
  await doc.transact('Purge', tx => tx.eraseObject('ring', { hard:true }))
  assert.equal(counters.patches.at(-1).objects.ring, null)
  verify()
  await doc.undo()
  verify()
  assert.equal(counters.full, 0)
  assert.equal(counters.patches.length, 6)
  await doc.transact('Layer', tx => tx.upsertTableRecord('layers', { name:'Detail' }))
  assert.equal(counters.full, 1)
  verify()
  await doc.undo()
  assert.equal(counters.full, 2)
  verify()
  await doc.transact('Normalize', tx => tx.updateObject('line-7', { source:undefined, name:undefined }))
  assert.equal(doc.getObject('line-7').source, null)
  verify()
  full.close()
  sdk.closeDocument(doc.id)
})

test('batch and delta paths reject the same dangling INSERT attribute as full import', async () => {
  const { api } = await kernel()
  const doc = KJDocument.create()
  await doc.transact('Block', tx => {
    tx.upsertTableRecord('blockRecords', { id:'part', name:'PART', payload:{entityIds:[]} })
    tx.createEntity('INSERT', {blockRecordId:'part',position:[0,0,0]}, {id:'instance'})
  })
  const { objects, ...metadata } = doc.toJSON()
  objects.instance.payload.attributeIds = ['missing']
  const invalid = e => e.details.code === 102
  assert.throws(() => openKJCoreDocumentSession(api, {...metadata, objects}), invalid)
  assert.throws(() => openKJCoreDocumentBatches(api, {
    metadata, objectCount:Object.keys(objects).length, batches:[objects],
  }), invalid)
  const session = openKJCoreDocumentBatches(api, doc.objectBatches(3))
  const before = session.serialize()
  const revision = doc.revision + 1
  assert.throws(() => session.commitObjectDelta({
    documentId:doc.id, revision, record:{revision}, objects:{instance:objects.instance},
  }), invalid)
  assert.equal(session.serialize(), before)
  session.close()
})

test('invalid patches leave exact native state intact, including immutable history and graph links', async () => {
  const { instance } = await kernel()
  const doc = await fixture()
  const session = openKJCoreDocumentBatches(instance, doc.objectBatches(2))
  const baseline = session.serialize()
  const revision = session.revision + 1
  const request = { documentId:doc.id, revision, record:{revision}, objects:{} }
  const line = doc.getObject('line-0')
  for (const invalid of [
    { documentId:'wrong' }, { revision:revision+1 }, { record:{revision:0} }, { revisions:[] },
    { objects:{missing:null} }, { objects:{wrong:line} }, { objects:{'line-0':null} },
    { objects:{'line-0':{...line,handle:doc.getObject('line-1').handle}}, metadata:{} },
    { objects:{'line-0':{...line,ownerId:'missing'}} }, { header:null },
  ]) {
    assert.throws(() => session.commitObjectDelta({...request,...invalid}))
    assert.equal(session.serialize(), baseline)
  }
  assert.throws(() => session.commitObjectDelta(request, 0), e => e.details.code === 103)
  assert.throws(() => session.commitObjectDelta(request, -1))
  assert.equal(session.serialize(), baseline)
  session.commitObjectDelta(request)
  assert.equal(session.revision, revision)
  assert.throws(() => session.commitObjectDelta(request, revision - 1))
  session.close()
  assert.throws(() => session.commitObjectDelta(request))
})

test('interleaved sessions and stale revisions cannot affect other drawings or their history', async () => {
  const { api, counters } = await kernel()
  const doc = await fixture()
  const pending = doc.objectBatches(1)
  let resume
  const pause = new Promise(resolve => { resume = resolve })
  const staged = openKJCoreDocumentBatchStream(api, {
    ...pending, batches:(async function* () {
      for (const batch of pending.batches) { yield batch; await pause }
    })(),
  })
  const second = await fixture(31)
  const live = openKJCoreDocumentBatches(api, second.objectBatches(7))
  second.bindAuthority(live)
  const before = second.serialize()
  const transaction = n => second.transact('Translate', tx => tx.updateObject('line-0', {
    payload:{start:[n,0,0],end:[n+1,1,0]},
  }), {expectedRevision:1})
  const [first, stale] = await Promise.allSettled([transaction(10), transaction(20)])
  assert.equal(first.status, 'fulfilled')
  assert.equal(stale.status, 'rejected')
  assert.equal(counters.patches.length, 1)
  assert.notEqual(second.serialize(), before)
  assert.equal(second.getObject('line-0').payload.start[0], 10)
  resume()
  const separate = await staged
  assert.equal(separate.revision, 1)
  assert.deepEqual(JSON.parse(separate.serialize()), JSON.parse(doc.serialize()))
  assert.deepEqual(JSON.parse(live.serialize()), JSON.parse(second.serialize()))
  separate.close()
  second.unbindAuthority()
})

test('mixed edits, metadata, rollback and history agree with the complete ABI at each revision', async () => {
  const { api, instance } = await kernel()
  const seed = (await fixture(48)).serialize()
  const live = KJDocument.open(seed)
  const session = openKJCoreDocumentBatches(api, live.objectBatches(11))
  live.bindAuthority(session)
  const control = KJDocument.open(seed)
  const reference = openKJCoreDocumentSession(instance, seed)
  control.bindAuthority({
    serialize:() => reference.serialize(),
    commit:(body, revision) => reference.commit(body, revision),
    close:() => reference.close(),
  })
  for (let i=0; i<36; i++) {
    const at = new Date(Date.UTC(2026,0,1,0,0,i)).toISOString()
    const id = 'line-' + (i * 13 % 48)
    for (const drawing of [live,control]) {
      if (i % 6 === 4) await drawing.undo({at})
      else if (i % 6 === 5) await drawing.redo({at})
      else await drawing.transact('Mixed', tx => {
        if (i % 6 === 0) tx.updateObject(id,{payload:{start:[i+.25,3,0]}})
        if (i % 6 === 1) tx.setXData(id,'BATCH',[{code:1000,value:'分批测试'}])
        if (i % 6 === 2) tx.createEntity('CIRCLE',{center:[i,0],radius:3},{id:'circle-'+i})
        if (i % 6 === 3) tx.eraseObject('circle-'+(i-1),{hard:true})
      }, {at,metadata:{step:i}})
    }
    assert.equal(session.serialize(), reference.serialize())
    assert.equal(live.serialize(), control.serialize())
    assert.equal(live.fingerprint(), control.fingerprint())
  }
  const original = live.serialize()
  await assert.rejects(live.transact('Rollback', tx => {
    tx.eraseObject('line-1')
    throw Error('cancelled')
  }))
  assert.equal(live.serialize(), original)
  assert.equal(session.serialize(), reference.serialize())
  live.unbindAuthority()
  control.unbindAuthority()
})

test('old ABI uses complete documents, unsupported delta versions never receive patches', async () => {
  for (const version of [null, 99]) {
    const { api, counters } = await kernel()
    delete api.kjcore_document_import_append
    delete api.kjcore_document_export_page
    if (version == null) delete api.kjcore_document_object_delta_version
    else api.kjcore_document_object_delta_version = () => version
    const sdk = createKJDrawSDK()
    const doc = sdk.attachDocument(await fixture())
    sdk.setDocumentAuthority(createKJCoreDocumentAuthority(api))
    await doc.transact('Move', tx => tx.updateObject('line-2',{payload:{start:[3,4,0]}}))
    assert.equal(counters.opens, 1)
    assert.equal(counters.full, 1)
    assert.equal(counters.patches.length, 0)
    sdk.closeDocument(doc.id)
  }
})

test('a corrupted receipt detaches the uncertain session without replay, changes or history loss', async () => {
  const { api, counters } = await kernel()
  const doc = await fixture()
  const session = openKJCoreDocumentBatches(api, doc.objectBatches())
  doc.bindAuthority(session)
  const before = doc.serialize(), history = doc.history
  const commit = session.commitObjectDelta.bind(session)
  session.commitObjectDelta = (...args) => {
    const receipt = JSON.parse(commit(...args))
    receipt.record.label = 'wrong'
    return JSON.stringify(receipt)
  }
  await assert.rejects(doc.transact('Rejected', tx => tx.eraseObject('line-2')), /mismatched object delta/)
  assert.equal(session.closed, true)
  assert.equal(doc.hasAuthoritativeBackend, false)
  assert.equal(doc.serialize(), before)
  assert.deepEqual(doc.history, history)
  assert.equal(counters.full, 0)
  assert.equal(counters.patches.length, 1)
})

test('bulk byte reads match the indexed ABI after memory growth and reject invalid ranges', async () => {
  const { api, instance } = await kernel()
  const doc = await fixture(32)
  const session = openKJCoreDocumentSession(api, doc.serialize())
  const pointer = api.kjcore_byte_result_ptr
  assert.equal(typeof pointer, 'function')
  delete api.kjcore_byte_result_ptr
  const indexed = session.serialize(), expected = session.readState()
  api.kjcore_byte_result_value = () => { throw Error('unexpected indexed read') }
  api.kjcore_byte_result_ptr = () => {
    const p = pointer()
    instance.exports.memory.grow(1)
    return p
  }
  assert.equal(session.serialize(), indexed)
  assert.deepEqual(await session.readStateAsync(), expected)
  for (const bad of [0, -1, 1.5, NaN, 2 ** 32 + 64, api.memory.buffer.byteLength - 1]) {
    api.kjcore_byte_result_ptr = () => bad
    assert.throws(() => session.serialize(), /invalid byte range/)
  }
  session.close()
})

test('async staged validation is cancellable and older kernels still finish atomically', async () => {
  const { api, counters } = await kernel()
  const doc = await fixture()
  const controller = new AbortController()
  api.kjcore_document_import_validate_step = () => { controller.abort(); return 0 }
  await assert.rejects(openKJCoreDocumentBatchStream(api, { ...doc.objectBatches(), signal: controller.signal }), /abort/i)
  assert.equal(counters.finish, 0)
  assert.equal(counters.abort, 1)
  api.kjcore_document_import_validate_step = () => -102
  await assert.rejects(openKJCoreDocumentBatchStream(api, doc.objectBatches()), error => error.details.code === 102)
  assert.equal(counters.finish, 0)
  assert.equal(counters.abort, 2)
  delete api.kjcore_document_import_validate_step
  const session = await openKJCoreDocumentBatchStream(api, doc.objectBatches())
  assert.equal(session.validate(), true)
  assert.equal(counters.finish, 1)
  session.close()
})
