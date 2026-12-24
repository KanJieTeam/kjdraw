import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  KJAgentToolSession, KJDocument, createKJCoreDocumentAuthority, createKJDrawSDK, readPlate, registerPlateAgent,
} from '../packages/kjdraw-sdk/src/index.js'

const operations = JSON.parse(await readFile(new URL('../skills/kjdraw-mounting-plate/assets/operations.json', import.meta.url), 'utf8'))
const user = 'synthetic-test-reviewer'
const ok = result => { assert.equal(result.ok, true, result.error?.message); return result.value }
const read = (session, id = 'A1') => session.call('cad_read_plate', { id, expectedRevision: session.revision })
const propose = (session, operation = operations[0], extras = {}) => session.call('cad_propose_plate', {
  expectedRevision: session.revision, units: 'millimeter', operation, ...extras,
})
function setup() {
  const sdk = createKJDrawSDK()
  const unregister = registerPlateAgent(sdk)
  const doc = sdk.createDocument({ units: 'millimeter' })
  const session = new KJAgentToolSession(sdk, doc)
  return { doc, sdk, session, unregister }
}

// Direct SDK checks. No model, transport or runner is present here.
async function prepare(session, operation) {
  const { revision, units } = ok(await session.call('cad_read_drawing', {}))
  const { plate } = ok(await session.call('cad_read_plate', { id: operation.id, expectedRevision: revision }))
  assert.equal(plate?.id ?? null, operation.kind === 'create' ? null : operation.id)
  return ok(await session.call('cad_propose_plate', { operation, units, expectedRevision: revision }))
}

test('direct tool reads, proposals, host approval and verification across five plate edits', async () => {
  const { sdk, doc, session } = setup()
  await doc.transact('Unrelated', tx => tx.createEntity('LINE', { start: [-10, 0], end: [-10, 10] }, { id: 'preserve' }))
  const sentinel = doc.getObject('preserve')
  let originalIds
  for (const operation of operations) {
    const before = doc.serialize(), revision = doc.revision
    const plan = await prepare(session, operation)
    assert.equal(plan.status, 'awaiting-host-approval')
    assert.equal(sdk.agentPlans.get(plan.planId).status, 'active')
    assert.ok(plan.preview.after.length)
    assert.ok(Object.isFrozen(plan.preview.after[0].payload))
    assert.equal(doc.serialize(), before)
    if (operation.kind === 'moveHole') {
      const hole = readPlate(doc, operation.id).holes[1]
      assert.deepEqual(plan.preview.after.map(e => e.id).sort(), [hole.entityId, hole.labelId, ...hole.rowIds.slice(1, 3)].sort())
    }
    const receipt = ok(await session.approve(plan.planId, user))
    assert.equal(receipt.status, 'committed')
    assert.equal(receipt.beforeRevision, revision)
    assert.equal(receipt.afterRevision, revision + 1)
    assert.equal(doc.revision, revision + 1)
    assert.deepEqual(receipt.engineeringEvidence, plan.engineeringEvidence)
    assert.equal(receipt.engineeringEvidence.verification.checkedHoles, 6)
    const ledger = sdk.agentPlans.get(plan.planId)
    assert.equal(ledger.status, 'consumed')
    assert.equal(ledger.confirmedBy, user)
    assert.equal(doc.snapshot().revisions.at(-1).metadata.commandEnvelopeId, ledger.executionEnvelopeId)
    assert.equal((await session.approve(plan.planId, user)).ok, false)
    assert.deepEqual(doc.getObject('preserve'), sentinel)
    const plate = readPlate(doc, operation.id)
    const ids = plate.holes.map(h => h.entityId)
    originalIds ??= ids
    assert.deepEqual(ids, originalIds)
    for (const h of plate.holes) {
      const circle = doc.getObject(h.entityId)
      assert.deepEqual(circle.payload.center, [h.x, h.y, 0])
      assert.equal(circle.payload.radius, h.diameter / 2)
      assert.deepEqual(h.rowIds.slice(1).map(id => Number(doc.getObject(id).payload.text)), [h.x, h.y, h.diameter])
    }
  }
  const plate = readPlate(doc, 'A1')
  assert.equal(plate.width, 250)
  assert.deepEqual(plate.holes.slice(1, 3).map(h => [h.x, h.y]), [[110, 28], [205, 21]])
  assert.deepEqual(plate.quantities.map(q => [q.diameter, q.count]), [[10, 4], [14, 2]])
  await doc.undo()
  assert.deepEqual(readPlate(doc, 'A1').holes.map(h => h.diameter), Array(6).fill(10))
  await doc.redo()
  assert.deepEqual(readPlate(doc, 'A1'), plate)
  const saved = KJDocument.open(doc.serialize())
  assert.deepEqual(readPlate(saved, 'A1'), plate)
  const next = createKJDrawSDK()
  registerPlateAgent(next)
  next.attachDocument(saved)
  const reopened = new KJAgentToolSession(next, saved)
  ok(await read(reopened))
  const reduction = ok(await propose(reopened, { kind: 'update', id: 'A1', rows: 1 }))
  assert.ok(reduction.engineeringEvidence.changes.removed.length)
  ok(await reopened.approve(reduction.planId, user))
  assert.equal(readPlate(saved, 'A1').holes.length, 3)
  assert.deepEqual(saved.getObject('preserve'), sentinel)
})

test('host registration, unit and profile checks cannot be widened by model input or command replacement', async () => {
  const sdk = createKJDrawSDK(), doc = sdk.createDocument({ units: 'millimeter' })
  const original = new KJAgentToolSession(sdk, doc)
  const unregister = registerPlateAgent(sdk)
  const meter = new KJAgentToolSession(sdk, sdk.createDocument({ units: 'meter' }))
  const restricted = new KJAgentToolSession(sdk, doc, { toolProfile: 'geology-scalars-v1' })
  for (const off of [original, meter, restricted]) {
    assert.equal(off.definitions.some(t => t.name.endsWith('_plate')), false)
    assert.equal((await read(off)).ok, false)
  }
  const session = new KJAgentToolSession(sdk, doc)
  assert.equal((await session.call('approve', {})).ok, false)
  await assert.rejects(sdk.executeCommand('PLATEEDIT', { plateOperation: operations[0] }, { document: doc }), /reviewed proposal/)
  ok(await read(session))
  const plan = ok(await propose(session))
  assert.equal(unregister(), true)
  registerPlateAgent(sdk)
  assert.equal((await read(session)).ok, false)
  assert.equal((await session.approve(plan.planId, user)).ok, false)
  ok(session.reject(plan.planId, user))
  assert.equal(doc.revision, 0)
})

test('the real WASM authority accepts approved edits and preserves the preview across history', async () => {
  const bytes = await readFile(new URL('../web/public/kjcore/kjcore.wasm', import.meta.url))
  const { instance } = await WebAssembly.instantiate(bytes, {})
  const sdk = createKJDrawSDK({ documentAuthority: createKJCoreDocumentAuthority(instance) })
  registerPlateAgent(sdk)
  const doc = sdk.createDocument({ units: 'millimeter' })
  const session = new KJAgentToolSession(sdk, doc)
  assert.equal(doc.hasAuthoritativeBackend, true)
  try {
    for (const operation of operations.slice(0, 2)) {
      const plan = await prepare(session, operation)
      const receipt = ok(await session.approve(plan.planId, user))
      assert.deepEqual(receipt.engineeringEvidence, plan.engineeringEvidence)
    }
    const position = () => readPlate(doc, 'A1').holes[1].x
    assert.equal(position(), 110)
    await doc.undo()
    assert.equal(position(), 100)
    await doc.redo()
    assert.equal(position(), 110)
  } finally {
    doc.unbindAuthority()
  }
})

test('missing reads, malformed fields, hostile properties and invalid dimensions leave the source untouched', async () => {
  const { doc, session } = setup()
  const before = doc.serialize()
  assert.equal((await propose(session)).ok, false)
  ok(await read(session, 'B2'))
  assert.equal((await propose(session)).ok, false)
  ok(await read(session))
  let accessed = false
  const hidden = Object.defineProperty({ ...operations[0] }, 'margin', { enumerable: false, value: 12 })
  const getter = Object.defineProperty({ ...operations[0] }, 'width', { get() { accessed = true; return 20 } })
  for (const operation of [
    hidden, getter, { ...operations[0], approved: true }, { ...operations[0], x: 1 },
    { ...operations[0], rows: 65 }, { ...operations[0], diameter: 1000 },
    { ...operations[0], width: Infinity }, { ...operations[0], rows: 24, columns: 24 },
    { kind: 'create', id: 'A1' }, { kind: 'update', id: 'A1' }, { ...operations[1], x: undefined },
    { ...operations[4], holes: [1, 1] },
  ]) assert.equal((await propose(session, operation)).ok, false)
  assert.equal(accessed, false)
  assert.equal((await propose(session, operations[0], { units: 'meter' })).ok, false)
  assert.equal((await propose(session, operations[0], { expectedRevision: 1 })).ok, false)
  assert.equal(doc.serialize(), before)
})

test('rejection, stale plans and modified requests never authorize an edit', async () => {
  const { doc, sdk, session } = setup()
  ok(await read(session))
  const requested = structuredClone(operations[0])
  const plan = ok(await propose(session, requested))
  requested.width++
  assert.equal(plan.arguments.plateOperation.width, operations[0].width)
  assert.equal((await session.approve(plan.planId, ' ')).ok, false)
  const forged = sdk.createCommandEnvelope(plan.command, { ...plan.arguments, plateOperation: requested }, {
    document: doc, expectedRevision: doc.revision, origin: 'ai', confirmation: { status: 'confirmed', planId: plan.planId, confirmedBy: user },
  })
  await assert.rejects(sdk.executeCommandEnvelope(forged), /do not match/)
  ok(session.reject(plan.planId, user))
  assert.equal((await session.approve(plan.planId, user)).ok, false)
  assert.equal(doc.revision, 0)
  const stale = ok(await propose(session))
  await doc.transact('Another edit', tx => tx.createEntity('POINT', { position: [4, 5] }))
  const before = doc.serialize()
  assert.equal((await session.approve(stale.planId, user)).ok, false)
  assert.equal((await propose(session)).ok, false)
  assert.equal(doc.serialize(), before)
  assert.equal(readPlate(doc, 'A1'), null)
})
