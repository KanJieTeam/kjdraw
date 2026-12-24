import assert from 'node:assert/strict'
import test from 'node:test'
import { KJDocument } from '../src/document.js'
import { createDXFFileAdapter } from '../src/dxf-adapter.js'

test('DXF creation receipts isolate payloads, source and operations like normal transaction creation', async () => {
  const doc = KJDocument.create()
  const identities = []
  for (const [type, geometry] of [
    ['LINE', { start: [1, 2], end: [1, 2] }],
    ['CIRCLE', { center: [-1, 2, 3], radius: 2 }],
    ['ARC', { center: [0, 0], radius: 1, startAngle: 0, endAngle: Math.PI }],
  ]) {
    await doc.transact('Import ' + type, tx => {
      const payload = { ...geometry, custom: { nested: [1, 2] } }
      const source = { format: 'DXF', scope: 'model-space', entityIndex: 5, originalHandle: null }
      const receipt = tx._createImportedEntity(type, payload, { source })
      const regular = tx.createEntity(type, payload, { source })
      assert.deepEqual(Object.keys(receipt).sort(), ['handle', 'id', 'type'])
      identities.push([receipt.id, regular.id])
      receipt.id = 'changed'
      receipt.handle = '0'
      source.scope = 'changed'
      payload.custom.nested[0] = -999
      ;(payload.start ?? payload.center)[0] = -999
      const operation = tx.operations[0]
      operation.id = 'changed'
      assert.equal(tx.operations[0].id, identities.at(-1)[0])
    })
    const [importId, regularId] = identities.at(-1)
    const { id, handle, ...imported } = doc.getObject(importId)
    const { id: otherId, handle: otherHandle, ...regular } = doc.getObject(regularId)
    assert.deepEqual(imported, regular)
    assert.notEqual(handle, '0')
    assert.notEqual(handle, otherHandle)
    assert.equal(id, importId)
    assert.equal(otherId, regularId)
    assert.equal(imported.source.scope, 'model-space')
    assert.deepEqual(imported.payload.custom.nested, [1, 2])
  }
  assert.equal(doc.validate().valid, true)
})

test('simple DXF import preserves drawing properties, validation failures and late reactor references', async () => {
  const adapter = createDXFFileAdapter()
  const line = '0\nLINE\n5\nA1\n10\n1\n20\n2\n11\n3\n21\n4\n62\n2\n62\n4\n60\n1\n230\n1\n'
  const circle = '0\nCIRCLE\n5\nA2\n10\n5\n20\n6\n40\n2\n'
  const source = extra => '0\nSECTION\n2\nENTITIES\n' + line + circle + extra + '0\nENDSEC\n0\nEOF\n'
  for (const request of [
    text => adapter.read(text),
    text => adapter.read(new Blob([text]), { dxfWorker: false, onDxfPreview() {} }),
  ]) {
    const simple = await request(source(''))
    const [edge, ring] = simple.listEntities()
    assert.deepEqual(edge.payload.normal, [0, 0, 1])
    assert.equal(edge.payload.color, 2)
    assert.equal(edge.payload.visible, false)
    assert.equal(ring.payload.radius, 2)
    assert.deepEqual(ring.source, { format: 'DXF', scope: 'model-space', entityIndex: 1, originalHandle: 'A2' })
    const linked = await request(source('102\n{ACAD_REACTORS\n330\nA1\n102\n}\n'))
    const [target, owner] = linked.listEntities()
    assert.deepEqual(owner.payload.dxfReactorIds, [target.id])
    await assert.rejects(request(source('102\n{ACAD_REACTORS\n330\nA1\n')), /Unclosed DXF entity reactor/)
    const proxy = await request(source('').replace('40\n2\n', '40\n-1\n'))
    assert.equal(proxy.listEntities()[1].type, 'PROXY_ENTITY')
    assert.match(proxy.listEntities()[1].payload.importError, /radius/)
  }
})
