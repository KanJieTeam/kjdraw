import { createKJDrawSDK } from '../packages/kjdraw-sdk/src/sdk.js'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import { KJDocument } from '../packages/kjdraw-sdk/src/document.js'
import { KJCoreWorkerDocumentSession } from '../packages/kjdraw-sdk/src/kernel/worker-document.js'

async function seed() {
  const doc = KJDocument.create({ units: 'millimeter' })
  await doc.transact('hole', tx => tx.createEntity('CIRCLE', { center: [1, 2, 0], radius: 4 }, { id: 'hole' }))
  return doc
}

function session(doc, overrides = {}) {
  const source = doc.serialize()
  let state = source, closed = 0, writes = 0, reads = 0
  const rpc = new KJCoreWorkerDocumentSession({
    revision: doc.revision,
    preparedDrawing: { source, documentId: doc.id, fingerprint: doc.fingerprint() },
    async commit(next, expected) {
      writes++
      assert.equal(JSON.parse(state).revision, expected)
      state = next
      return expected + 1
    },
    async serialize() { reads++; return state },
    close() { closed++ },
    ...overrides,
  })
  return { rpc, source, stats: () => ({ closed, writes, reads }) }
}
const edit = doc => doc.transact('resize', tx => tx.updateObject('hole', { payload: { radius: 6 } }))

test('Worker accepts one prepared handoff, validates numeric acknowledgments and preserves undo/redo', async () => {
  const original = await seed()
  const { rpc, source, stats } = session(original)
  const finish = KJDocument.prepareWorkerOpen(source)
  const doc = finish(rpc)
  assert.throws(() => finish(rpc), /consumed/)
  assert.throws(() => KJDocument.openWorkerPrepared(source, rpc), /attached/)
  assert.ok(doc.hasAuthoritativeBackend)
  assert.equal(doc.bindWorkerAuthority(rpc, doc.revision), doc)
  assert.throws(() => original.bindWorkerAuthority(rpc, doc.revision), /attached/)
  assert.throws(() => doc.bindWorkerAuthority(rpc, doc.revision + 1), /attached/)
  assert.equal(doc.fingerprint(), original.fingerprint())
  await edit(doc)
  assert.equal(doc.getObject('hole').payload.radius, 6)
  assert.equal(await doc.undo(), true)
  assert.equal(doc.getObject('hole').payload.radius, 4)
  assert.equal(await doc.redo(), true)
  assert.equal(doc.getObject('hole').payload.radius, 6)
  assert.equal(doc.revision, rpc.revision)
  assert.equal(doc.unbindAuthority(), true)
  rpc.close()
  assert.deepEqual(stats(), { closed: 1, writes: 3, reads: 3 })
})

test('Worker validates source, content fingerprint, ID and revision before attaching', async () => {
  const original = await seed(), source = original.serialize()
  const prepared = { source, documentId: original.id, fingerprint: original.fingerprint() }
  for (const overrides of [
    { revision: original.revision + 1 },
    ...[{ source: source + ' ' }, { documentId: 'elsewhere' }, { fingerprint: 'wrong' }].map(p => ({ preparedDrawing: { ...prepared, ...p } })),
  ]) {
    const { rpc, stats } = session(original, overrides)
    assert.throws(() => KJDocument.openWorkerPrepared(source, rpc), /match/)
    assert.equal(stats().closed, 1)
  }
  const { rpc } = session(original)
  assert.throws(() => KJDocument.openWorkerPrepared('{', rpc))
  assert.ok(rpc.closed)
})

test('Worker rejects stale, divergent and failed full commits without editing local history', async () => {
  const original = await seed()
  for (const overrides of [
    { commit: async () => 777 },
    { commit: async () => { throw new Error('lost request') } },
    { serialize: async () => original.serialize() },
    { commit: async source => {
      const value = JSON.parse(source)
      value.objects.hole.payload.radius++
      return JSON.stringify(value)
    } },
  ]) {
    const { rpc, source, stats } = session(original, overrides)
    const doc = KJDocument.openWorkerPrepared(source, rpc)
    const history = doc.history
    await assert.rejects(edit(doc))
    assert.equal(doc.serialize(), source)
    assert.deepEqual(doc.history, history)
    assert.equal(stats().closed, 1)
    assert.equal(doc.hasAuthoritativeBackend, false)
  }
})

test('Worker close during asynchronous write prevents stale adoption and concurrent commits', async () => {
  const original = await seed()
  const start = Promise.withResolvers(), reply = Promise.withResolvers()
  const { rpc, source, stats } = session(original, {
    commit: async next => { start.resolve(next); return reply.promise },
  })
  const doc = KJDocument.openWorkerPrepared(source, rpc)
  const write = edit(doc)
  const candidate = await start.promise
  await assert.rejects(rpc.commit(candidate, original.revision), /busy/)
  doc.unbindAuthority()
  reply.resolve(candidate)
  await assert.rejects(write)
  assert.equal(doc.serialize(), source)
  assert.equal(stats().closed, 1)
  await assert.rejects(rpc.serialize(), /closed/)
})

test('Worker delta revision acknowledgement requires matched readback without a second write', async () => {
  const original = await seed()
  let value = original.toJSON(), deltas = 0
  const { rpc, source, stats } = session(original, {
    objectDeltaVersion: 1,
    async commitObjectDelta(raw, revision) {
      deltas++
      assert.equal(revision, original.revision)
      const { objects, metadata, record } = JSON.parse(raw)
      Object.assign(value.objects, objects)
      if (metadata) value.metadata = metadata
      value.revisions.push(record)
      return ++value.revision
    },
    serialize: async () => JSON.stringify(value),
  })
  const doc = KJDocument.openWorkerPrepared(source, rpc)
  await edit(doc)
  assert.equal(deltas, 1)
  assert.equal(stats().writes, 0)
  assert.equal(doc.getObject('hole').payload.radius, 6)
  doc.unbindAuthority()
})

test('Worker rejects altered delta receipt and altered snapshot behind a numeric acknowledgment', async () => {
  const original = await seed()
  for (const mode of ['receipt', 'number']) {
    const { rpc, source, stats } = session(original, {
      objectDeltaVersion: 1,
      async commitObjectDelta(raw, revision) {
        const delta = JSON.parse(raw)
        delta.objects.hole.payload.radius++
        return mode === 'receipt' ? JSON.stringify(delta) : revision + 1
      },
    })
    const doc = KJDocument.openWorkerPrepared(source, rpc)
    await assert.rejects(edit(doc))
    assert.equal(doc.serialize(), source)
    assert.deepEqual(stats(), { reads: mode === 'number' ? 1 : 0, writes: 0, closed: 1 })
  }
})

test('Staged worker readback rejects truncated, aborted and mismatched page sources', async () => {
  const original = await seed()
  const { metadata, objectCount, batches } = original.objectBatches(3, true)
  const pages = Array.from(batches, s => new TextEncoder().encode(s))
  const source = new Blob(pages)
  const opts = { metadata, objectCount, byteLengths: pages.map(a => a.byteLength), batches: pages }
  const preparedDrawing = { source, documentId: original.id, fingerprint: original.fingerprint() }
  await assert.rejects(KJDocument.prepareWorkerBatchOpen(source, { ...opts, batches: pages.slice(1) }))
  await assert.rejects(KJDocument.prepareWorkerBatchOpen(source, { ...opts, signal: AbortSignal.abort() }))
  const stale = session(original, { preparedDrawing: { ...preparedDrawing, source: new Blob(pages) } })
  const finish = await KJDocument.prepareWorkerBatchOpen(source, opts)
  assert.throws(() => finish(stale.rpc), /match/)
  assert.ok(stale.rpc.closed)
  const { rpc } = session(original, { preparedDrawing })
  const doc = (await KJDocument.prepareWorkerBatchOpen(source, opts))(rpc)
  assert.equal(doc.serialize(), original.serialize())
  doc.unbindAuthority()
})

// Run the same public WASM module on a separate JS heap over structured clone.
async function nativeWorker(doc, source, mode) {
  const program = `
    import { parentPort, workerData } from 'node:worker_threads'
    import { readFile } from 'node:fs/promises'
    const { openKJCoreDocumentSession } = await import(workerData.module)
    const bytes = await readFile(new URL(workerData.wasm))
    const { instance } = await WebAssembly.instantiate(bytes, {})
    const core = openKJCoreDocumentSession(instance, workerData.source)
    parentPort.on('message', ({ operation, args }) => {
      try {
        const value = core[operation](...args)
        parentPort.postMessage({ value: (operation === 'commitObjectDelta' && workerData.mode === 'revision') || operation === 'commitValidated' ? core.revision : value })
      } catch (error) { parentPort.postMessage({ error: error.message }) }
    })
    parentPort.postMessage({ value: { revision: core.revision, supports: core.supportsObjectDelta, objectDeltaVersion: core.objectDeltaVersion } })
  `
  const worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(program)), {
    workerData: { source, mode, module: new URL('../packages/kjdraw-sdk/src/kernel/wasm-document.js', import.meta.url).href,
      wasm: new URL('../web/public/kjcore/kjcore.wasm', import.meta.url).href },
  })
  async function receive() {
    const [reply] = await once(worker, 'message')
    if (reply.error) throw new Error(reply.error)
    return reply.value
  }
  const calls = []
  function send(operation, ...args) {
    calls.push(operation)
    const reply = receive()
    worker.postMessage({ operation, args })
    return reply
  }
  try {
    const { revision, supports, objectDeltaVersion } = await receive()
    const rpc = new KJCoreWorkerDocumentSession({
      revision, preparedDrawing: { source, documentId: doc.id, fingerprint: doc.fingerprint() },
      objectDeltaVersion: supports && mode !== 'validated' ? objectDeltaVersion : 0,
      commit: (...args) => send(mode === 'validated' ? 'commitValidated' : 'commit', ...args),
      commitObjectDelta: (...args) => send('commitObjectDelta', ...args),
      serialize: () => send('serialize'),
      close: () => worker.terminate(),
    })
    return { rpc, calls }
  } catch (error) {
    await worker.terminate()
    throw error
  }
}

for (const mode of ['receipt', 'revision']) {
  test('Worker thread with KJCore WASM verifies the ' + mode + ' path through history and reopen', async t => {
    const original = await seed()
    const source = original.serialize()
    const { rpc, calls } = await nativeWorker(original, source, mode)
    t.after(() => rpc.close())
    const doc = KJDocument.openWorkerPrepared(source, rpc)
    await edit(doc)
    assert.deepEqual(calls, mode === 'receipt' ? ['commitObjectDelta'] : ['commitObjectDelta', 'serialize'])
    assert.equal(doc.getObject('hole').payload.radius, 6)
    await doc.undo()
    assert.equal(doc.getObject('hole').payload.radius, 4)
    await doc.redo()
    assert.equal(doc.getObject('hole').payload.radius, 6)
    const reopened = KJDocument.open(await rpc.serialize())
    assert.equal(reopened.fingerprint(), doc.fingerprint())
    assert.equal(reopened.revision, doc.revision)
    assert.equal(doc.unbindAuthority(), true)
  })
}

for (const objectBatches of [false, true]) {
  test('Deferred worker readback validates the active document, objectBatches=' + objectBatches, async () => {
    const sdk = createKJDrawSDK()
    const doc = sdk.attachDocument(await seed())
    const { rpc } = session(doc)
    const attached = await sdk.bindDeferredDocumentAuthorityAsync(doc.id, async source => {
      if (!objectBatches) assert.equal(source, doc.serialize())
      else {
        const parts = [...source.batches]
        assert.ok(parts.every(text => typeof text === 'string'))
        assert.equal(Object.keys(Object.assign({}, ...parts.map(text => JSON.parse(text)))).length, source.objectCount)
      }
      return rpc
    }, { objectBatches })
    assert.equal(doc, attached)
    await edit(doc)
    assert.equal(doc.revision, rpc.revision)
    sdk.closeDocument(doc.id)
    assert.ok(rpc.closed)
  })
}
test('Deferred worker handoff rejects concurrent edit, close and same-revision mismatches', async () => {
  for (const mode of ['change', 'close', 'reopen', 'diverge']) {
    const sdk = createKJDrawSDK()
    const doc = sdk.attachDocument(await seed())
    const state = doc.toJSON()
    if (mode === 'diverge') state.objects.hole.payload.radius = 12
    const { rpc, stats } = session(doc, { serialize: async () => JSON.stringify(state) })
    await assert.rejects(sdk.bindDeferredDocumentAuthorityAsync(doc.id, async () => {
      if (mode === 'change') await edit(doc)
      if (mode === 'close' || mode === 'reopen') sdk.closeDocument(doc.id)
      if (mode === 'reopen') sdk.attachDocument(doc)
      return rpc
    }), /mismatched|obsolete/)
    assert.equal(stats().closed, 1)
    assert.equal(doc.hasAuthoritativeBackend, false)
    assert.equal(doc.getObject('hole').payload.radius, mode === 'change' ? 6 : 4)
  }
})

test('Worker host protocol validates full KJD, replies with revision and verifies one readback', async t => {
  const original = await seed()
  const source = original.serialize()
  const { rpc, calls } = await nativeWorker(original, source, 'validated')
  t.after(() => rpc.close())
  const doc = KJDocument.openWorkerPrepared(source, rpc)
  await edit(doc)
  assert.deepEqual(calls, ['commitValidated', 'serialize'])
  assert.ok(await doc.undo())
  assert.ok(await doc.redo())
  const reopened = KJDocument.open(await rpc.serialize())
  assert.equal(reopened.fingerprint(), doc.fingerprint())
  assert.equal(reopened.getObject('hole').payload.radius, 6)
})

for (const operation of ['commit', 'undo', 'redo']) {
  test('Worker lost readback preserves history and rejects queued changes during ' + operation, async () => {
    const original = await seed()
    let state, fail = false, calls = 0
    const { rpc, source, stats } = session(original, {
      async commit(next, expected) { state = next; calls++; return expected + 1 },
      async serialize() { if (fail) throw new Error('lost readback'); return state },
    })
    const doc = KJDocument.openWorkerPrepared(source, rpc)
    await edit(doc)
    if (operation === 'redo') await doc.undo()
    const baseline = doc.serialize(), history = doc.history, prior = calls
    fail = true
    const first = operation === 'commit' ? edit(doc) : doc[operation]()
    let ran = false
    const queued = doc.transact('queued', tx => { ran = true; tx.updateObject('hole', { payload: { radius: 8 } }) })
    const attempts = await Promise.allSettled([first, queued, doc.undo(), doc.redo()])
    assert.deepEqual(attempts.map(a => a.status), Array(4).fill('rejected'))
    assert.equal(ran, false)
    assert.equal(calls, prior + 1)
    assert.equal(stats().closed, 1)
    assert.equal(doc.hasAuthoritativeBackend, false)
    assert.deepEqual(doc.history, history)
    assert.equal(doc.serialize(), baseline)
    await assert.rejects(edit(doc), /worker/i)
    const replacement = session(doc)
    await doc.bindWorkerAuthorityAsync(replacement.rpc, doc.revision)
    await edit(doc)
    assert.equal(replacement.stats().writes, 1)
    doc.unbindAuthority()
  })
}

test('Closing the registered document during an asynchronous callback discards its entire queue', async () => {
  const sdk = createKJDrawSDK()
  const { rpc, source, stats } = session(await seed())
  const doc = sdk.attachDocument(KJDocument.openWorkerPrepared(source, rpc))
  const started = Promise.withResolvers(), resume = Promise.withResolvers()
  const first = doc.transact('pending', async tx => {
    tx.updateObject('hole', { payload: { radius: 7 } })
    started.resolve()
    await resume.promise
  })
  await started.promise
  const queued = edit(doc)
  sdk.closeDocument(doc.id)
  resume.resolve()
  const outcomes = await Promise.allSettled([first, queued])
  assert.deepEqual(outcomes.map(o => o.status), ['rejected', 'rejected'])
  assert.equal(doc.serialize(), source)
  assert.deepEqual(stats(), { writes: 0, reads: 0, closed: 1 })
})

test('A throwing Worker transport close still clears SDK selection and active document', async () => {
  const sdk = createKJDrawSDK()
  const { rpc, source } = session(await seed(), { close() { throw new Error('close failed') } })
  const doc = sdk.attachDocument(KJDocument.openWorkerPrepared(source, rpc))
  const second = sdk.createDocument()
  assert.throws(() => sdk.closeDocument(doc.id), /close failed/)
  assert.equal(sdk.getSelectionManager(doc.id), null)
  assert.equal(sdk.activeDocument, second)
  assert.equal(sdk.closeDocument(doc.id), false)
})
