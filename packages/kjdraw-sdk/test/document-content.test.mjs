import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { KJDocument } from '../src/document.js'
import { canonicalStringify, stableHash } from '../src/utils.js'
import { documentParts } from '../src/document-content.js'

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
