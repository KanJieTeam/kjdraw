import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { KJDocument } from '../src/document.js'
import { createKJDrawSDK } from '../src/sdk.js'
import { createKJCoreDocumentAuthority } from '../src/kernel/wasm-document.js'
import { createDXFFileAdapter } from '../src/dxf-adapter.js'
import { applyPlateOperation, applyPlateInTransaction, readPlate } from '../src/engineering.js'

const create = { kind: 'create', id: 'P01', width: 240, height: 120, rows: 2, columns: 3, margin: 18, diameter: 12, origin: [10, 20] }
const run = (doc, op) => applyPlateOperation(doc, { id: create.id, ...op })
const read = doc => readPlate(doc, create.id)
const snapshot = doc => new Map(doc.listEntities().map(item => [item.id, JSON.stringify(item)]))
const row = (doc, h) => h.rowIds.map(id => doc.getObject(id).payload.text)

test('plate operations preserve stable identities and modify only affected native parts', async () => {
  const doc = KJDocument.create()
  await doc.transact('Other geometry', tx => tx.createEntity('LINE', { start: [-3, -2], end: [10, 12] }, { id: 'existing' }))
  assert.equal(read(doc), null)
  const fork = doc.fork()
  const first = await run(doc, create)
  assert.deepEqual(await run(fork, create), first)
  assert.equal(doc.fingerprint(), fork.fingerprint())
  assert.deepEqual(first.holes.map(h => [h.x, h.y]), [[28,38],[130,38],[232,38],[28,122],[130,122],[232,122]])
  assert.equal(new Set(first.entityIds).size, first.entityIds.length)
  const h = first.holes[1], before = snapshot(doc)
  first.holes[0].x = 0
  assert.equal(read(doc).holes[0].x, 28)
  const moved = await run(doc, { kind: 'moveHole', hole: 2, x: 124.5, y: 40 })
  const affected = [h.entityId, h.labelId, h.rowIds[1], h.rowIds[2]]
  assert.deepEqual([...snapshot(doc)].filter(([id, value]) => before.get(id) !== value).map(([id]) => id).sort(), affected.sort())
  assert.deepEqual(moved.entityIds, first.entityIds)
  assert.deepEqual(row(doc, h), ['H02','124.5','40','12'])
  const sized = await run(doc, { kind: 'setDiameter', holes: [2,4], diameter: 16 })
  assert.deepEqual(sized.quantities.map(q => [q.diameter, q.count]), [[12,4],[16,2]])
  assert.equal(doc.getObject(h.entityId).payload.radius, 8)
  const updated = await run(doc, { kind: 'update', width: 280, height: 140 })
  assert.deepEqual(updated.holes[1], sized.holes[1])
  assert.deepEqual(updated.dimensionIds.map(id => doc.getObject(id).payload.measurement), [280,140])
  for (const id of updated.dimensionIds) {
    assert.ok(doc.getObject(id).payload.dimensionAssociations.every(a => a.entityId === updated.outlineId))
  }
  const smaller = await run(doc, { kind: 'update', rows: 1 })
  assert.equal(smaller.holes.length, 3)
  assert.equal(doc.getObject(updated.holes.at(-1).entityId), null)
  const larger = await run(doc, { kind: 'update', rows: 2, diameter: 10 })
  assert.equal(larger.holes.at(-1).entityId, updated.holes.at(-1).entityId)
  assert.ok(larger.holes.every(h => h.diameter === 10))
  assert.equal(snapshot(doc).get('existing'), before.get('existing'))
  assert.equal(doc.validate().valid, true)
})

test('each table panel has a distinct grid identity and remains linked across a panel break', async () => {
  const doc = KJDocument.create()
  const plate = await run(doc, { ...create, rows: 3, columns: 6 })
  const gridIds = doc.listEntities({ type: 'LINE' }).map(line => line.payload.reviewGridId)
  assert.ok(gridIds.every(Boolean))
  assert.equal(new Set(gridIds).size, 2)
  const hole = plate.holes[16]
  await doc.transact('Diameter H17', tx => tx.updateObject(hole.rowIds[3], { payload: { text: '11' } }))
  assert.equal(doc.getObject(hole.entityId).payload.radius, 5.5)
  assert.deepEqual(read(doc).quantities.map(group => group.count), [1,17])
})

test('fractional schedule text fits its column without rounding geometry during edits or reopen', async () => {
  const doc = KJDocument.create()
  const first = await run(doc, { ...create, height: 800, width: 1200, rows: 4, margin: 90, origin: [0,0] })
  const h = first.holes[3], full = 90 + 620 / 3
  assert.equal(h.y, full)
  assert.equal(row(doc, h)[2], '296.666667')
  const reopened = KJDocument.open(doc.serialize())
  await reopened.transact('Edit only X', tx => tx.updateObject(h.rowIds[1], { payload: { text: '123.1234567890123' } }))
  assert.deepEqual(reopened.getObject(h.entityId).payload.center, [123.1234567890123, full, 0])
  assert.deepEqual(row(reopened, h), ['H04', '123.123457', '296.666667', '12'])
  await reopened.undo()
  assert.deepEqual(read(reopened), first)
  await run(reopened, { kind: 'setDiameter', holes: [4], diameter: 12.3456789123 })
  assert.equal(reopened.history.canRedo, false)
  assert.equal(read(reopened).holes[3].y, full)
  assert.equal(row(reopened, h)[3], '12.345679')
  assert.equal(reopened.getObject(h.entityId).payload.radius, 12.3456789123 / 2)
  const adapter = createDXFFileAdapter()
  const exchange = await adapter.read(await adapter.write(reopened))
  const bore = exchange.listEntities({ type: 'CIRCLE' })[3]
  assert.ok(Math.abs(bore.payload.center[1] - full) < 1e-9)
  assert.ok(Math.abs(bore.payload.radius - 12.3456789123 / 2) < 1e-9)
})

for (const native of [false, true]) {
  test((native ? 'WASM' : 'JS') + ' plate MOVE and cell edits survive undo, redo, KJD reopen and DXF exchange', async () => {
    const authority = native ? createKJCoreDocumentAuthority((await WebAssembly.instantiate(
      await readFile(new URL('../../../web/public/kjcore/kjcore.wasm', import.meta.url)))).instance) : null
    const sdk = createKJDrawSDK({ documentAuthority: authority })
    const doc = sdk.createDocument()
    const original = await run(doc, create), h = original.holes[0], revision = doc.revision
    await sdk.executeCommand('MOVE', { id: h.entityId, dx: 6, dy: 3 }, { document: doc })
    assert.equal(doc.revision, revision + 1)
    assert.deepEqual(row(doc, h), ['H01','34','41','12'])
    const moved = read(doc)
    await doc.undo()
    assert.deepEqual(read(doc), original)
    await doc.redo()
    assert.deepEqual(read(doc), moved)
    const reopened = sdk.openDocument(doc.serialize())
    await reopened.transact('Table edit', tx => {
      tx.updateObject(h.rowIds[1], { payload: { text: '36.25' } })
      tx.updateObject(h.rowIds[3], { payload: { text: '14' } })
    })
    assert.deepEqual(reopened.getObject(h.entityId).payload.center, [36.25,41,0])
    assert.equal(reopened.getObject(h.entityId).payload.radius, 7)
    assert.deepEqual(read(reopened).quantities.map(q => q.count), [5,1])
    await reopened.undo()
    assert.deepEqual(read(reopened), moved)
    await reopened.redo()
    const edited = await run(reopened, { kind: 'editRow', hole: 1, x: 29.25, y: 37 })
    const adapter = createDXFFileAdapter()
    const drawing = await adapter.read(await adapter.write(reopened, { version: '2018' }))
    const circles = drawing.listEntities({ type: 'CIRCLE' })
    assert.equal(circles.length, edited.holes.length)
    assert.deepEqual(circles[0].payload.center, [29.25,37,0])
    assert.equal(circles[0].payload.radius, 7)
    assert.ok(drawing.listEntities({ type: 'TEXT' }).some(record => record.payload.text === '29.25'))
    assert.deepEqual(drawing.listEntities({ type: 'DIMENSION' }).map(d => d.payload.measurement), [240,120])
    assert.equal(read(drawing), null)
    sdk.closeDocument(reopened.id)
    doc.unbindAuthority()
  })
}

test('invalid geometry, ambiguous input and concurrent updates roll back the entire transaction', async () => {
  const doc = KJDocument.create(), initial = await run(doc, create), h = initial.holes[0]
  const before = doc.serialize()
  for (const op of [
    create, { ...create, id: '__proto__' }, { ...create, id: 'constructor' }, { ...create, id: 'A/B' },
    { ...create, id: 'P2', rows: 64, columns: 64 }, { ...create, id: 'P2', origin: [Infinity, 1] },
    { kind: 'update', height: 0 }, { kind: 'update', width: 1e12 }, { kind: 'update', rows: 0.5 },
    { kind: 'moveHole', hole: 1, x: 9, y: 12 }, { kind: 'editRow', hole: 1, x: 130, y: 38 },
    { kind: 'setDiameter', holes: [1,2], diameter: 40 }, { kind: 'setDiameter', holes: [1,1], diameter: 1 },
    { kind: 'setDiameter', holes: [99], diameter: 10 }, { kind: 'update', left: 100 },
  ]) await assert.rejects(run(doc, op), /Plate:/)
  await assert.rejects(applyPlateOperation(doc, { kind: 'update', id: create.id, width: 210 }, 0), /revision conflict/)
  await assert.rejects(doc.transact('Incompatible edits', tx => {
    tx.updateObject(h.entityId, { payload: { center: [42,31] } })
    tx.updateObject(h.rowIds[1], { payload: { text: '44' } })
  }), /conflicting/)
  for (const text of ['', 'NaN', 'Infinity', '3 mm', '=A1']) {
    await assert.rejects(doc.transact('bad table value', tx => tx.updateObject(h.rowIds[1], { payload: { text } })), /numeric table cell/)
  }
  await assert.rejects(doc.transact('Remove hole', tx => tx.eraseObject(h.entityId)), /erased component/)
  await assert.rejects(doc.transact('Modify automatic label', tx => tx.updateObject(h.labelId, { payload: { text: 'X' } })), /conflicting edit/)
  assert.equal(doc.serialize(), before)
  const requests = await Promise.allSettled([run(doc, { kind: 'update', width: 200 }), run(doc, { kind: 'update', height: 180 })])
  assert.deepEqual(requests.map(r => r.status), ['fulfilled','rejected'])
})

test('damaged KJD bindings and unapproved parameter edits cannot desynchronize a schedule', async () => {
  const doc = KJDocument.create()
  const initial = await run(doc, create), h = initial.holes[0]
  const recordId = 'kj.plate:P01:parameters', index = 'kjdraw.plates.v1'
  const tamper = [
    state => { delete state.opaquePayloads[index] },
    state => { state.opaquePayloads[index] = [] },
    state => { delete state.objects[recordId] },
    state => { state.objects[recordId].ownerId = state.spaces.modelSpaceId },
    state => { state.objects[recordId].payload.holes[1] = state.objects[recordId].payload.holes[0] },
    state => { state.objects[recordId].payload.version = 2 },
    state => { state.objects[h.entityId].source = null },
    state => { state.objects[h.entityId].payload.center[0] += 1 },
    state => { state.objects[h.rowIds[1]].payload.text = '1000' },
  ]
  for (const damage of tamper) {
    const state = doc.toJSON()
    damage(state)
    const broken = KJDocument.open(state), before = broken.serialize()
    assert.throws(() => read(broken), /Plate:/)
    await assert.rejects(broken.transact('Move', tx => tx.updateObject(h.entityId, { payload: { center: [35,42] } })), /Plate:/)
    assert.equal(broken.serialize(), before)
  }
  await assert.rejects(doc.transact('Drop index', tx => tx.putOpaquePayload(index, [])), /plate index/)
  await assert.rejects(doc.transact('Purge', tx => tx.eraseObject(h.entityId, { hard: true })), /missing or conflicting/)
  await assert.rejects(doc.transact('Override recipe', tx => tx.updateObject(recordId, { payload: { margin: 22 } })), /parameter edit/)
  assert.deepEqual(read(doc), initial)
})

test('a batch has one history step and protected layers and broken bindings fail closed', async () => {
  const doc = KJDocument.create()
  await doc.transact('Two plates', tx => {
    applyPlateInTransaction(tx, create)
    applyPlateInTransaction(tx, { ...create, id: 'P02', origin: [600,0] })
    applyPlateInTransaction(tx, { kind: 'update', id: 'P02', width: 210 })
  })
  assert.equal(doc.revision, 1)
  assert.equal(readPlate(doc, 'P02').width, 210)
  await doc.undo()
  assert.equal(read(doc), null)
  await doc.redo()
  const state = doc.toJSON(), h = read(doc).holes[0]
  state.objects[h.entityId].source = null
  assert.throws(() => read(KJDocument.open(state)), /conflicting/)
  const layer = doc.getObject(h.entityId).payload.layerId
  await doc.transact('Lock layer', tx => tx.updateObject(layer, { payload: { locked: true } }))
  await assert.rejects(run(doc, { kind: 'moveHole', hole: 1, x: 29, y: 42 }), /protected layer/)
  await assert.rejects(doc.transact('Edit locked cell', tx => tx.updateObject(h.rowIds[1], { payload: { text: '42' } })), /protected layer/)
  await assert.rejects(run(KJDocument.create({ units: 'meter' }), create), /millimeter/)
})
