import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createKJDrawSDK, createKJCoreDocumentAuthority, KJDocument } from '../src/index.js'

async function drawing(count = 4) {
  const doc = KJDocument.create({ documentId: 'geometry' })
  await doc.transact('Populate', tx => {
    for (let i = 0; i < count; i++) tx.createEntity('LINE', { start: [i,0], end: [i,3] }, { id: 'edge-' + i })
    tx.createEntity('CIRCLE', { center: [1,2], radius: 4 }, { id: 'circle' })
  })
  await doc.clearHistory()
  return doc
}

for (const wasm of [false, true]) {
  test('primitive replacements and history agree with full snapshots under ' + (wasm ? 'WASM' : 'JS'), async () => {
    const doc = await drawing()
    if (wasm) {
      const bytes = await readFile(new URL('../../../web/public/kjcore/kjcore.wasm', import.meta.url))
      const { instance } = await WebAssembly.instantiate(bytes)
      createKJDrawSDK({ documentAuthority: createKJCoreDocumentAuthority(instance) }).attachDocument(doc)
    }
    const events = []
    doc.on('document:change', e => events.push(e.changedEntityIds))
    const branch = doc.fork(), original = doc.fingerprint()
    const ownerId = doc.spaces.modelSpaceId
    const unchanged = doc.getObject('edge-2')
    const previous = doc.listEntities({ ownerId })
    await doc.transact('Move twice', tx => {
      tx.updateObject('edge-1', { payload: { end: [1,5] } })
      assert.deepEqual(tx.getObject('edge-1').payload.end, [1,5,0])
      tx.updateObject('edge-1', { payload: { start: [1,1] } })
      tx.updateObject('circle', { payload: { radius: 9 } })
    })
    const after = doc.fingerprint()
    assert.notEqual(original, after)
    assert.equal(branch.fingerprint(), original)
    assert.equal(previous[1].payload.start[1], 0)
    assert.equal(doc.listEntities({ ownerId })[1].payload.start[1], 1)
    assert.equal(doc.listEntities({ ownerId })[2], unchanged)
    assert.equal(doc.snapshot().objects.circle.payload.radius, 9)
    assert.equal(KJDocument.open(doc.serialize()).fingerprint(), after)
    assert.equal(doc.previewHistory('undo').document.fingerprint(), original)
    await doc.undo()
    assert.equal(doc.fingerprint(), original)
    assert.equal(doc.getObject('circle').payload.radius, 4)
    await doc.redo()
    assert.equal(doc.fingerprint(), after)
    assert.equal(doc.validate().valid, true)
    assert.equal(events.length, 3)
    for (const changed of events) {
      assert.equal(Object.isFrozen(changed), true)
      assert.deepEqual([...changed].sort(), ['circle','edge-1'])
    }
    const reopened = KJDocument.open(doc.serialize())
    await reopened.restoreHistory(doc.exportHistory())
    await reopened.undo()
    assert.equal(reopened.fingerprint(), original)
    doc.unbindAuthority()
  })
}

test('structural operations invalidate local membership and rejected edits are invisible', async () => {
  const doc = await drawing()
  const events = []
  doc.on('document:change', e => events.push(e.changedEntityIds))
  const before = doc.serialize()
  await assert.rejects(doc.transact('Invalid layer', tx => tx.updateObject('circle', { payload: { layerId: 'missing' } })), /validation/)
  await assert.rejects(doc.transact('Invalid display', tx => {
    tx.updateObject('edge-0', { payload: { end: [1,6] } })
    tx.setSystemVariable('LTSCALE', -2)
  }), /validation/)
  assert.equal(doc.serialize(), before)
  assert.deepEqual(events, [])
  const ownerId = doc.spaces.modelSpaceId
  doc.listEntities({ ownerId })
  await doc.transact('Mixed', tx => {
    tx.updateObject('circle', { payload: { radius: 2 } })
    tx.eraseObject('edge-1', { hard: true })
    tx.createEntity('LINE', { start: [1,2], end: [3,4] }, { id: 'last' })
  })
  assert.equal(doc.getObject('circle').payload.radius, 2)
  assert.deepEqual(doc.listEntities({ ownerId }).map(e => e.id), ['edge-0','edge-2','edge-3','circle','last'])
  await doc.undo()
  assert.equal(doc.listEntities({ ownerId })[1].id, 'edge-1')
  await doc.redo()
  assert.equal(doc.listEntities({ ownerId }).at(-1).id, 'last')
  assert.deepEqual(events, [undefined, undefined, undefined])
})

test('a full overlay compacts without losing edits, draw order or fork isolation', async () => {
  const doc = await drawing(1050), branch = doc.fork()
  await doc.transact('Bulk', tx => {
    for (let i = 0; i < 1050; i++) tx.updateObject('edge-' + i, { payload: { end: [i, 9] } })
  })
  assert.equal(doc.listEntities({ ownerId: doc.spaces.modelSpaceId })[1024].payload.end[1], 9)
  assert.equal(branch.getObject('edge-1024').payload.end[1], 3)
  assert.equal(KJDocument.open(doc.serialize()).fingerprint(), doc.fingerprint())
  await doc.undo()
  assert.equal(doc.fingerprint(), branch.fingerprint())
})

test('enumeration and property descriptors cannot mutate shared draft records', async () => {
  const doc = await drawing()
  await doc.transact('Read draft', tx => {
    tx.updateObject('edge-2', { payload: { end: [2, 7] } })
    const draft = tx._draft()
    const records = Object.getOwnPropertyDescriptor(draft, 'objects').value
    assert.equal(Object.keys(records).length, Object.keys(doc.snapshot().objects).length)
    assert.equal(records['edge-2'].payload.end[1], 7)
    const circle = Reflect.getOwnPropertyDescriptor(records, 'circle').value
    assert.throws(() => { circle.payload.radius = 98 }, /read-only/)
    assert.throws(() => Object.preventExtensions(draft), /read-only/)
  })
  assert.equal(doc.getObject('circle').payload.radius, 4)
  assert.equal(doc.getObject('edge-2').payload.end[1], 7)
})
