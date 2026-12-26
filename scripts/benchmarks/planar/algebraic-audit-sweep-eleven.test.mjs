import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Split the fourth bulge 9/32 of the nine-arc template into three.
// (256+33i)(512+59i)(32+i) = 128125(32+9i).
// Map its old vertices by z -> (75-100i)z - 45 - 44i so the two
// new vertices (indices 4 and 5) also land on the integer grid.
const center16=[5,-4],radius16=141578125
const points=[
  [1389180,8738906],[289180,8843906],[-3965820,7910156],[-8778320,1113281],
  [-8195408,-3336703],[-5869392,-6621823],[-4998320,-7301719],[-908520,-8801869],
  [3526680,-8115469],[6971680,-5449219],[8409180,2753906]
]
const numerators=[16,64,128,66,59,16,64,66,64,128,144]
const bulges=numerators.map(p=>p/512)
const n=11

test('eleven dyadic minor arcs trace a smooth simple circle exactly once',()=>{
  assert.equal(points.length,n)
  assert.equal(new Set(points.map(p=>p.join())).size,n)
  assert.equal(bulges.length,n)
  assert.ok(points.flat().every(Number.isSafeInteger))
  const [cx,cy]=center16.map(BigInt)
  const rays=points.map(([x,y])=>[16n*BigInt(x)-cx,16n*BigInt(y)-cy])
  let wraps=0
  for (const [i,k] of bulges.entries()) {
    const [x,y]=rays[i],[u,v]=rays[(i+1)%n]
    const d=512n,p=BigInt(k*512)
    assert.ok(p>0n && p<d)
    assert.equal(x*x+y*y,BigInt(radius16)**2n)
    // The bulge rotates the radial vector by 4 atan(p/d). Common
    // outward radii give matching CCW tangents even at the last join.
    const c=d*d-p*p,s=2n*p*d
    assert.equal(c*(x-u),s*(y+v))
    assert.equal(c*(v-y),s*(x+u))
    assert.ok(x*v-y*u>0n)
    // No endpoint on the horizontal axis. Each CCW arc is shorter
    // than a semicircle, so a rising sign change crosses the +x ray.
    assert.notEqual(y,0n)
    if (y<0n && v>0n) wraps++
  }
  assert.equal(wraps,1)
})

// Each source covers exactly one edge. Restore the template in graph
// order and check every incidence independently of the chosen walk.
function image(graph,clockwise) {
  assert.equal(graph.points.length,n)
  assert.equal(graph.edges.length,n)
  const starts=[],ends=[],turns=[]
  for (const {from,to,uses} of graph.edges) {
    assert.equal(uses.length,1)
    const [{source,reverse}]=uses
    const flip=reverse!==clockwise
    starts[source]=flip?to:from
    ends[source]=flip?from:to
    turns.push(flip?-bulges[source]:bulges[source])
  }
  const vertices=[]
  for (let i=0;i<n;i++) {
    assert.equal(ends[i],starts[(i+1)%n])
    vertices[starts[i]]=points[i]
  }
  assert.equal(new Set(starts).size,n)
  return {points:vertices,bulges:turns}
}

const topology={vertices:n,edges:n,halfEdges:2*n,walks:2,faces:2,components:1}

test('the exact eleven-arc circle survives sweep and JSON replay in both senses',async()=>{
  for (const clockwise of [false,true]) {
    const raw=points.map((a,i)=>{
      const b=points[(i+1)%n],k=bulges[i]
      return clockwise?[...b,-k,...a]:[...a,k,...b]
    })
    const graph=await computeAlgebraicNetwork(raw.map(([x,y,bulge,u,v])=>
      ({start:[x,y,0],bulge,end:[u,v,0]})))
    const proof=auditSweep(raw,graph)
    assert.deepEqual(proof.candidate,image(graph,clockwise))
    assert.equal(proof.result.status,'preserved')
    assert.equal(proof.result.size,n)
    assert.deepEqual(proof.result.topology,topology)
    assert.equal(proof.result.drift.upper.mantissa,'0')
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  }
})

test('eleven mixed degree spans accept the independently supplied dyadic circle',async()=>{
  const ends=[0,30,60,69,90,120,150,180,210,240,300,360]
  const raw=ends.slice(1).map((b,i)=>{
    const a=ends[i]
    return {center:[center16[0]/16,center16[1]/16,0],radius:radius16/16,clockwise:false,
      startAngleDegrees:a,endAngleDegrees:b,startAngle:a*Math.PI/180,endAngle:b*Math.PI/180}
  })
  const graph=await computeAlgebraicNetwork(structuredClone(raw))
  const {base,labels,path}=auditSweep(raw,graph)
  const {upper}=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
  const candidate=image(graph,false)
  const drift=recoveryDrift(graph,base,candidate,upper)
  const result={status:'constructed',size:n,topology,drift}
  const proof={base,labels,path,bound:null,candidate,result}
  assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
})
