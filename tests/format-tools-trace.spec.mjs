import assert from 'node:assert/strict'
import test from 'node:test'
import { createDXFFileAdapter } from '../packages/kjdraw-sdk/src/dxf-adapter.js'
import { tracePreview } from '../packages/kjdraw-sdk/src/geometry/trace-preview.js'
import {
  displayedEntityBounds,
  hitTestDisplayedEntity,
  classifyEntityInBox,
  selectEntitiesInBox,
} from '../packages/kjdraw-sdk/src/selection-geometry.js'

const adapter = createDXFFileAdapter()
const vertexTags = '10\n1\n20\n2\n11\n5\n21\n2\n12\n1\n22\n6\n13\n5\n23\n6\n'
const extra = '1001\nKJ_APP\n1000\ntrace-note\n1040\n42.5\n'
function read(tags = vertexTags) {
  return adapter.read(
    '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1032\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nTRACE\n5\nA21\n100\nAcDbEntity\n8\n0\n62\n1\n100\nAcDbTrace\n' +
      tags +
      extra +
      '0\nENDSEC\n0\nEOF\n',
    {},
  )
}

test('TRACE transient fill order, bounds, interior hit and extension data survive DXF replay', async () => {
  const doc = await read(),
    entity = doc.listEntities()[0],
    source = doc.serialize()
  assert.equal(entity.type, 'PROXY_ENTITY')
  assert.equal(entity.payload.originalType, 'TRACE')
  assert.deepEqual(tracePreview(entity).payload.vertices, [
    [1, 2, 0],
    [5, 2, 0],
    [5, 6, 0],
    [1, 6, 0],
  ])
  assert.deepEqual(displayedEntityBounds(doc, entity), [1, 2, 5, 6])
  assert.equal(hitTestDisplayedEntity(doc, entity, [1.5, 4], 0.01), true)
  assert.equal(hitTestDisplayedEntity(doc, entity, [0, 4], 0.01), false)
  assert.equal(classifyEntityInBox(doc, entity, [1.4, 3.9, 1.6, 4.1]), 'intersects')
  assert.deepEqual(selectEntitiesInBox(doc, [0, 1], [6, 7]), [entity.id])
  assert.equal(doc.serialize(), source)
  const written = await adapter.write(doc, {})
  assert.ok(written.replaceAll('\r', '').includes(vertexTags + extra))
  const second = (await adapter.read(written, {})).listEntities()[0]
  assert.equal(second.type, 'PROXY_ENTITY')
  assert.deepEqual(second.payload.rawTags.slice(-11), entity.payload.rawTags.slice(-11))
})

test('TRACE repeated third vertex becomes a triangle in a translated and mirrored INSERT', async () => {
  const doc = await read(vertexTags.replace('13\n5', '13\n1'))
  const source = doc.listEntities()[0]
  assert.equal(tracePreview(source).payload.vertices.length, 3)
  const id = await doc.transact('nest', (tx) => {
    const block = tx.upsertTableRecord('blockRecords', {
      name: 'marker',
      payload: { entityIds: [] },
    })
    tx.reparentObject(source.id, block.id)
    return tx.createEntity('INSERT', {
      blockRecordId: block.id,
      position: [12, 8],
      scale: [-2, 3, 1],
    }).id
  })
  const insert = doc.getObject(id)
  assert.deepEqual(displayedEntityBounds(doc, insert), [2, 14, 10, 26])
  assert.equal(hitTestDisplayedEntity(doc, insert, [9, 16], 0.01), true)
  assert.equal(hitTestDisplayedEntity(doc, insert, [3, 25], 0.01), false)
})

test('TRACE rejects unsupported OCS, thickness, noncoplanar, incomplete, duplicate, invalid and crossed coordinates', async () => {
  for (const input of [
    vertexTags + '210\n0\n220\n1\n230\n0\n',
    vertexTags + '39\n1\n',
    vertexTags + '30\n1\n',
    vertexTags.slice(0, -5),
    vertexTags + '10\n1\n',
    vertexTags.replace('20\n2', '20\nNaN'),
    vertexTags.replace('12\n1', '12\n5').replace('13\n5', '13\n1'),
  ]) {
    const doc = await read(input),
      entity = doc.listEntities()[0]
    assert.equal(tracePreview(entity), null)
    assert.equal(displayedEntityBounds(doc, entity), null)
    assert.equal(hitTestDisplayedEntity(doc, entity, [3, 4], 0.1), false)
    assert.equal(classifyEntityInBox(doc, entity, [0, 1, 6, 7]), 'unclassified')
  }
})
