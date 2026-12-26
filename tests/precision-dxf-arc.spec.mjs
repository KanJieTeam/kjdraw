import assert from 'node:assert/strict'
import test from 'node:test'
import { arcSweep, createDXFFileAdapter, entityLength2, previewAlgebraicNetwork } from '../packages/kjdraw-sdk/src/index.js'

const adapter = createDXFFileAdapter()
const arc = (a, b) => [0, 'SECTION', 2, 'ENTITIES', 0, 'ARC', 10, 0, 20, 0, 40, 2, 50, a, 51, b,
  0, 'ENDSEC', 0, 'EOF', ''].join('\n')
async function counts(doc) {
  const { graph } = await previewAlgebraicNetwork(doc, {
    expectedRevision: doc.revision, ids: doc.listEntities().map(e => e.id),
  })
  return [graph.points.length, graph.edges.length]
}

test('DXF ARC keeps the intended side of a turn when both degree tags decode to one radian', async () => {
  for (const clockwise of [false, true]) {
    const doc = await adapter.read(arc(11, 19))
    const id = doc.listEntities()[0].id
    await doc.transact('Trim ARC', tx => tx.updateObject(id, {
      payload: { endAngle: 0.1919862177193762, clockwise },
    }))
    const before = await counts(doc)
    // Exact turn fractions are 11/360 and the new SDK radian divided
    // by binary64 2*pi. Only the original start tag is still valid.
    assert.equal(entityLength2(doc.listEntities()[0]).value, clockwise ? 6.78469626159818e-17 : 4 * Math.PI)
    const reopened = await adapter.read(await adapter.write(doc, { version: '2018' }))
    const entity = reopened.listEntities()[0]
    assert.equal(entity.payload.startAngle, entity.payload.endAngle)
    const pair = [11, 10.999999999999998]
    assert.deepEqual(entity.source.arcDegrees, clockwise ? pair.reverse() : pair)
    assert.deepEqual(await counts(reopened), before)
    assert.equal(entityLength2(entity).value, clockwise ? 6.200655107570901e-17 : 4 * Math.PI)
  }
})

test('edited DXF tips invalidate only the stale source angle', async () => {
  const doc = await adapter.read(arc(19, 11))
  const id = doc.listEntities()[0].id
  await doc.transact('Edit start', tx => tx.updateObject(id, { payload: { startAngle: 0.1919862177193762 } }))
  assert.equal(entityLength2(doc.listEntities()[0]).value, 6.78469626159818e-17)
  await doc.transact('Edit both', tx => tx.updateObject(id, { payload: { startAngle: 0.125, endAngle: 0.25 } }))
  assert.equal(entityLength2(doc.listEntities()[0]).value, 0.25)
})

test('explicit degree companions require matching radian fields', () => {
  const startAngle = 13 * Math.PI / 180, endAngle = 13.000000000000002 * Math.PI / 180
  assert.equal(startAngle, endAngle)
  const angles = { startAngle, endAngle, startAngleDegrees: 13, endAngleDegrees: 13.000000000000002 }
  assert.equal(arcSweep(angles), 3.1003275537854505e-17)
  assert.equal(entityLength2({ type: 'ARC', radius: 2, ...angles }).value, 6.200655107570901e-17)
  assert.equal(arcSweep({ startAngle, endAngle }), 0)
  assert.throws(() => arcSweep({ ...angles, endAngle: 1 }), /degrees disagree/)
  assert.throws(() => arcSweep({ ...angles, startAngleDegrees: '13' }), /degrees disagree/)
  assert.equal(arcSweep({ ...angles, fullCircle: true }), 2 * Math.PI)
})
