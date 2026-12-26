import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createKJDrawSDK, reflectionAcrossLine3 } from '../../../packages/kjdraw-sdk/src/index.js'

const python = process.env.KJDRAW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const script = fileURLToPath(new URL('./precision-mirror.py', import.meta.url))
const cases = JSON.parse(execFileSync(python, [script], { encoding: 'utf8', windowsHide: true }))
const matrices = { accepted: 0, short: 0, overflow: 0 }
const commands = { accepted: 0, collapse: 0, contact: 0, range: 0 }

for (const [p, q, expected] of cases.matrices) {
  for (const [a, b] of [[p, q], [q, p]]) {
    if (Array.isArray(expected)) assert.deepEqual(reflectionAcrossLine3(a, b), expected)
    else assert.throws(() => reflectionAcrossLine3(a, b), {
      name: 'KJValidationError',
      message: expected === 'short' ? /zero-length/ : /binary64 range/,
    })
  }
  matrices[Array.isArray(expected) ? 'accepted' : expected]++
}

const reasons = { collapse: /collapse distinct LINE/, contact: /change circle contact/, range: /binary64 range/ }
for (const { start, end, items, refused, result } of cases.commands) {
  for (const eraseSource of [false, true]) {
    const sdk = createKJDrawSDK(), document = sdk.createDocument()
    for (const payload of items) {
      const type = payload.center ? 'CIRCLE' : 'LINE'
      await sdk.executeCommand('CREATE', { type, payload }, { document })
    }
    const before = document.serialize(), ids = document.listEntities().map(item => item.id)
    const operation = sdk.executeCommand('MIRROR', { ids, start, end, eraseSource }, { document })
    if (refused) {
      await assert.rejects(operation, error =>
        error.details?.code === 'precision_exhausted' && reasons[refused].test(error.message))
      assert.equal(document.serialize(), before)
    } else {
      const copies = await operation
      assert.equal(copies.length, result.length)
      assert.equal(document.listEntities().length, result.length * (eraseSource ? 1 : 2))
      for (const [i, copy] of copies.entries()) {
        const payload = document.getObject(copy.id).payload
        for (const [key, expected] of Object.entries(result[i])) {
          if (key === 'radius') assert.equal(payload.radius, expected)
          else assert.deepEqual(payload[key], [...expected, 0])
        }
      }
    }
    commands[refused ?? 'accepted']++
  }
}

assert.equal(cases.matrices.length, 2010)
assert.equal(cases.commands.length, 20)
assert.ok([...Object.values(matrices), ...Object.values(commands)].every(count => count > 0))
console.log(JSON.stringify({ matrices, commands }, null, 2))
