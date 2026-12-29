import test from 'node:test'
import assert from 'node:assert/strict'
import { createKJDrawSDK } from '../src/index.js'
import { KJTransaction } from '../src/transaction.js'

test('bulk table name lookup follows additions, normalized renames and removals inside one transaction', async () => {
  const doc = createKJDrawSDK().createDocument()
  await doc.transact('Bulk layer names', tx => {
    const upsert = name => tx.upsertTableRecord('layers', { name, payload:{ color: 3 } })
    const layers = Array.from({length: 100}, (_, i) => upsert('Layer' + i))
    const last = layers.at(-1).id
    assert.equal(upsert(' layer99 ').id, last)
    tx.updateObject(last, {name:'Final'})
    assert.equal(upsert('FINAL').id, last)
    const replaced = upsert('layer99')
    assert.notEqual(replaced.id, last)
    tx.removeTableRecord('layers', replaced.id)
    assert.notEqual(upsert('Layer99').id, replaced.id)
    assert.equal(upsert(' final ').id, last)
  })
  const names = () => doc.getTable('layers').records.map(record => record.name.toUpperCase())
  const after = names()
  assert.equal(after.filter(name => name === 'LAYER99').length, 1)
  assert.equal(await doc.undo(), true)
  assert.ok(!names().includes('FINAL'))
  assert.equal(await doc.redo(), true)
  assert.deepEqual(names(), after)
})

test('DXF alias lookup resolves late table entries without cloning every preceding record', async () => {
  const sdk = createKJDrawSDK()
  const count = 512
  const records = Array.from({length:count}, (_,i) =>
    [0, 'LTYPE', 5, (0x100 + i).toString(16), 2, 'Public-' + i, 70, 0, 3, 'Pattern', 72, 65, 73, 0, 40, 0])
  const source = [0,'SECTION',2,'TABLES',0,'TABLE',2,'LTYPE',70,count,...records.flat(),0,'ENDTAB',0,'ENDSEC',
    0,'SECTION',2,'ENTITIES',0,'LINE',5,'A0',102,'{ACAD_REACTORS',330,'2FF',102,'}',8,0,10,0,20,0,11,10,21,9,
    0,'ENDSEC',0,'EOF'].join('\n') + '\n'
  let lookups = 0
  const original = KJTransaction.prototype.getObject
  KJTransaction.prototype.getObject = function (...args) {
    lookups++
    return original.apply(this,args)
  }
  let doc
  try {
    doc = await sdk.readDocument(source, { format: 'DXF' })
  } finally {
    KJTransaction.prototype.getObject = original
  }
  assert.ok(lookups < count * 4, 'unexpected table rescans: '+lookups)
  const [target] = doc.listEntities()[0].payload.dxfReactorIds
  assert.equal(doc.getObject(target).name, 'Public-511')
  const saved = await sdk.writeDocument(doc,{ format:'DXF', version:'2018' })
  const reopened = await sdk.readDocument(saved, { format:'DXF' })
  const [again] = reopened.listEntities()[0].payload.dxfReactorIds
  assert.equal(reopened.getObject(again).name, 'Public-511')
})
