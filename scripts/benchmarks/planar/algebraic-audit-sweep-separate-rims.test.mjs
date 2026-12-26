import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {originalLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'

const {raw:rows}=Array.from(mixedAngleCases(278)).find(row=>row.id==='angle/random/277')
const topology={vertices:34,edges:38,halfEdges:76,walks:10,faces:8,components:3}

// Exact vertex ranks in traversal order and signed bulge numerators over 256.
// The two rims are disjoint. The fourth chain crosses the five-arc rim
// at 3 and 11, the nine-arc rim at 17 and 21 and the third chain at 20.
const chains=[
  [[17,14,19,21,25,28,26,24,23,17],[8,64,32,72,32,64,33,32,72]],
  [[2,5,15,11,3,2],[-72,-128,-64,-128,-32]],
  [[31,8,19,20,25,33],[-128,-64,-8,-32,-128]],
  [[1,0,3,6,11,17,20,21,22,10],[-8,-72,-33,-32,-32,-8,-32,-32,-64]],
  [[7,6,4,5,12,18],[-48,-32,-32,-128,-8]],
  [[9,12,16,13],[48,8,8]],
  [[27,29],[256]],
  [[30,32],[320]]
]

// Integer chords in units of 2^-33 from vertex 17. Start with bearings
// (23,-7) on 19->21, (-1,0) on 11->3, (49,31) on 19->20 and (3,-4)
// on 17->20. Rotate by 2 atan(k/256) + 2 atan(next/256) at each join.
// Choose positive integer multiples of the primitive directions so every
// cycle closes, including 19->20->21->19 and 20->21->25->20.
// For instance 137608863*(23,-7) = 47448057*(49,31) + 193248*(4347,-12596).
const grid=[
  [-41319418789,-16914224244],
  [-40532168488,-20258777776],
  [-34778346546,4870969992],
  [-33679486266,2233705320],
  [-29639362595,13805492035],
  [-28641017901,19296387852],
  [-26761074381,5048666028],
  [-21915999369,1487594322],
  [-8728088704,-34352698192],
  [-4670220327,18922022508],
  [-1833364332,-24669051104],
  [-3154746150,2233705320],
  [-1785729543,25159162071],
  [-1914185607,28758769222],
  [-51353055,-3260486385],
  [-1829926901,10794075852],
  [-1785729543,27736142449],
  [0,0],
  [-865056267,24257732553],
  [3522198039,-9267093543],
  [5847152832,-7796203776],
  [6687201888,-10230355584],
  [5204777238,-19127106344],
  [4825192540,6665879780],
  [9111726365,7301402355],
  [15830676657,-5216192001],
  [13910358589,5506567123],
  [17179869184,-34359738368],
  [17071384755,-770346915],
  [34359738368,-25769803776],
  [34359738368,17179869184],
  [38505736786,-67212231122],
  [51539607552,25769803776],
  [45890152985,-44948065705]
]

function drawing(graph) {
  const origin=[-1,-1000000],scale=2**33
  const points=grid.map(pair=>pair.map((n,d)=>origin[d]+n/scale))
  // Lift the actual binary64 values before taking chord differences.
  const lifted=points.map(pair=>pair.map((v,d)=>BigInt((v-origin[d])*scale)))
  assert.deepEqual(lifted,grid.map(pair=>pair.map(BigInt)))
  const bulges=[],fans=points.map(()=>[])
  const walks=chains.map(([ids,turns])=>{
    const walk=[]
    const rays=turns.map((k,j)=>{
      const a=ids[j],b=ids[j+1]
      const i=graph.edges.findIndex(({from,to})=>from===a && to===b || from===b && to===a)
      assert.ok(i>=0 && bulges[i]===undefined)
      const reverse=graph.edges[i].from===b
      walk.push(2*i+Number(reverse))
      bulges[i]=(reverse?-k:k)/256

      // Forward tangent rays of chord D are D (256 - ik)^2 and D (256 + ik)^2.
      const [x,y]=lifted[b].map((v,d)=>v-lifted[a][d])
      const c=BigInt(256**2-k*k),s=BigInt(512*k)
      return [[c*x+s*y,c*y-s*x],[c*x-s*y,c*y+s*x]]
    })
    for (let j=ids[0]===ids.at(-1)?0:1;j<rays.length;j++) {
      const [x,y]=rays.at(j-1)[1],[u,v]=rays[j][0]
      assert.equal(x*v,y*u)
      assert.ok(x*u+y*v>0n)
      fans[ids[j]].push([u,v])
    }
    return walk
  })
  assert.equal(bulges.filter(Number.isFinite).length,graph.edges.length)
  const crossings=[]
  for (const [id,fan] of fans.entries()) if (fan.length>1) {
    assert.equal(fan.length,2)
    const [[x,y],[u,v]]=fan
    assert.notEqual(x*v,y*u)
    crossings.push(id)
  }
  assert.deepEqual(crossings,[3,5,6,11,12,17,19,20,21,25])
  return {candidate:{points,bulges},walks}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

for (const reverse of [false,true]) test('mixed angle 277 separate smooth rims, reversed '+reverse,async()=>{
  const raw=reverse?rows.toReversed().map(flip):rows
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,walks}=drawing(graph)
  const [nine,five,,link]=walks
  function replay(image,path) {
    const drift=recoveryDrift(graph,base,image,upper)
    const result={status:'constructed',size:path.length,topology,drift}
    const proof={base,labels,path,bound:null,candidate:image,result}
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
    return drift.upper
  }
  for (const path of [nine,five]) {
    const bound=replay(candidate,path)
    assert.ok(BigInt(bound.mantissa)<(3n<<BigInt(-bound.exponent)))
  }

  // At 17 and 11 perturb each outgoing strand separately by one ulp.
  // Recompute drift and verify the embedding before testing tangency.
  for (const [path,h] of [[nine,nine[0]],[nine,link[5]],[five,five[3]],[five,link[4]]]) {
    const damaged=structuredClone(candidate)
    const value=Float64Array.of(damaged.bulges[h>>1])
    new BigUint64Array(value.buffer)[0]++
    damaged.bulges[h>>1]=value[0]
    assert.deepEqual(auditRoundedEmbedding(graph,damaged).topology,topology)
    assert.throws(()=>replay(damaged,path),/tangent label mismatch after/)
  }
})
