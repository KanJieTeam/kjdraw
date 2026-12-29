import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createKJDrawSDK } from '../packages/kjdraw-sdk/src/sdk.js'
import { KJAgentToolSession } from '../packages/kjdraw-sdk/src/agent-tools.js'

const names = ['cad_extract_regions', 'cad_region_at', 'cad_holes_of', 'cad_net_area']
async function fixture(t) {
  const sdk = createKJDrawSDK()
  const document = sdk.createDocument({ units: 'millimeter' })
  t.after(() => sdk.closeDocument(document.id))
  await document.transact('Nested circles', tx => {
    tx.createEntity('CIRCLE', { center: [0, 0], radius: 20 }, { id: 'rim' })
    tx.createEntity('CIRCLE', { center: [0, 0], radius: 8 }, { id: 'bore' })
  })
  const session = new KJAgentToolSession(sdk, document)
  return { sdk, document, session, expectedRevision: document.revision }
}
function read(result) {
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.value.status, 'verified_checked')
  assert.equal(result.value.units, 'millimeter')
  return result.value
}

test('bound full session reads a washer, follows its region ID and honors explicit entity scope', async t => {
  const { sdk, document, session, expectedRevision } = await fixture(t)
  const snapshot = document.snapshot(), before = document.serialize(), history = structuredClone(document.history)
  const plans = structuredClone(sdk.agentPlans.list())
  const restricted = new KJAgentToolSession(sdk, document, { toolProfile: 'geology-scalars-v1' })
  for (const name of names) {
    assert.equal(session.definitions.find(tool => tool.name === name)?.effect, 'read')
    assert.equal(restricted.definitions.some(tool => tool.name === name), false)
  }
  const call = async (name, args = {}) => read(await session.call(name, { expectedRevision, ...args }))
  const report = await call('cad_extract_regions')
  assert.equal(report.revision, expectedRevision)
  assert.equal(report.documentId, document.id)
  assert.deepEqual(new Set(report.sourceEntityIds), new Set(['rim', 'bore']))
  const point = { x: 15, y: 0 }
  const { region } = await call('cad_region_at', { point })
  assert.ok(report.regions.some(item => item.id === region.id))
  const regionId = region.id
  assert.equal((await call('cad_holes_of', { regionId })).holes.length, 1)
  assert.ok(Math.abs((await call('cad_net_area', { regionId })).netArea - Math.PI * 336) < 1e-9)
  assert.equal((await call('cad_region_at', { point: { x: 30, y: 0 } })).region, null)
  const single = await call('cad_extract_regions', { ids: ['rim'] })
  assert.equal(single.regions.length, 1)
  assert.equal(single.regions[0].holes.length, 0)
  assert.ok(Math.abs(single.regions[0].netArea - Math.PI * 400) < 1e-9)
  assert.equal(before, document.serialize())
  assert.equal(snapshot, document.snapshot())
  assert.deepEqual(document.history, history)
  assert.deepEqual(sdk.agentPlans.list(), plans)
})

test('region tools refuse invalid arguments, stale revisions, hidden selections and boundary ambiguity', async t => {
  const { sdk, document, session, expectedRevision } = await fixture(t)
  const before = document.serialize()
  const hidden = Object.defineProperty({ expectedRevision }, 'ids', { value: ['rim'] })
  for (const [name, args] of [
    ['cad_extract_regions', {}], ['cad_extract_regions', hidden],
    ['cad_extract_regions', { expectedRevision, ids: [] }],
    ['cad_extract_regions', { expectedRevision, ids: ['missing'] }],
    ['cad_extract_regions', { expectedRevision, apply: true }],
    ['cad_region_at', { expectedRevision, point: { x: 20, y: 0 } }],
    ['cad_region_at', { expectedRevision, point: { x: NaN, y: 0 } }],
    ['cad_net_area', { expectedRevision, regionId: 'missing' }],
    ['cad_holes_of', { expectedRevision, regionId: 'missing' }],
    ['cad_extract_regions', { expectedRevision: expectedRevision + 1 }],
  ]) assert.equal((await session.call(name, args)).ok, false, name)
  assert.equal(document.serialize(), before)
  assert.equal(sdk.agentPlans.list().length, 0)
})

test('real MCP stdio exposes and invokes the four read-only tools without publishing a proposal', async t => {
  const { sdk, document, session, expectedRevision } = await fixture(t)
  const dir = await mkdtemp(join(tmpdir(), 'kjdraw-region-tools-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const drawing = join(dir, 'source.kjd')
  await writeFile(drawing, await sdk.writeDocument(document, { format: 'KJD' }))
  const original = await readFile(drawing)
  const point = { x: 15, y: 0 }
  const regionId = read(await session.call('cad_region_at', { expectedRevision, point })).region.id
  const messages = [
    ['initialize', { protocolVersion: '2025-11-25' }], ['tools/list', {}],
    ...names.map((name, i) => ['tools/call', { name, arguments: {
      expectedRevision, ...(i === 1 ? { point } : i > 1 ? { regionId } : {}),
    } }]),
  ].map(([method, params], id) => JSON.stringify({ jsonrpc: '2.0', id: id + 1, method, params }))
  const bin = fileURLToPath(new URL('../packages/kjdraw-sdk/bin/kjdraw-mcp.mjs', import.meta.url))
  const child = spawnSync(process.execPath, [bin, '--workspace', dir, '--input', 'source.kjd', '--proposals', 'pending.json'], {
    input: messages.join('\n') + '\n', encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  })
  assert.equal(child.status, 0, child.stderr)
  const rows = child.stdout.trim().split('\n').map(s => JSON.parse(s))
  assert.equal(rows.length, messages.length)
  for (const name of names) {
    const tool = rows[1].result.tools.find(t => t.name === name)
    assert.equal(tool.annotations.readOnlyHint, true)
    assert.equal(tool.annotations.destructiveHint, false)
  }
  const [report, located, holes, area] = rows.slice(2).map(r => read(r.result.structuredContent))
  assert.ok(report.regions.some(r => r.id === regionId))
  assert.equal(located.region.id, regionId)
  assert.equal(holes.holes.length, 1)
  assert.ok(Math.abs(area.netArea - Math.PI * 336) < 1e-9)
  assert.deepEqual(await readFile(drawing), original)
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'pending.json'), 'utf8')).proposals, [])
})
