// Compare identical KJD revisions at the WASM boundary. The timer includes
// SDK validation, submission, acknowledgement and history, but no UI or file I/O.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { KJDocument, createKJDrawSDK, createKJCoreDocumentAuthority } from '../../packages/kjdraw-sdk/src/index.js'

const binary = await readFile(new URL('../../web/public/kjcore/kjcore.wasm', import.meta.url))
const compiled = await WebAssembly.compile(binary)
const time = i => new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()
async function setup(state, incremental) {
  const { exports } = await WebAssembly.instantiate(compiled)
  const api = { ...exports }
  const metrics = { batches:0, largestImport:0, requests:[], elapsed:[] }
  if (!incremental) {
    delete api.kjcore_document_import_begin
    delete api.kjcore_document_export_page
    delete api.kjcore_document_object_delta_version
  }
  for (const [op, index] of [['open_kjd',1],['import_begin',1],['import_append',2],['commit_object_delta',2],['commit_kjd',2]]) {
    const name = 'kjcore_document_' + op
    if (!api[name]) continue
    api[name] = (...args) => {
      if (op.startsWith('commit')) {
        assert.equal(op, incremental ? 'commit_object_delta' : 'commit_kjd')
        metrics.requests.push(args[index])
      } else {
        if (op === 'import_append') metrics.batches++
        metrics.largestImport = Math.max(metrics.largestImport, args[index])
      }
      return exports[name](...args)
    }
  }
  const authority = createKJCoreDocumentAuthority(api)
  const sdk = createKJDrawSDK({documentAuthority:authority})
  const doc = KJDocument.open(state)
  sdk.attachDocument(doc)
  return { doc, sdk, metrics }
}

const median = values => [...values].sort((a,b) => a-b)[Math.floor(values.length / 2)]
async function measure(count) {
  const seed = KJDocument.create({documentId:'benchmark', createdAt:time(0)})
  await seed.transact('Lines', tx => {
    for (let i=0; i<count; i++) tx.createEntity('LINE', {start:[i,0], end:[i,1]}, {id:'segment-'+i})
  }, {at:time(0)})
  const state = seed.serialize()
  const full = await setup(state, false)
  const delta = await setup(state, true)
  const i = Math.floor(count/2)
  for (let step=1; step<=6; step++) {
    for (const {doc, metrics} of step % 2 ? [full,delta] : [delta,full]) {
      const start = performance.now()
      await doc.transact('Move', tx => tx.updateObject('segment-'+i, {
        payload:{start:[i+step,2,0], end:[i+step,3,0]},
      }), {at:time(step)})
      metrics.elapsed.push(performance.now()-start)
    }
    assert.equal(full.doc.serialize(), delta.doc.serialize())
  }
  for (const method of ['undo','redo']) {
    for (const {doc} of [full,delta]) await doc[method]({at:time(method === 'undo' ? 7 : 8)})
    assert.equal(full.doc.serialize(), delta.doc.serialize())
  }
  function report({metrics,doc,sdk}) {
    assert.equal(metrics.requests.length, 8)
    sdk.closeDocument(doc.id)
    return {
      batches:metrics.batches, largestImportBytes:metrics.largestImport,
      medianEditRequestBytes:median(metrics.requests.slice(1,6)),
      medianEditMs:Number(median(metrics.elapsed.slice(1)).toFixed(2)),
    }
  }
  return {lines:count, full:report(full), incremental:report(delta), matchingRevisions:8}
}
const sizes = process.argv.slice(2).map(Number)
for (const count of sizes.length ? sizes : [100,1000,10000]) {
  assert.ok(Number.isSafeInteger(count) && count > 0)
  console.log(JSON.stringify(await measure(count)))
}
