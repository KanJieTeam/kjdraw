import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  comparePlanarContourReadback, computePlanarContourSequence, createKJDrawSDK,
} from '../packages/kjdraw-sdk/src/index.js'

const disk = (x,r=5) => ({closed:true,vertices:[x-r,x+r].map(u=>({point:[u,0,0],bulge:1}))})
const offset = distance => ({operation:'offset',distance})
const op = (operation,operand) => ({operation,operand})

test('a sequence keeps all islands and records each result without mutating the caller', async () => {
  const input = {initial:[disk(0)],steps:[op('union',disk(30)),offset(1),offset(2)]}
  const snapshot = structuredClone(input)
  const pending = computePlanarContourSequence(input)
  input.steps[2].distance = 100
  const result = await pending
  assert.equal(result.geometry.contours.length,2)
  assert.ok(Math.abs(result.geometry.area-128*Math.PI)<1e-9)
  assert.deepEqual(result.steps.map(r=>r.resultCount),[2,2,2])
  const report = result.steps[0].validation
  assert.equal(report.status,'verified_checked')
  assert.ok(report.maxObservedError <= result.steps[0].tolerance)
  assert.ok(report.checksPassed.includes('disk-exact-relation'))
  assert.ok(report.checksPassed.includes('disk-reverse-probes'))
  assert.ok(report.omitted.includes('dxf-readback'))
  assert.equal(result.steps[1].validation.status,'unverified')
  assert.equal(result.translationErrorSum,0)
  assert.equal(result.steps.at(-1),result.geometry.receipt)
  assert.ok(Object.isFrozen(result.steps))
  assert.deepEqual(await computePlanarContourSequence(snapshot),result)
})

test('neither islands nor holes can silently disappear between operations', async () => {
  for (const step of [op('union',disk(30)),op('difference',disk(0,2))]) {
    await assert.rejects(computePlanarContourSequence({
      initial:[disk(0)],steps:[step,op('intersection',disk(0))],
    }), e=>e.details.stepIndex===1 && e.details.completedSteps===1 && /one filled/.test(e.message))
  }
  const erosion = await computePlanarContourSequence({initial:[disk(0)],steps:[offset(-5)]})
  assert.equal(erosion.geometry.contours.length,0)
  await assert.rejects(computePlanarContourSequence({initial:[disk(0)],steps:[offset(-5),offset(1)]}),/step 2.*empty/)
  await assert.rejects(computePlanarContourSequence({initial:[disk(0)],steps:Array(129).fill(offset(1))}),/128/)
})

test('a requested translation cap cannot silently expand', async () => {
  const input = {initial:[disk(99000000)],steps:[offset(0.1),offset(0.2)]}
  const result = await computePlanarContourSequence(input)
  assert.ok(result.translationErrorSum>0)
  await assert.rejects(computePlanarContourSequence({...input,translationBudget:0}),/translation budget/)
  assert.equal((await computePlanarContourSequence({...input,translationBudget:result.translationErrorSum})).translationErrorSum,result.translationErrorSum)
})

test('readback compares complete oriented cycles and multiplicity, accepting cyclic shifts', () => {
  const a=disk(0), b=disk(15)
  const shifted = {closed:true,vertices:a.vertices.toReversed()}
  assert.equal(comparePlanarContourReadback([a,b],[b,shifted]).status,'verified_checked')
  assert.equal(comparePlanarContourReadback([a,b],[a,a]).status,'unverified')
  assert.deepEqual(comparePlanarContourReadback([a,a],[a]).missingExpected,[1])
  for (const mutate of [
    v=>{v.bulge=-1}, v=>{v.point[0]+=1e-12}, v=>{delete v.bulge},
  ]) {
    const changed = structuredClone(a)
    mutate(changed.vertices[0])
    const report = comparePlanarContourReadback([a],[changed])
    assert.equal(report.status,'unverified')
    assert.deepEqual(report.unmatchedReadback,[0])
  }
  assert.throws(()=>comparePlanarContourReadback([a],[{...a,closed:false}]),/closed/)
  let invoked=false
  const item = {get closed(){invoked=true;return true},vertices:a.vertices}
  assert.throws(()=>comparePlanarContourReadback([a],[item]),/accessors/)
  assert.equal(invoked,false)
})

test('an actual DXF and KJD readback preserves the computed native arcs and hole',async()=>{
  const sdk=createKJDrawSDK()
  const document=sdk.createDocument({units:'millimeter'})
  const {geometry}=await computePlanarContourSequence({initial:[disk(0,10)],steps:[op('difference',disk(0,3)),offset(1)]})
  assert.equal(geometry.contours.filter(c=>c.hole).length,1)
  await document.transact('Output rings',tx=>{
    for(const {closed,vertices} of geometry.contours)tx.createEntity('LWPOLYLINE',{closed,vertices:structuredClone(vertices)})
  })
  for(const format of ['KJD','DXF']){
    const data=await sdk.writeDocument(document,format==='DXF'?{format,version:'2018'}:{format})
    const reopened=await createKJDrawSDK().readDocument(data,{format})
    const rings=reopened.listEntities().map(({payload})=>({closed:payload.closed,vertices:payload.vertices}))
    const result=comparePlanarContourReadback(geometry.contours,rings)
    assert.equal(result.status,'verified_checked',format)
    assert.ok(result.omitted.includes('source-validity'))
  }
})
