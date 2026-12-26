import assert from 'node:assert/strict'
import test from 'node:test'
import { createDXFFileAdapter, createKJDrawSDK, entityLength2, transformEntityPayload } from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK(), adapter = createDXFFileAdapter()
const lo = 13, hi = 13.000000000000002
const drawing = (a,b) => adapter.read([0,'SECTION',2,'ENTITIES',
  0,'LINE',10,0,20,0,11,2,21,1,
  0,'ARC',10,0,20,0,40,2,50,a,51,b,0,'ENDSEC',0,'EOF',''].join('\n'))
const run = (document, name, args) =>
  sdk.executeCommand(name, { ids: document.listEntities().map(e => e.id), ...args }, { document })
const reopenedArc = async doc => (await adapter.read(await adapter.write(doc, { version: '2018' })))
  .listEntities().find(e => e.type === 'ARC')

test('MOVE, SCALE and horizontal MIRROR preserve adjacent DXF angles and support undo', async () => {
  for (const [a,b] of [[lo,hi],[hi,lo]]) {
    const doc = await drawing(a,b)
    const length = a < b ? 6.200655107570901e-17 : 4 * Math.PI
    await run(doc,'MOVE',{dx: 10})
    const moved = await reopenedArc(doc)
    assert.deepEqual(moved.source.arcDegrees,[a,b])
    assert.equal(entityLength2(moved).value,length)
    await run(doc,'SCALE',{factor: 3})
    const scaled = await reopenedArc(doc)
    assert.deepEqual(scaled.source.arcDegrees,[a,b])
    assert.equal(scaled.payload.radius,6)
    await run(doc,'MIRROR',{start:[0,0],end:[1,0],eraseSource:true})
    const mirrored = await reopenedArc(doc)
    assert.deepEqual(mirrored.source.arcDegrees,[-b,-a])
    assert.equal(entityLength2(mirrored).value,entityLength2(scaled).value)
    assert.ok(await doc.undo())
    assert.deepEqual((await reopenedArc(doc)).source.arcDegrees,[a,b])
    assert.ok(await doc.redo())
    assert.deepEqual((await reopenedArc(doc)).source.arcDegrees,[-b,-a])
  }
})

test('a failed ARC transform rolls back the earlier line and the entire operation', async () => {
  for (const [name, args] of [
    ['ROTATE',{angleDegrees:47}],
    ['MIRROR',{start:[0,0],end:[0,1],eraseSource:true}],
  ]) {
    for (const [a,b] of [[lo,hi],[hi,lo]]) {
      const doc = await drawing(a,b)
      const revision = doc.revision, entities = doc.listEntities()
      assert.equal(entities[0].type,'LINE')
      await assert.rejects(run(doc,name,args), /collapse distinct endpoints/)
      assert.equal(doc.revision,revision)
      assert.deepEqual(doc.listEntities(),entities)
      assert.deepEqual((await reopenedArc(doc)).source.arcDegrees,[a,b])
    }
  }
})

test('payload-level rotations reject a collapsed sweep and retain ordinary rotations', async () => {
  const p = {center:[0,0],radius:2,startAngle:lo*Math.PI/180,endAngle:hi*Math.PI/180,
    startAngleDegrees:lo,endAngleDegrees:hi}
  const quarterTurn = [0,1,-1,0,0,0]
  assert.throws(() => transformEntityPayload('ARC',p,quarterTurn),/collapse distinct endpoints/)
  const doc = await drawing(0,90)
  await run(doc,'ROTATE',{angleDegrees:30})
  const arc = await reopenedArc(doc)
  assert.ok(Math.abs(entityLength2(arc).value - Math.PI) < 2e-15)
})

test('mixed degree and radian endpoints below a subnormal still cannot collapse', () => {
  const d = 2521 * Number.MIN_VALUE
  const a = d * Math.PI / 180
  assert.equal(a, 44 * Number.MIN_VALUE)
  // In units of Number.MIN_VALUE, 2521 * pi / 180 is just below 44.
  // Only one endpoint carries degree information.
  const p = { center: [0, 0], radius: 2 ** 30, startAngle: a, endAngle: a }
  for (const clockwise of [false, true]) {
    const field = clockwise ? 'endAngleDegrees' : 'startAngleDegrees'
    const arc = { ...p, clockwise, [field]: d }
    assert.throws(() => transformEntityPayload('ARC', arc, [0, 1, -1, 0, 0, 0]), /collapse distinct endpoints/)
  }
})
