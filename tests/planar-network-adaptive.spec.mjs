import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/index.js'

const line=(x,y,X,Y)=>({start:[x,y,0],end:[X,Y,0],bulge:0})
const adaptive=(cuts,maxSubdivisions,maxExtraCuts)=>({axis:'x',cuts,maxSubdivisions,refineCuts:'adaptive',maxExtraCuts})
const budget=e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget'
const invalid=e=>e.details?.code==='invalid_input'
const u=2**-52

async function check(curves,options,expected) {
  const result=await join(curves,options)
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.network))
  assert.equal(result.blocks,expected)
  assert.deepEqual(result.network,(await audit(curves)).network)
}

for (const b of [3,7,31,255]) {
  test('split a line pencil near the fraction 1/'+(b+1)+' of one ulp',async()=>{
    const n=33
    const curves=Array.from({length:2*n},(_,i)=>i<n
      ?line(1,1,2,2+2*i*u)
      :line(1,1+u,2,1-b+(i-n)*(b+1)*u))
    const o=adaptive([1,1+u],2048,1)
    await check(curves,o,4)
    await assert.rejects(join(curves,{...o,maxExtraCuts:0}),budget)
    await assert.rejects(join(curves,{...o,refineCuts:true,maxExtraCuts:undefined}),budget)
    await check(curves,adaptive([1],2048,1),3)
  })
}

test('a real point on a requested fence can delimit a new open gap',async()=>{
  await check([line(0,0,0,2),line(1,0,1,2)],adaptive([0,1],5,1),4)
})

test('incident fences and duplicate source uses both influence the split',async()=>{
  for(const [xs,limit] of [[[0,1,2],3],[[0,1,2,2,2,2],6],[[0,0,1,2,2],4]]) {
    const curves=xs.map(x=>line(x,0,x,1))
    await check(curves,adaptive([5],limit,1),3)
    await assert.rejects(join(curves,adaptive([5],limit,0)),budget)
  }
})

test('adaptive uses the actual refined count when both exterior slabs overflow',async()=>{
  const curves=Array.from({length:16},(_,i)=>line(i-8,0,i-8,1))
  await check(curves,adaptive([-0.5],6,2),4)
  await assert.rejects(join(curves,adaptive([-0.5],6,1)),budget)
  await check(curves,adaptive([-0.5],9,0),2)
  // Initial construction needs more than the two unrefined budgets.
  await check(curves,adaptive([-0.5],4,6),8)
})

test('refuse real overload without a gap and check even empty fences',async()=>{
  await assert.rejects(join([line(1,0,1,1),line(1,3,1,4)],adaptive([0],2,64)),budget)
  await assert.rejects(join([],adaptive([0,1],1,64)),budget)
  await check([],adaptive([0,1],2,64),3)
})

test('snapshot before dispatch and reject invalid refinement limits',async()=>{
  for (const v of [-1,0.5,4097,null,Infinity,NaN,'1']) await assert.rejects(join([],adaptive([0],8,v)),invalid)
  for (const v of [undefined,true,false,'other']) await assert.rejects(join([],{...adaptive([0,1],8,1),refineCuts:v}),invalid)
  const o=adaptive([0,1],5,1)
  const pending=join([line(0,0,0,2),line(1,0,1,2)],o)
  o.cuts.length=0
  o.maxExtraCuts=0
  assert.equal((await pending).blocks,4)
})

test('keep the separator away from a non-cardinal ARC proxy',async()=>{
  const segment=line(0,2,1,2)
  for (const angle of [10,25,70,89]) {
    const arc={center:[0,0,0],radius:1,clockwise:false,startAngle:0,endAngle:angle*Math.PI/180,
      startAngleDegrees:0,endAngleDegrees:angle}
    const o={...adaptive([5],3,1),axis:'y'}
    await check([arc,arc,segment],o,3)
    await check([{...arc,startAngle:350*Math.PI/180,startAngleDegrees:350},segment],o,3)
  }
})
