import assert from 'node:assert/strict'
import test from 'node:test'
import { createKJDrawSDK } from '../src/index.js'
import { DXF_GROUPS_KEY } from '../src/dxf-groups.js'

const tags = (...values) => values.join('\n') + '\n'
const reactor = handle => [102, '{ACAD_REACTORS', 330, handle, 102, '}']
const dxf = {format: 'DXF', version: '2018'}
function source({owner = 'B0', member = 'B2', key = 'Registered'} = {}) {
  return tags(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1032', 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES',
    0, 'LINE', 5, 'B1', ...reactor('D0'), 8, '0', 10, 1, 20, 2, 11, 3, 21, 4,
    0, 'CIRCLE', 5, 'B2', ...reactor('D0'), 8, '0', 10, 6, 20, 7, 40, 3,
    0, 'ENDSEC', 0, 'SECTION', 2, 'OBJECTS',
    0, 'DICTIONARY', 5, 'B0', 330, 0, 100, 'AcDbDictionary', 281, 1, 3, 'ACAD_GROUP', 350, 'C0',
    0, 'DICTIONARY', 5, 'C0', ...reactor('B0'), 330, owner, 100, 'AcDbDictionary', 281, 1, 3, key, 350, 'D0',
    0, 'GROUP', 5, 'D0', ...reactor('C0'), 330, 'C0', 100, 'AcDbGroup', 300, 'Example', 70, 0, 71, 1, 340, member, 340, 'B1',
    0, 'ENDSEC', 0, 'EOF')
}

test('group members stay editable with their inverse reactors and dictionary order through KJD and DXF', async () => {
  for (const owner of ['B0', '0']) {
    const sdk = createKJDrawSDK()
    let doc = await sdk.readDocument(source({owner}), dxf)
    const line = doc.listEntities().find(entity => entity.type === 'LINE')
    await doc.transact('Edit member', tx => tx.updateObject(line.id, {payload:{start: [2, 4, 0]}}))
    for (const options of [{format: 'KJD'}, dxf, dxf]) {
      doc = await sdk.readDocument(await sdk.writeDocument(doc, options), options)
      assert.deepEqual(doc.listEntities().find(entity => entity.type === 'LINE').payload.start, [2, 4, 0])
      const graph = doc.snapshot().opaquePayloads[DXF_GROUPS_KEY]
      assert.equal(graph.groups.length, 1)
      assert.equal(graph.dictionary.tags.find(t => t.code === 3).value, 'Registered')
      const tags = graph.groups[0].tags
      const handle = tags.find(t => t.code === 5).value
      assert.deepEqual(tags.filter(t => t.code === 340).map(t => t.value), ['B2','B1'])
      for (const e of doc.listEntities()) assert.deepEqual(e.payload.dxfReactorReferences,[{metadataHandle:handle}])
    }
  }
})

const rejects = (sdk, doc) => assert.rejects(sdk.writeDocument(doc, dxf), error => /DXF GROUP/.test(error.cause?.message ?? error.message))

test('erased, detached or copied members cannot silently break the group graph', async () => {
  const sdk = createKJDrawSDK()
  const doc = await sdk.readDocument(source(), dxf)
  const e = doc.listEntities()[0]
  await sdk.executeCommand('ERASE', {ids:[e.id]}, {document:doc})
  await rejects(sdk,doc)
  await doc.undo()
  await doc.transact('Remove reactor', tx => tx.updateObject(e.id,{payload:{dxfReactorReferences:[]}}))
  await rejects(sdk,doc)
  await doc.undo()
  await doc.transact('Copy without membership', tx => tx.createEntity(e.type, structuredClone(e.payload)))
  await rejects(sdk,doc)
  await doc.undo()
  await sdk.writeDocument(doc,dxf)
})

test('group dictionaries reject unresolved, repeated or invalid member links and unsafe opaque edits', async () => {
  const sdk = createKJDrawSDK()
  for (const input of [source({member:'B1'}),source({member:'FFFF'}),source({owner:'BB'})]) {
    const doc = await sdk.readDocument(input, dxf)
    assert.equal(doc.listEntities().length,2)
    await rejects(sdk,doc)
  }
  const doc = await sdk.readDocument(source(),dxf)
  const graph = structuredClone(doc.snapshot().opaquePayloads[DXF_GROUPS_KEY])
  graph.dictionary.tags.find(t => t.code === 3).value='Name\n0\nEOF'
  await doc.transact('Invalid tag', tx => tx.putOpaquePayload(DXF_GROUPS_KEY,graph))
  await rejects(sdk,doc)
})
