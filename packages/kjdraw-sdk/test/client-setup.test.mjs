import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setup } from '../bin/kjdraw-setup.mjs'

async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), 'kjdraw-client project-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('setup lists clients without launching an executable or writing configuration', async t => {
  const cwd = await folder(t)
  const cli = fileURLToPath(new URL('../bin/kjdraw.mjs', import.meta.url))
  const child = spawnSync(process.execPath, [cli, 'setup'], { cwd, encoding: 'utf8', timeout: 30000 })
  assert.equal(child.status, 0, child.stderr)
  const report = JSON.parse(child.stdout)
  assert.equal(report.guiVerified, false)
  assert.equal(report.clients.length, 9)
  for (const args of [['--apply'], ['--client', 'unknown'], ['--client', 'codex', '--apply', '--apply']]) {
    await assert.rejects(setup(args))
  }
  assert.deepEqual(await readdir(cwd), [])
})

for (const [id, config, skill] of [
  ['codex', null, '.agents'],
  ['claude', '.mcp.json', '.claude'],
  ['cursor', '.cursor/mcp.json', '.cursor'],
  ['codebuddy', '.mcp.json'],
  ['opencode', 'opencode.json'],
  ['kimi-code', '.kimi-code/mcp.json', '.kimi-code'],
  ['traecode', '.trae/mcp.json', '.trae'],
  ['zcode', '.zcode/config.json', '.zcode'],
  ['workbuddy', '.workbuddy/mcp.json'],
]) {
  test('selected client setup and local tool read for ' + id, async t => {
    const root = await folder(t)
    const args = ['--client', id, '--workspace', root]
    const plan = await setup(args)
    assert.equal(plan.applied, false)
    assert.deepEqual(await readdir(root), [])
    const result = await setup([...args, '--apply'])
    assert.equal(result.configurationEvidence.guiVerified, false)
    assert.equal(result.clients.length, config ? 1 : 0)
    assert.equal(result.skills.targets.length, skill ? 1 : 0)
    if (skill) assert.match(await readFile(join(root, skill, 'skills/kjdraw-cad/SKILL.md'), 'utf8'), /kjdraw-cad/)
    const again = await setup(args)
    assert.ok([...again.clients, ...again.skills.targets].every(entry => entry.action === 'unchanged'))
    assert.equal(result.drawingPath, '.kjdraw/host.kjd')
    if (!config) {
      const cli = fileURLToPath(new URL('../bin/kjdraw.mjs', import.meta.url))
      const run = spawnSync(process.execPath, [cli, ...result.readCommand.slice(1)], { cwd: root, encoding: 'utf8', timeout: 30000 })
      assert.equal(run.status, 0, run.stderr)
      assert.equal(result.binding, 'skill-only')
      assert.match(run.stdout, /"revision":\s*0/)
      return
    }
    const file = JSON.parse(await readFile(join(root, config), 'utf8'))
    const server = (file.mcpServers ?? file.mcp.servers ?? file.mcp).kjdraw
    if (id === 'opencode') assert.equal(server.type, 'local')
    const [command, ...argv] = id === 'opencode' ? server.command : [server.command, ...server.args]
    assert.equal(command, 'node')
    const messages = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'cad_read_drawing', arguments: {} } },
    ]
    const child = spawnSync(process.execPath, argv, {
      cwd: root, encoding: 'utf8', timeout: 30000, input: messages.map(m => JSON.stringify(m)).join('\n') + '\n',
    })
    assert.equal(child.status, 0, child.stderr)
    const reply = child.stdout.trim().split('\n').map(line => JSON.parse(line)).find(r => r.id === 2)
    assert.equal(reply.result.structuredContent.value.revision, 0)
  })
}

test('project setup keeps other servers and refuses conflicting or shadowed project files', async t => {
  const root = await folder(t)
  const install = id => setup(['--client', id, '--workspace', root, '--apply'])
  const original = '{"mcpServers":{"keep":{"command":"other"}}}'
  await writeFile(join(root, 'mcp.json'), original)
  await assert.rejects(install('codebuddy'), /mcp.json/)
  await writeFile(join(root, '.mcp.json'), original)
  assert.deepEqual((await install('codebuddy')).sharedWith, ['claude'])
  const file = JSON.parse(await readFile(join(root, '.mcp.json'), 'utf8'))
  assert.equal(file.mcpServers.keep.command, 'other')
  assert.deepEqual((await install('claude')).sharedWith, ['codebuddy'])
  await writeFile(join(root, 'opencode.jsonc'), '{}')
  await assert.rejects(install('opencode'), /opencode.jsonc/)
  await mkdir(join(root, '.cursor'))
  const conflict = '{"mcpServers":{"kjdraw":{"command":"existing"}}}'
  await writeFile(join(root, '.cursor/mcp.json'), conflict)
  await assert.rejects(install('cursor'), /conflict/)
  assert.equal(await readFile(join(root, '.cursor/mcp.json'), 'utf8'), conflict)
})
