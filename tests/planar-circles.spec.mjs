import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicNetwork, computeAlgebraicRegion, createKJDrawSDK,
  previewAlgebraicRegion, previewPlanarContourEdit,
} from '../packages/kjdraw-sdk/src/index.js'
import {checkRegionCells} from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'

const origin = 99_000_000
const circle = (radius, clockwise = false) => ({center:[origin,origin,0], radius, clockwise})
const request = contours => ({
  operation:'union', operands:[{fillRule:'nonzero', contours}, {fillRule:'evenodd', contours:[]}],
})
const roundtrip = data => JSON.parse(JSON.stringify(data))

test('two rings remain distinct even if all four seam endpoints round to the same point', async () => {
  const inner = circle(Number.MIN_VALUE, true)
  const outer = circle(2 * Number.MIN_VALUE)
  assert.equal(origin + outer.radius, origin - outer.radius)
  const q = request([inner, outer])
  const g = roundtrip(await computeAlgebraicRegion(q))
  checkRegionCells(q, g)
  assert.equal(g.points.length, 4)
  assert.deepEqual(g.holes.slice().sort(), [false, true])
  g.sources[0].radius = outer.radius
  assert.throws(() => checkRegionCells(q, g))
})

test('opposite circles share edges but keep separate half references', async () => {
  const pair = [circle(1 + 2**-28), circle(1 + 2**-28, true)]
  const g = roundtrip(await computeAlgebraicNetwork(pair))
  checkNetwork(pair, g)
  assert.equal(g.edges.length, 2)
  assert.ok(g.edges.every(e => e.uses.length === 2))
  g.edges[0].uses[1].half ^= 1
  assert.throws(() => checkNetwork(pair, g))
  assert.deepEqual((await computeAlgebraicRegion(request(pair))).loops, [])
})

test('circle validation and expansion have the same bounds in regions and networks', async () => {
  const reason = code => error => error.details?.status === 'refused' &&
    error.details.code === code && typeof error.details.reason === 'string'
  for (const invalid of [
    {radius:0}, {radius:1e9+1}, {radius:NaN}, {clockwise:0}, {clockwise:undefined},
    {center:[0,1,2]}, {center:[0,0,0], start:[0,0,0]},
  ]) {
    const items = [{...circle(2), ...invalid}]
    await assert.rejects(computeAlgebraicNetwork(items), reason('invalid_input'))
    await assert.rejects(computeAlgebraicRegion(request(items)), reason('invalid_input'))
  }
  const previous = Array(2049).fill(circle(1))
  const g=await computeAlgebraicNetwork(previous)
  assert.equal(g.edges.length,2)
  assert.ok(g.edges.every(e=>e.uses.length===2049))
  assert.equal((await computeAlgebraicRegion(request(previous))).loops.length,1)
  const tooMany = Array(65537).fill(circle(1))
  await assert.rejects(computeAlgebraicNetwork(tooMany), reason('unsupported_geometry'))
  await assert.rejects(computeAlgebraicRegion(request(tooMany)), reason('unsupported_geometry'))
})

const state = doc => [doc.serialize(), JSON.stringify(doc.history), doc.revision]
const selection = revision => ({
  operation:'difference', expectedRevision:revision,
  operands:[{fillRule:'nonzero',ids:['outer']},{fillRule:'evenodd',ids:['inner']}],
})
async function drawing(sdk) {
  const doc = sdk.createDocument({units:'millimeter'})
  await doc.transact('Add circles', tx => {
    for (const [id, radius] of [['outer',1+2**-28],['inner',1]]) {
      tx.createEntity('CIRCLE',{center:[origin,origin,0],radius},{id})
    }
  })
  return doc
}

test('read-only region preview preserves a sub-ulp annulus and survives KJD reload', async () => {
  const sdk = createKJDrawSDK()
  const doc = await drawing(sdk)
  const before = state(doc)
  const q = selection(doc.revision)
  const pending = previewAlgebraicRegion(doc, q)
  q.operands[1].ids[0] = 'outer'
  const result = await pending
  assert.deepEqual(result.sourceIds, ['outer','inner'])
  assert.equal(result.revision, doc.revision)
  assert.equal(result.units, 'millimeter')
  assert.ok(Object.isFrozen(result.sourceIds) && Object.isFrozen(result.graph.sources[0].center))
  assert.deepEqual(result.graph.holes.slice().sort(), [false,true])
  checkRegionCells({operation:'difference', operands:[
    {fillRule:'nonzero',contours:[circle(1+2**-28)]},
    {fillRule:'evenodd',contours:[circle(1)]},
  ]}, roundtrip(result.graph))
  await assert.rejects(previewPlanarContourEdit(doc,{
    operation:'difference', expectedRevision:doc.revision, ids:['outer','inner'],
    units:'millimeter', tolerance:1e-6,
  }), /exactly representable/)
  assert.deepEqual(state(doc), before)
  const reopened = await sdk.readDocument(doc.serialize(), {format:'KJD'})
  assert.deepEqual(await previewAlgebraicRegion(reopened, selection(reopened.revision)), result)
})

test('region preview rejects missing and repeated IDs and stale revisions', async () => {
  const doc = await drawing(createKJDrawSDK())
  const before = state(doc)
  for (const ids of [['outer','outer'],['missing'],['']]) {
    const q = selection(doc.revision)
    q.operands[0].ids = ids
    await assert.rejects(previewAlgebraicRegion(doc,q))
  }
  await assert.rejects(previewAlgebraicRegion(doc,selection(doc.revision - 1)), /revision/i)
  assert.deepEqual(state(doc), before)
})

test('selection preview keeps native polyline arcs and rejects a concurrent revision', async () => {
  const doc = await drawing(createKJDrawSDK())
  const radius = 1
  const vertices = [origin-radius,origin+radius].map(x => ({point:[x,origin,0],bulge:1}))
  await doc.transact('Add equivalent polyline', tx => {
    tx.createEntity('LWPOLYLINE', {closed:true,vertices}, {id:'disk'})
  })
  const q = selection(doc.revision)
  q.operands[0].ids = ['disk']
  const same = await previewAlgebraicRegion(doc,q)
  assert.deepEqual(same.graph.loops, [])
  assert.deepEqual(same.graph.sources[0].vertices, vertices)
  q.operands[0].ids = ['outer']
  q.operands[1].ids = ['disk']
  const annulus = await previewAlgebraicRegion(doc,q)
  assert.deepEqual(annulus.graph.holes.slice().sort(), [false,true])
  // An explicit file URL forces an asynchronous read, even with a warm cache.
  const wasmUrl = new URL('../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url)
  const obsolete = assert.rejects(previewAlgebraicRegion(doc,q,{wasmUrl}), /revision/i)
  await doc.transact('Concurrent edit', tx => {
    tx.createEntity('CIRCLE',{center:[0,0,0],radius:3},{id:'other'})
  })
  await obsolete
  assert.equal(doc.revision, q.expectedRevision+1)
})
