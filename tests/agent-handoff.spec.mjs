import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createKJDrawSDK } from '../packages/kjdraw-sdk/src/sdk.js'
import { KJAgentToolSession } from '../packages/kjdraw-sdk/src/agent-tools.js'

const units = 'millimeter'
const value = result => {
  assert.equal(result.ok, true, JSON.stringify(result))
  return result.value
}
async function fixture(t) {
  const sdk = createKJDrawSDK(), doc = sdk.createDocument({ units })
  t.after(() => sdk.closeDocument(doc.id))
  await doc.transact('Two holes', tx => {
    for (const [i, id] of ['left', 'right'].entries()) {
      tx.createEntity('CIRCLE', { center: [20 * i, 0, 0], radius: 3 }, { id })
    }
  })
  const session = new KJAgentToolSession(sdk, doc)
  const read = async planId => value(await session.call('cad_review_proposal', { expectedRevision: doc.revision, planId }))
  const move = { expectedRevision: doc.revision, units, ids: ['left'], dx: 4, dy: 0 }
  return { sdk, doc, session, read, move }
}

test('human moves a hole after proposal, then re-previews from the changed center and undoes only the approved move', async t => {
  const { doc, session, read, move } = await fixture(t)
  const { planId } = value(await session.call('cad_propose_move', move))
  move.dx = 100
  move.ids[0] = 'right'
  assert.equal((await read(planId)).status, 'current')
  assert.equal((await session.repreview(planId, doc.revision)).ok, false)
  await doc.transact('Manual center', tx => tx.updateObject('left', { payload: { center: [2, 3, 0] } }))
  const manual = doc.serialize(), manualRevision = doc.revision
  const rejected = await session.approve(planId, 'reviewer')
  assert.equal(rejected.ok, false)
  assert.equal(rejected.error.code, 'KJDOCUMENT_REVISION_CONFLICT')
  const review = await read(planId)
  assert.equal(review.status, 'stale')
  assert.equal(review.canRepreview, true)
  assert.deepEqual(review.changedTargets, [{ id: 'left', type: 'CIRCLE', change: 'edited', fields: ['center'] }])
  assert.equal((await session.repreview(planId, manualRevision - 1)).ok, false)
  const fresh = value(await session.repreview(planId, manualRevision))
  assert.notEqual(fresh.planId, planId)
  assert.equal(fresh.status, 'awaiting-host-approval')
  assert.deepEqual(fresh.preview.before[0].payload.center, [2, 3, 0])
  assert.deepEqual(fresh.preview.after[0].payload.center, [6, 3, 0])
  assert.equal(doc.serialize(), manual)
  assert.equal((await session.approve(planId, 'reviewer')).ok, false)
  value(session.reject(planId, 'reviewer'))
  value(await session.approve(fresh.planId, 'reviewer'))
  assert.equal(doc.revision, manualRevision + 1)
  assert.deepEqual(doc.getObject('left').payload.center, [6, 3, 0])
  assert.deepEqual(doc.getObject('right').payload.center, [20, 0, 0])
  assert.equal(await doc.undo(), true)
  assert.deepEqual(doc.getObject('left').payload.center, [2, 3, 0])
  assert.equal(await doc.redo(), true)
  assert.deepEqual(doc.getObject('left').payload.center, [6, 3, 0])
  assert.equal((await session.approve(fresh.planId, 'reviewer')).ok, false)
})

test('unrelated revision still requires review and a removed target cannot be revived', async t => {
  const { sdk, doc, session, read } = await fixture(t)
  const { planId } = value(await session.call('cad_propose_set_circle_radius', {
    expectedRevision: doc.revision, units, id: 'left', radius: 7,
  }))
  await doc.transact('Edit other hole', tx => tx.updateObject('right', { payload: { radius: 4 } }))
  const stale = await read(planId)
  assert.equal(stale.status, 'stale')
  assert.deepEqual(stale.changedTargets, [])
  assert.equal((await session.approve(planId, 'reviewer')).ok, false)
  const fresh = value(await session.repreview(planId, doc.revision))
  assert.equal(fresh.preview.after[0].payload.radius, 7)
  const other = new KJAgentToolSession(sdk, doc)
  assert.equal((await other.call('cad_review_proposal', { expectedRevision: doc.revision, planId })).ok, false)
  assert.equal((await other.repreview(planId, doc.revision)).ok, false)
  await doc.transact('Remove target', tx => tx.eraseObject('left'))
  const gone = await read(fresh.planId)
  assert.equal(gone.changedTargets[0].change, 'removed')
  assert.equal(gone.canRepreview, false)
  assert.equal((await session.repreview(fresh.planId, doc.revision)).ok, false)
  assert.equal((await session.approve(fresh.planId, 'reviewer')).ok, false)
  assert.equal(doc.listEntities().length, 1)
  value(session.reject(fresh.planId, 'reviewer'))
  assert.equal((await session.call('cad_review_proposal', { expectedRevision: doc.revision, planId: fresh.planId })).ok, false)
})

for (const [tool, parameters] of [
  ['cad_propose_rotate', { angleDegrees: 90 }],
  ['cad_propose_scale', { factor: 2 }],
]) test(tool + ' recomputes geometry against the latest human revision and fails closed on a second edit', async t => {
  const { doc, session } = await fixture(t)
  const original = value(await session.call(tool, {
    expectedRevision: doc.revision, units, ids: ['right'], center: { x: 0, y: 0 }, ...parameters,
  }))
  await doc.transact('Manual resize', tx => tx.updateObject('right', { payload: { radius: 6 } }))
  const refreshed = value(await session.repreview(original.planId, doc.revision))
  assert.equal(refreshed.preview.before[0].payload.radius, 6)
  assert.equal(refreshed.preview.after[0].payload.radius, parameters.factor ? 12 : 6)
  await doc.transact('Later adjustment', tx => tx.updateObject('right', { payload: { radius: 8 } }))
  assert.equal((await session.approve(refreshed.planId, 'reviewer')).ok, false)
  assert.equal(doc.getObject('right').payload.radius, 8)
})

test('real MCP stdio reviews a pending plan without exposing re-preview or approval', { timeout: 30000 }, async t => {
  const { sdk, doc, move } = await fixture(t)
  const dir = await mkdtemp(join(tmpdir(), 'kjdraw-plan-review-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'source.kjd')
  await writeFile(file, await sdk.writeDocument(doc, { format: 'KJD' }))
  const original = await readFile(file)
  const bin = fileURLToPath(new URL('../packages/kjdraw-sdk/bin/kjdraw-mcp.mjs', import.meta.url))
  const child = spawn(process.execPath, [bin, '--workspace', dir, '--input', 'source.kjd', '--proposals', 'pending.json'], { windowsHide: true })
  t.after(() => { if (child.exitCode === null) child.kill() })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  async function request(method, params) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params, id: ++id }) + '\n')
    const response = JSON.parse((await lines.next()).value)
    assert.equal(response.id, id)
    assert.equal(response.error, undefined)
    return response.result
  }
  await request('initialize', { protocolVersion: '2025-11-25' })
  const { tools } = await request('tools/list', {})
  assert.equal(tools.find(x => x.name === 'cad_review_proposal').annotations.readOnlyHint, true)
  assert.equal(tools.some(x => /repreview|approve/.test(x.name)), false)
  const plan = value((await request('tools/call', { name: 'cad_propose_move', arguments: move })).structuredContent)
  const ledger = join(dir, 'pending.json'), before = await readFile(ledger)
  const result = await request('tools/call', {
    name: 'cad_review_proposal', arguments: { planId: plan.planId, expectedRevision: doc.revision },
  })
  const review = value(result.structuredContent)
  assert.equal(review.status, 'current')
  assert.deepEqual(review.changedTargets, [])
  assert.deepEqual(await readFile(file), original)
  assert.deepEqual(await readFile(ledger), before)
  const closed = once(child, 'close')
  child.stdin.end()
  assert.equal((await closed)[0], 0)
})
