import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/index.js'

const line=(x,y,u,v)=>({start:[x,y,0],end:[u,v,0],bulge:0})
const budget=e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget'
const circle=(x,radius)=>({center:[x,0,0],radius,clockwise:false})
const opts=(axis,cuts,maxSubdivisions)=>({axis,cuts,maxSubdivisions,maxExtraCuts:1,refineCuts:'adaptive'})

async function oneCut(raw,o) {
  const {network,blocks}=await join(raw,o)
  assert.deepEqual(network,(await audit(raw)).network)
  assert.equal(blocks,o.cuts.length+2)
  await assert.rejects(join(raw,{...o,maxExtraCuts:0}),budget)
  await assert.rejects(join(raw,{...o,maxSubdivisions:o.maxSubdivisions-1}),budget)
}

test('a pencil fits only through its common point, in either projection',async()=>{
  for (const axis of ['x','y']) for(const n of [3,4,8,16,64]) {
    const curves=Array.from({length:n},(_,i)=>axis==='x'?line(-1,-i,1,i):line(-i,-1,i,1))
    const o=opts(axis,[5],n+3)
    await oneCut(curves,o)
    for (const t of [-1,-.5,.5,1])
      await assert.rejects(join(curves,{...o,cuts:[t,5],maxExtraCuts:0}),budget)
  }
})

test('directed intervals along a selected fence are charged in both slabs',async()=>{
  const curves=Array.from({length:7},(_,i)=>i%2?line(1,i,-1,-i):line(-1,-i,1,i))
  curves.push(line(0,1,0,-1))
  await oneCut(curves,opts('x',[5],14))
})

test('merge tangent hits and retain two distinct ordinates at x=1/3',async()=>{
  await oneCut([circle(-1,1),circle(1,1)],opts('x',[-9,9],5))
  const raw=[circle(0,3),circle(3,4)],o=opts('x',[-9,9],8)
  await oneCut(raw,o)
  await assert.rejects(join(raw,{...o,cuts:[-9,1/3,9],maxExtraCuts:0}),budget)
})

test('exact and nonquadratic angular event cuts use true projections',async()=>{
  const arc=(y,a,b)=>({center:[0,y,0],radius:1,clockwise:false,startAngle:a*Math.PI/180,
    endAngle:b*Math.PI/180,startAngleDegrees:a,endAngleDegrees:b})
  const o=opts('x',[-2,2],7)
  for (const t of [30,35,45,60,70]) {
    const a=arc(0,t,80),b=arc(3,10,t),raw=[a,a,a,b,b,b]
    await oneCut(raw,o)
  }
})

test('a shared radical vertex cannot be replaced by either neighboring binary64 cut',async()=>{
  const raw=[{...line(-1,0,1,0),bulge:-1},{...line(-1,-2,5,-2),bulge:-1},line(0,0,1,1)]
  const o=opts('x',[6],6)
  await oneCut(raw,o)
  for(const x of [Math.SQRT1_2,Math.SQRT1_2-2**-53])
    await assert.rejects(join(raw,{...o,cuts:[x,6],maxExtraCuts:0}),budget)
})

test('reflected and translated endpoints preserve equality and separate strict neighbors',async()=>{
  const arc=(x,y,a,b,clockwise=false)=>({center:[x,y,0],radius:1,clockwise,startAngle:a*Math.PI/180,
    endAngle:b*Math.PI/180,startAngleDegrees:a,endAngleDegrees:b})
  const o=opts('x',[-2,2],7)
  const repeated=(a,b)=>[a,a,a,b,b,b]
  await oneCut(repeated(arc(0,0,22.5,80),arc(0,5,350,337.5,true)),o)
  for (const d of [0,2**-40,-(2**-40)]) {
    const raw=repeated(arc(0,0,36,80),arc(.5+d,5,10,72))
    if (d<0) await assert.rejects(join(raw,o),budget)
    else await oneCut(raw,d>0?{...o,maxSubdivisions:5}:o)
  }
})
