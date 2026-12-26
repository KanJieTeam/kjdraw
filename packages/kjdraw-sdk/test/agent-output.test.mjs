import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { publishAgentOutput, verifyAgentOutput } from '../bin/agent-output.mjs'
import { callAgentHost, openAgentHost } from '../bin/kjdraw-mcp.mjs'

// Run with TEMP and TMP on the volume under test. Exercise real filesystem
// operations, including exclusive creation on Windows removable drives.
async function workspace(t) {
  const path = await mkdtemp(join(tmpdir(), 'kjdraw-publish-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  return path
}

test('competing agent outputs publish one complete file with a literal filename', async t => {
  const root = await workspace(t)
  const target = join(root, "candidate $ (a) & 'notes'.json")
  const attempts = await Promise.all([1, 2].map(async id => {
    const stage = join(root, 'stage-' + id)
    const data = Buffer.alloc(256 * 1024, id)
    await writeFile(stage, data)
    return { stage, data }
  }))
  const results = await Promise.allSettled(attempts.map(({ stage, data }) => publishAgentOutput(stage, target, data)))
  assert.deepEqual(results.map(r => r.status).sort(), ['fulfilled', 'rejected'])
  const rejected = results.findIndex(r => r.status === 'rejected')
  assert.equal(results[rejected].reason.code, 'EEXIST')
  assert.deepEqual(await readFile(target), attempts[1 - rejected].data)
  assert.deepEqual(await readFile(attempts[rejected].stage), attempts[rejected].data)
})

test('invalid staged content or a different directory cannot publish a candidate', async t => {
  const root = await workspace(t)
  const stage = join(root, 'stage'), target = join(root, 'candidate.kjd')
  await writeFile(stage, 'same size')
  await assert.rejects(publishAgentOutput(stage, target, 'bad bytes'), /verification/)
  await assert.rejects(publishAgentOutput(stage, join(root, 'elsewhere', 'out'), 'same size'), /beside/)
  await assert.rejects(readFile(target), { code: 'ENOENT' })
  await assert.rejects(verifyAgentOutput(stage, 'incomplete'), /verification/)
})

test('an externally changed ledger cannot be overwritten or leak an unrecorded proposal', async t => {
  const root = await workspace(t)
  const host = await openAgentHost({
    workspace: root, blank: 'original.kjd', units: 'millimeter', proposals: 'pending.json', 'tool-profile': 'full',
  })
  const base = await readFile(host.proposals)
  const source = await readFile(join(root, 'original.kjd'))
  const changed = Buffer.from(base)
  changed[0] ^= 1
  await writeFile(host.proposals, changed)
  const propose = radius => callAgentHost(host, 'cad_propose_circles', {
    expectedRevision: 0, units: 'millimeter', circles: [{ center: { x: 2, y: 3 }, radius }],
  })
  await assert.rejects(propose(7), /verification/)
  assert.deepEqual(await readFile(host.proposals), changed)
  assert.deepEqual(host.ledger.proposals, [])
  await writeFile(host.proposals, base)
  assert.equal((await propose(8)).isError, false)
  const ledger = JSON.parse(await readFile(host.proposals, 'utf8'))
  assert.deepEqual(ledger.proposals.map(p => [p.sequence, p.input.circles[0].radius]), [[1, 8]])
  assert.deepEqual(await readFile(join(root, 'original.kjd')), source)
})
