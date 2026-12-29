import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork as plain,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/index.js'
import {checkDirectedCover} from '../packages/kjdraw-sdk/src/geometry/network-directed.js'
import {referenceNetwork} from '../scripts/benchmarks/planar/algebraic-reference-network.mjs'
import {matchNetworks} from '../scripts/benchmarks/planar/algebraic-reference-match.mjs'
import {checkPublishedNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditPublishedNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'
const options=b=>({maxAngularBits:b,contactRecovery:'grid'})
const arc=(endAngle,startAngle=0,clockwise=endAngle<startAngle)=>({center:[0,0,0],radius:1,startAngle,endAngle,clockwise})
const line=y=>({start:[0,y,0],end:[2,y,0],bulge:0})
const circle=(x,radius)=>({center:[x,0,0],radius,clockwise:false})
const refused=e=>e.details?.code==='precision_exhausted'
const check=async(src,b=96)=>{
  const raw=src.map(z=>z.center?z:[...z.start.slice(0,2),z.bulge,...z.end.slice(0,2)])
  const copy=structuredClone(src)
  const g=await plain(src,options(b))
  assert.deepEqual(g,(await audit(src,options(b))).network)
  assert.deepEqual(src,copy)
  const restored=JSON.parse(JSON.stringify(g))
  checkDirectedCover(restored,restored.sources)
  const ref=referenceNetwork(src).network
  matchNetworks(ref,restored)
  checkPublishedNetwork(raw,restored)
  auditPublishedNetwork(raw,restored,{degreeMode:'sdk'})
  assert(g.angleBounds.every(a=>a.bits<=b && (a.startBits??0)<=b && (a.endBits??0)<=b))
  return restored
}
for(const b of [96,192,384,768]) for(const sign of [1,-1]) {
  const d=2**-b,capacity=sign===1?4:8
  const group=n=>Array.from({length:n},(_,i)=>arc((i+1)*sign*d/16))
  test('dyadic cap '+b+' signed axis capacity '+sign,async()=>{
    const src=group(capacity)
    await assert.rejects(plain(src,{...options(b),contactRecovery:'adjacent'}),refused)
    const g=await check(src,b)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[capacity+1,capacity,1])
    for(const fn of [plain,audit])await assert.rejects(fn(group(capacity+1),options(b)),refused)
  })
}
test('a single ulp decides the eighth reflected site on the public chord disk',async()=>{
  const u=4*2**-192
  const input=x=>Array.from({length:8},(_,i)=>arc(-(i+1)*x))
  await check(input(u))
  await check(input(u*(1+2**-52)))
  await assert.rejects(plain(input(u*(1-2**-53)),options(96)),refused)
})
test('fixed contacts leave three interior sites, a fourth terminal cannot pass',async()=>{
  const d=2**-96
  const input=n=>[line(6.5*d),...Array.from({length:n},(_,i)=>arc((i+1)*d/16))]
  const g=await check(input(3))
  assert.equal(g.edges.length,4)
  await assert.rejects(plain(input(4),options(96)),refused)
})
test('no proxy may jump a fixed root or land directly on it',async()=>{
  const d=2**-96
  for (const h of [1,1.5])await assert.rejects(plain([arc(d/8),line(h*d)],options(96)),refused)
})
test('mixed overlap, reverse uses, tangent circles, nested and isolated components',async()=>{
  const d=2**-96
  const src=[arc(d/8),arc(d/4),arc(0,d/8,true),arc(-d/4),arc(-d/8),
    circle(0,1),circle(0,.5),circle(2,1),circle(9,2),circle(9,1),circle(9,.5),
    {start:[-1,0,0],end:[1,0,0],bulge:1},line(.25)]
  for(const seq of [src,[...src].reverse()]){
    const g=await check(seq)
    assert(g.faces.length>=7)
    assert(g.edges.some(e=>e.uses.length>=4))
  }
})
test('single-chart resolution never crosses a seam at a 768-bit cap',async()=>{
  const u=2**-768
  const src=[arc(-u*(1-2**-53),-u,false)]
  await assert.rejects(plain(src,{...options(768),contactRecovery:'adjacent'}),refused)
  const g=await check(src,768)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[2,1,1])
})
test('explicit grid is limited to dyadic support and existing successes are stable',async()=>{
  const src=[arc(1),arc(2,.125)]
  assert.deepEqual(await plain(src),await plain(src,options(96)))
  for(const wrong of [{angularContacts:'occupied'},{angularWitness:'compact'}]) {
    await assert.rejects(plain(src,{...options(96),...wrong}),/invalid contactRecovery/)
  }
})
test('eighth reflected site replays with an equivalent noncanonical encoding',async()=>{
  const src=Array.from({length:8},(_,i)=>arc(-(i+1)*2**-101))
  const g=await check(src)
  const p=g.points[g.angleBounds[7].end]
  p.x=String(BigInt(p.x)-2n)
  p.y=String(BigInt(p.y)+4n)
  p.u='1'
  p.v='-2'
  p.r='4'
  checkDirectedCover(g,g.sources)
  checkPublishedNetwork(src,g)
  auditPublishedNetwork(src,g,{degreeMode:'sdk'})
  p.r='5'
  assert.throws(()=>checkDirectedCover(g,g.sources))
})
