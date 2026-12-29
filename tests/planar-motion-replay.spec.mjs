import test from 'node:test'
import assert from 'node:assert/strict'
import { AngularCuts } from '../packages/kjdraw-sdk/src/geometry/angular-cuts.js'
import { checkSourceMotion } from '../packages/kjdraw-sdk/src/geometry/network-motion.js'
import { computeAuditedAlgebraicNetwork } from '../packages/kjdraw-sdk/src/planar-contours.js'

const arc=(startAngle,endAngle,clockwise=false)=>({center:[0,0,0],radius:1,startAngle,endAngle,clockwise})
const z=2**-96
function fixture(a=.25,b=.75) {
  const owner=new AngularCuts(0,96,0n,0n,1n,undefined,96,true,undefined,undefined,true)
  const all=owner.split(0,a,b,false).map(trim=>({ring:0,trim}))
  const check=checkSourceMotion([arc(a,b)],0,all)
  const bounds=owner.evidence(()=>0)
  const p=all[0].trim.start
  check(bounds)
  return {p,owner,all,bounds,finish:()=>check(bounds),box:owner.motionBounds(p)}
}
function refused(check,reason) {
  assert.throws(check,e=>e.details?.code==='validation_failed' && e.details.reason===reason)
}

test('motion replay retains numeric endpoint fields after placement, including exact tips',()=>{
  for (const start of [0,.25]) for (const key of ['x','y','u','v','w','r']) {
    const {p,finish}=fixture(start)
    p[key]++
    refused(finish,'changed angular witness')
  }
})

test('motion replay captures both nested enclosure values, axis windows and phase',()=>{
  for (const key of ['a','w','b','r']) for (const side of ['low','high']) {
    const {box,finish}=fixture()
    box[side][key]++
    refused(finish,'changed angular enclosure')
  }
  for (const change of [b=>b.phase++,b=>b.bits*=2,b=>b.axis=1,b=>b.joint=Symbol()]) {
    const {box,finish}=fixture()
    change(box)
    refused(finish,'changed angular enclosure')
  }
  for (const change of [w=>w.low.a++,w=>w.high.w++,w=>w.work++]) {
    const {box,finish}=fixture(Number.MIN_VALUE)
    change(box.axisWindow)
    refused(finish,'changed angular enclosure')
  }
})

test('motion replay binds intermediate trim rows, phase and direction at both seams',()=>{
  for (const change of [t=>t.start={...t.start},t=>t.end={...t.end},t=>t.fromPhase++,
    t=>t.toPhase++,t=>t.index=1-t.index,t=>t.owner={...t.owner}]) {
    const {all,finish}=fixture(.75,.25)
    assert.equal(all.length,3)
    change(all[1].trim)
    refused(finish,'changed angular piece')
  }
})

test('motion replay binds the canonical precision fields for each source',()=>{
  for (const [a,b] of [[0,Math.PI/2],[0,.75],[.25,.75]]) {
    for (const change of [row=>row.bits*=2,row=>row.startBits=row.bits,row=>row.endBits=row.bits,
      row=>row.source++,row=>row.startExact=!row.startExact,row=>row.endExact=!row.endExact]) {
      const {bounds,finish}=fixture(a,b)
      change(bounds[0])
      refused(finish,'changed angular evidence')
    }
  }
})

test('compact near-axis endpoints retain the analytic contact across a reversed occurrence',async()=>{
  for (const [start,h,count] of [[z,3*z,1],[6*z,8*z,1],[10*z,8*z,0]]) {
    for (const end of [Math.PI/2,-Math.PI/2]) {
      const curves=[arc(start,end),arc(end,start,true),{start:[0,h,0],end:[2,h,0],bulge:0}]
      const {network}=await computeAuditedAlgebraicNetwork(curves,
        {angularWitness:'compact',maxAngularBits:96,angularContacts:'occupied'})
      const incident=curves.map(()=>new Set())
      for (const e of network.edges) for (const u of e.uses) incident[u.source].add(e.from).add(e.to)
      for (const ids of incident.slice(0,2)) assert.equal([...ids].filter(i=>incident[2].has(i)).length,count)
    }
  }
})
