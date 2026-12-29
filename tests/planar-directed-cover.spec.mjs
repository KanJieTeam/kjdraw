import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'
import {checkDirectedCover} from '../packages/kjdraw-sdk/src/geometry/network-directed.js'

const circle={center:[0,0,0],radius:5,clockwise:false}
const arc=(startAngle,endAngle,clockwise=false)=>({...circle,startAngle,endAngle,clockwise})
const rejected=(graph,reason)=>assert.throws(()=>checkDirectedCover(graph,graph.sources),
  e=>e.details?.code==='validation_failed'&&e.details.reason===reason)

test('original directed coverage detects a missing interior half and a forged half label',async()=>{
  for(const cw of [true,false]){
    const g=(await computeAuditedAlgebraicNetwork([cw?arc(.25,.5,true):arc(.5,.25)])).network
    const mid=g.edges.findIndex(e=>e.uses[0].half===Number(cw))
    assert.equal(g.edges.length,3)
    assert.ok(mid>=0)
    const broken=structuredClone(g)
    broken.edges.splice(mid,1)
    rejected(broken,'missing or mislabeled source interval')
    const mislabeled=structuredClone(g)
    mislabeled.edges[mid].uses[0].half^=1
    rejected(mislabeled,'missing or mislabeled source interval')
  }
})

test('subgrid swap preserves each path independently but reverses the source phase order',async()=>{
  for(const sign of [1,-1]){
    const t=sign*2**-116
    const raw=[1,3].map(j=>arc(j*t,(j+1)*t,sign<0))
    const {network}=await computeAuditedAlgebraicNetwork(raw,{maxAngularBits:96,angularWitness:'compact'})
    const swapped=structuredClone(network)
    const [a,b]=swapped.angleBounds
    ;[a.start,b.start]=[b.start,a.start]
    ;[a.end,b.end]=[b.end,a.end]
    for(const e of swapped.edges)for(const u of e.uses)u.source=1-u.source
    rejected(swapped,'wrong same-circle phase order')
  }
})

test('complementary bulge arcs with identical endpoints cannot share one directed use',async()=>{
  const raw=[2,-.5].map(bulge=>({start:[-4,0,0],end:[4,0,0],bulge}))
  const {network}=await computeAuditedAlgebraicNetwork(raw)
  const fused=structuredClone(network)
  assert.equal(fused.edges.length,2)
  const other=fused.edges.pop()
  fused.edges[0].uses.push(...other.uses)
  rejected(fused,'different directed supports')
})

test('clockwise and counterclockwise uses of identical geometry can share a path',async()=>{
  const raw=[circle,{...circle,clockwise:true},arc(Math.PI,0),arc(0,Math.PI,true),
    {start:[-5,0,0],end:[5,0,0],bulge:1}]
  const {network}=await computeAuditedAlgebraicNetwork(raw)
  const copy=JSON.parse(JSON.stringify(network))
  checkDirectedCover(copy,copy.sources)
  assert.deepEqual(copy.edges.map(e=>e.uses.length).sort(),[2,5])
})
