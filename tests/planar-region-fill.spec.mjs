import test from 'node:test'
import assert from 'node:assert/strict'
import { createDXFFileAdapter, createKJDrawSDK } from '../packages/kjdraw-sdk/src/index.js'
import { extractRegions } from '../packages/kjdraw-sdk/src/planar-regions.js'
import { fillRegion } from '../packages/kjdraw-sdk/src/planar-region-fill.js'
import { editHatch } from '../packages/kjdraw-sdk/src/hatch-edit.js'

const sdk = createKJDrawSDK()
const dxf = createDXFFileAdapter()
const create = () => sdk.createDocument({ units: 'millimeter' })
const copy = data => JSON.parse(JSON.stringify(data))
const read = doc => extractRegions(doc, { expectedRevision: doc.revision })
const loops = hatch => hatch.payload.boundaryLoops.map(l => ({
  external: l.external, closed: l.closed,
  vertices: l.vertices.map(v => [v.point[0], v.point[1], v.bulge]),
}))
async function circles(offset = 0) {
  const doc = create()
  await doc.transact('Draw circles', tx => [10, 4].map((radius, i) =>
    tx.createEntity('CIRCLE', { center: [i * offset, 0, 0], radius })))
  const report = await read(doc)
  return { doc, report, id: report.regions.find(r => r.holes.length)?.id }
}

test('one native editable HATCH preserves an annulus and its signed semicircles through DXF, undo and redo', async () => {
  const { doc, report, id } = await circles()
  const originals = doc.listEntities()
  const result = await fillRegion(doc, copy(report), id)
  assert.deepEqual(result, { regionId: id, hatchId: result.hatchId, revisionBefore: 1, revisionAfter: 2 })
  const hatch = doc.getObject(result.hatchId)
  assert.equal(hatch.type, 'HATCH')
  assert.equal(hatch.payload.solid, true)
  assert.equal(hatch.ownerId, originals[0].ownerId)
  for (const src of originals) assert.deepEqual(doc.getObject(src.id), src)
  assert.equal(doc.revision, 2)
  const expected = loops(hatch)
  assert.deepEqual(expected.map(l => [l.external, l.closed, ...l.vertices.map(v => v[2])]),
    [[true, true, 1, 1], [false, true, -1, -1]])
  for (const version of ['2000', '2018']) {
    const reopened = await dxf.read(await dxf.write(doc, { version }))
    const fills = reopened.listEntities().filter(e => e.type === 'HATCH')
    assert.equal(fills.length, 1)
    assert.deepEqual(loops(fills[0]), expected)
  }
  assert.equal(await doc.undo(), true)
  assert.deepEqual(doc.listEntities(), originals)
  assert.equal(await doc.redo(), true)
  assert.deepEqual(loops(doc.getObject(hatch.id)), expected)
  await doc.transact('Remove island', tx => editHatch(doc, tx, hatch.id, { operation: 'remove-island', loopIndex: 1 }))
  assert.equal(loops(doc.getObject(hatch.id)).length, 1)
  await doc.undo()
  assert.deepEqual(loops(doc.getObject(hatch.id)), expected)
})

test('mixed line and arc selection with two holes retains native bulges in the reopened drawing', async () => {
  const doc = create()
  await doc.transact('Draw outline', tx => {
    tx.createEntity('LINE', { start: [-10, 0, 0], end: [10, 0, 0] })
    tx.createEntity('ARC', { center: [0, 0, 0], radius: 10, startAngle: 0, endAngle: Math.PI })
    for (const x of [-4, 4]) tx.createEntity('CIRCLE', { center: [x, 3, 0], radius: 1 })
  })
  const report = await read(doc)
  const target = report.regions.find(r => r.holes.length === 2)
  const { hatchId } = await fillRegion(doc, report, target.id)
  const expected = loops(doc.getObject(hatchId))
  assert.deepEqual(expected.map(l => l.external), [true, false, false])
  assert.deepEqual(expected[0].vertices.map(v => v[2]).sort(), [0, 1])
  const reopened = await dxf.read(await dxf.write(doc, { version: '2018' }))
  assert.deepEqual(loops(reopened.listEntities().find(e => e.type === 'HATCH')), expected)
})

test('untrusted report cannot change sources, units, areas, identities, holes or bulges', async () => {
  const { doc, report, id } = await circles()
  const mutations = [
    p => { p.documentId += '-other' }, p => { p.units = 'meter' }, p => { p.status = 'unverified' },
    p => p.sourceIds.pop(), p => { p.sourceEntityIds[0] = 'unknown' },
    p => p.regions.push(p.regions[0]), p => { p.regions[0].netArea++ },
    p => { p.regions[0].outer.vertices[0].bulge = 0 }, p => p.regions[0].holes.pop(),
    p => { p.regions[0].holes[0].vertices[0].x++ },
  ]
  for (const mutate of mutations) {
    const forged = copy(report)
    mutate(forged)
    await assert.rejects(fillRegion(doc, forged, id))
  }
  let reads = 0
  const hostile = copy(report)
  Object.defineProperty(hostile, 'sourceIds', { get() { reads++; return report.sourceIds } })
  await assert.rejects(fillRegion(doc, hostile, id))
  assert.equal(reads, 0)
  assert.equal(doc.revision, 1)
  assert.equal(doc.listEntities().length, 2)
})

test('one competing fill wins and stale previews cannot add another HATCH', async () => {
  const { doc, report, id } = await circles()
  const attempts = await Promise.allSettled([fillRegion(doc, report, id), fillRegion(doc, report, id)])
  assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1)
  await assert.rejects(fillRegion(doc, report, id))
  assert.equal(doc.revision, 2)
  assert.equal(doc.listEntities().length, 3)
})

test('inner circle touching the outer circle is unsafe for a two-ring HATCH', async () => {
  const { doc, report, id } = await circles(6)
  assert.ok(id)
  await assert.rejects(fillRegion(doc, report, id), /touching/)
  assert.equal(doc.revision, 1)
  assert.equal(doc.listEntities().length, 2)
})
