import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { KJDocument } from '../src/document.js'
import { canonicalStringify, stableHash } from '../src/utils.js'
import { documentParts } from '../src/document-content.js'
import { createChunkHash } from '../src/hash-chunks.js'

async function verify(doc) {
  const state = doc.toJSON()
  const serialized = doc.serialize()
  const expected = createHash('sha256').update(serialized).digest('hex')
  assert.equal([...documentParts(state)].map(([part]) => part).join(''), serialized)
  const fingerprint = stableHash({ ...state, revision: 0, revisions: [], metadata: { ...state.metadata, modifiedAt: null } })
  assert.equal(await doc.contentDigest(), expected)
  assert.equal(doc.fingerprint(), fingerprint)
  assert.equal(KJDocument.open(serialized).fingerprint(), fingerprint)
  return expected
}

test('paged document identity agrees with independent full serialization across forks and history', async () => {
  const doc = KJDocument.create({ title: '路径 🚲' })
  await doc.transact('import', tx => {
    for (const id of ['10', '2', '0004', '4294967295', '测点-一', ...Array.from({ length: 1040 }, (_, i) => 'a' + i)]) {
      tx.createEntity('LINE', { start: [1, 2], end: [3, 4] }, { id })
    }
  })
  const base = await verify(doc)
  const other = doc.fork()
  assert.equal(doc.sharesStateWith(other), true)
  assert.deepEqual(doc.changedRecordIds(other), [])
  await other.transact('shift', tx => tx.updateObject('a500', { payload: { end: [9, 8] } }))
  assert.equal(doc.sharesStateWith(other), false)
  assert.deepEqual(doc.changedRecordIds(other), ['a500'])
  assert.notEqual(await verify(other), base)
  assert.equal(await doc.contentDigest(), base)
  await other.undo()
  assert.equal(other.fingerprint(), doc.fingerprint())
  assert.notEqual(await verify(other), base, 'full approval content includes history')
  await other.redo()
  await verify(other)
  await other.transact('add', tx => tx.createEntity('LINE', { start: [0, 0], end: [2, 2] }, { id: 'late' }))
  assert.ok(doc.changedRecordIds(other).includes('late'))
  assert.ok(other.changedRecordIds(doc).includes('late'))
})

test('binding cache never follows a concurrent state replacement', async () => {
  const doc = KJDocument.create()
  const pending = doc.contentDigest()
  await doc.transact('add', tx => tx.createEntity('CIRCLE', { center: [2, 3], radius: 1 }))
  await assert.rejects(pending, /changed during content binding/)
  await verify(doc)
})

test('chunk boundaries, UTF-8, high-bit bytes and carries match a direct 64-bit fingerprint', () => {
  const bytes = new Uint8Array(65537)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 149 ^ i >>> 7 ^ i >>> 4) & 255
  const hash = createChunkHash()
  let oracle = 0xcbf29ce484222325n
  function check(chunk) {
    hash.update(chunk)
    for (const byte of chunk) oracle = BigInt.asUintN(64, (oracle ^ BigInt(byte)) * 0x100000001b3n)
    assert.equal(hash.finish(), oracle.toString(16).padStart(16, '0'))
  }
  check(bytes.subarray(0, 0))
  check(new TextEncoder().encode('道路 × café 🚲'))
  for (let value = 0; value < 256; value++) check(Uint8Array.of(value))
  for (let i = 0; i < bytes.length; i += 4093) check(bytes.subarray(i, i + 4093))
  check(bytes.fill(255))
  check(bytes.fill(0))
})

test('canonical object pages preserve arbitrary IDs and every nested property across numeric key boundaries', () => {
  const state = KJDocument.create().toJSON()
  const objects = Object.create(null)
  for (const id of ['__proto__', 'constructor', 'toJSON', '2', '10', '0001', '4294967295', '点\n\"名', 'x\ud800',
    ...Array.from({ length: 1033 }, (_, i) => String(3000 - i))]) {
    const payload = id === '__proto__' ? { text: '示例', other: 3, nested: [{ z: 1, a: 2 }] }
      : { a: [0, -0, -2.25, 1e-20], b: 'shape', c: { key: id } }
    objects[id] = { id, payload, type: id === '2' ? 'POINT' : 'LINE' }
  }
  state.objects = objects
  const parts = [...documentParts(state)]
  assert.equal(parts.map(([part]) => part).join(''), canonicalStringify(state))
  assert.equal(parts.map(([part, identity]) => identity ?? part).join(''),
    canonicalStringify({ ...state, revision: 0, revisions: [], metadata: { ...state.metadata, modifiedAt: null } }))
})
