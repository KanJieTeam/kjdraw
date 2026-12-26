import assert from 'node:assert/strict'
import test from 'node:test'
import { createKJDrawSDK, createDXFFileAdapter, entityLength2 } from '../packages/kjdraw-sdk/src/index.js'
import { auditDrawing, planDrawingRepairs, verifyDrawingDXF } from '../packages/kjdraw-sdk/src/drawing-review.js'

const sdk = createKJDrawSDK(), adapter = createDXFFileAdapter()
const lo = 13, hi = 13.000000000000002
const arc = (a,b,clockwise = false) => ({
  center:[0,0], radius:2, startAngle:a*Math.PI/180, endAngle:b*Math.PI/180,
  startAngleDegrees:a, endAngleDegrees:b, clockwise,
})
async function drawing(...payloads) {
  const doc = sdk.createDocument()
  await doc.transact('Arc fixtures', tx => {
    for (const payload of payloads) tx.createEntity('ARC',payload)
  })
  return doc
}
const codes = doc => auditDrawing(doc,{spatial:false}).map(e => e.code)
const reopen = async doc => adapter.read(await adapter.write(doc,{version:'2018'}))

test('adjacent degrees with equal radians are distinct in both SDK and imported DXF audits', async () => {
  assert.equal(lo*Math.PI/180,hi*Math.PI/180)
  for (const pair of [[arc(lo,20),arc(hi,20)],[arc(lo,hi),arc(hi,lo)]]) {
    const source = await drawing(...pair)
    for (const doc of [source,await reopen(source)]) {
      const [a,b] = doc.listEntities()
      assert.notEqual(entityLength2(a).value,entityLength2(b).value)
      assert.deepEqual(codes(doc),[])
      assert.equal((await verifyDrawingDXF(doc)).ok,true)
    }
  }
})

test('clockwise reversal and periodic aliases identify the same arc without approving deletion', async () => {
  const doc = await drawing(arc(30,60),arc(60,30,true),arc(390,420),arc(30,60,true))
  assert.deepEqual(codes(doc),['duplicate','duplicate'])
  assert.deepEqual(planDrawingRepairs(doc).entityIds,[])
  assert.equal((await verifyDrawingDXF(doc)).ok,true)
  assert.deepEqual(codes(await reopen(doc)),codes(doc))
})

test('a one-ULP edit to imported degree intent updates the duplicate report across history', async () => {
  const doc = await reopen(await drawing(arc(lo,20),arc(hi,20)))
  const [first] = doc.listEntities()
  await doc.transact('Edit degrees',tx => tx.updateObject(first.id,{payload:{startAngleDegrees:hi}}))
  assert.deepEqual(codes(doc),['duplicate'])
  assert.equal((await verifyDrawingDXF(doc)).ok,true)
  await doc.undo()
  assert.deepEqual(codes(doc),[])
  await doc.redo()
  assert.deepEqual(codes(doc),['duplicate'])
})

test('DXF verification accepts the planned order of adjacent clockwise radian tips', async () => {
  const raw = startAngle => ({center:[0,0],radius:2,startAngle,endAngle:1,clockwise:true})
  const doc = await drawing(raw(0.770000000000001),raw(0.7700000000000011))
  assert.deepEqual(codes(doc),[])
  assert.equal((await verifyDrawingDXF(doc)).ok,true)
})

test('full-circle intent cannot be certified by a partial DXF arc with the same radian fields', async () => {
  const doc = await drawing({...arc(0,90),fullCircle:true})
  const report = await verifyDrawingDXF(doc)
  assert.equal(report.ok,false)
  assert.match(report.issues.join(' '),/Geometry changed|full.circle/i)
})

test('invalid explicit degrees surface an audit error and never form a duplicate key', async () => {
  const doc = await drawing(arc(30,60),{...arc(30,60),startAngleDegrees:31})
  assert.deepEqual(codes(doc),['invalid-arc'])
  assert.equal((await verifyDrawingDXF(doc)).ok,false)
})
