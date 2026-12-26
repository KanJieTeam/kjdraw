import assert from 'node:assert/strict'
import test from 'node:test'
import { createDXFFileAdapter, createKJDrawSDK, entityLength2, previewAlgebraicNetwork } from '../packages/kjdraw-sdk/src/index.js'
import { planArcExports } from '../packages/kjdraw-sdk/src/geometry/arc-degree-plan.js'

const sdk = createKJDrawSDK(), adapter = createDXFFileAdapter()
const tiny = 13, next = 13.000000000000002
const arc = (startAngleDegrees, endAngleDegrees, clockwise = false) => ({
  startAngle: startAngleDegrees * Math.PI / 180, endAngle: endAngleDegrees * Math.PI / 180,
  startAngleDegrees, endAngleDegrees, clockwise,
})
async function drawing(...arcs) {
  const document = sdk.createDocument()
  for (const payload of arcs) {
    await sdk.executeCommand('CREATE', { type: 'ARC', payload: { radius: 2, center: [0, 0], ...payload } }, { document })
  }
  return document
}
async function counts(document) {
  const { graph } = await previewAlgebraicNetwork(document, {
    ids: document.listEntities().map(e => e.id), expectedRevision: document.revision,
  })
  return [graph.points.length, graph.edges.length]
}
async function reopen(document, version = '2018') {
  return adapter.read(await adapter.write(document, { version }))
}

test('explicit degree tips survive DXF even if both decode to one SDK radian', async () => {
  for (const clockwise of [false, true]) {
    for (const [a, b] of [[tiny, next], [next, tiny]]) {
      const doc = await drawing(arc(a, b, clockwise))
      const short = (a < b) !== clockwise
      // The minor sweep is exactly 2^-49 degrees. The complementary
      // length rounds to a full circumference, yet still has two tips.
      const length = short ? 6.200655107570901e-17 : 4 * Math.PI
      const expected = short ? [2, 1] : [4, 3]
      assert.equal(entityLength2(doc.listEntities()[0]).value, length)
      assert.deepEqual(await counts(doc), expected)
      for (const version of ['R12', '2018']) {
        const reopened = await reopen(doc, version)
        const [entity] = reopened.listEntities()
        assert.deepEqual(entity.source.arcDegrees, clockwise ? [b, a] : [a, b])
        assert.equal(entityLength2(entity).value, length)
        assert.deepEqual(await counts(reopened), expected)
      }
    }
  }
})

test('adjacent fixed tips and a common end keep two pieces on their shared support', async () => {
  const doc = await drawing(arc(tiny, 20), arc(next, 20))
  assert.deepEqual(await counts(doc), [3, 2])
  const reopened = await reopen(doc)
  assert.deepEqual(reopened.listEntities().map(e => e.source.arcDegrees), [[tiny,20],[next,20]])
  assert.deepEqual(await counts(reopened), [3, 2])
})

test('changing one radian endpoint retires only its inherited degree companion', async () => {
  for (const whole of [false, true]) {
    const doc = await drawing(arc(tiny, next))
    const [entity] = doc.listEntities()
    await doc.transact('Move tip', tx => tx.updateObject(entity.id, {
      payload: { ...(whole ? entity.payload : {}), startAngle: 0 },
    }))
    const {payload} = doc.listEntities()[0]
    assert.equal(Object.hasOwn(payload, 'startAngleDegrees'), false)
    assert.equal(payload.endAngleDegrees, next)
    const reopened = await reopen(doc)
    assert.deepEqual(reopened.listEntities()[0].source.arcDegrees, [0, next])
    assert.deepEqual(await counts(reopened), await counts(doc))
  }
})

test('inconsistent explicit companions are rejected by measurement, preview and DXF output', async () => {
  const doc = await drawing({ ...arc(tiny, next), startAngleDegrees: 12 })
  assert.throws(() => entityLength2(doc.listEntities()[0]), /degrees disagree/)
  await assert.rejects(counts(doc), /degrees disagree/)
  await assert.rejects(reopen(doc), /degrees disagree/)
})

const x = 0.770000000000001, y = 0.7700000000000011
test('positive rescaling of DXF normals cannot hide a pair of neighboring tips', async () => {
  for (const [n, m] of [[[0,0,1],[0,0,2]], [[1,-2,3],[3,-6,9]], [[0,0,-2],[0,0,-1]]]) {
    const doc = await drawing({ startAngle:x, endAngle:1, normal:n }, { startAngle:y, endAngle:1, normal:m })
    const [a,b] = (await reopen(doc)).listEntities()
    assert.ok(a.source.arcDegrees[0] < b.source.arcDegrees[0])
    assert.deepEqual(a.payload.normal, n)
    assert.deepEqual(b.payload.normal, m)
  }
})

test('support keys normalize XY, retain elevation, owner and exact normal orientation', () => {
  function ordered(extra, normal) {
    const a = { type:'ARC', handle:'A', ownerId:'model', payload:{ center:[0,0], radius:2, startAngle:x, endAngle:1, normal } }
    const b = { ...a, handle:'B', ownerId:extra.ownerId ?? 'model', payload:{ ...a.payload, center:[0,0,0], startAngle:y, ...extra } }
    const both = planArcExports([a,b])
    return both.get('A')[0] < both.get('B')[0]
  }
  assert.equal(ordered({}), true)
  assert.equal(ordered({ center:[0,0,1] }), false)
  assert.equal(ordered({ ownerId:'paper' }), false)
  assert.equal(ordered({ normal:[0,0,-1] }), false)
  assert.equal(ordered({ normal:[1,2,3.0000000000000004] }, [1,2,3]), false)
})

test('adjacent binary64 degrees retain both endpoints in R12 and 2018 across a turn', async () => {
  const view = new DataView(new ArrayBuffer(8))
  const entries = []
  for (let a = -359; a <= 359; a++) {
    if (a === 0) continue
    view.setFloat64(0, a)
    const bits = view.getBigUint64(0)
    for (const delta of [-1n, 1n]) {
      view.setBigUint64(0, bits + delta)
      const b = view.getFloat64(0)
      if (a * Math.PI / 180 !== b * Math.PI / 180) continue
      for (const clockwise of [false, true]) {
        const gap = Math.PI / 90 * Math.abs(a - b)
        entries.push({ a, b, clockwise, length: (a < b) !== clockwise ? gap : 4 * Math.PI - gap })
      }
    }
  }
  assert.equal(entries.length, 572)
  const doc = sdk.createDocument()
  await doc.transact('Create adjacent tips', tx => {
    for (const { a, b, clockwise } of entries) {
      tx.createEntity('ARC', { center: [0, 0], radius: 2, ...arc(a, b, clockwise) })
    }
  })
  for (const version of ['R12', '2018']) {
    const entities = (await reopen(doc, version)).listEntities()
    assert.equal(entities.length, entries.length)
    for (const [i, { a, b, clockwise, length }] of entries.entries()) {
      const entity = entities[i]
      assert.deepEqual(entity.source.arcDegrees, clockwise ? [b, a] : [a, b])
      assert.ok(Math.abs(entityLength2(entity).value - length) <= length * 3e-16)
    }
  }
})
