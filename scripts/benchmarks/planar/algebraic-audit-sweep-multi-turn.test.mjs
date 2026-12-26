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

const {raw:rows}=Array.from(mixedAngleCases(58)).find(row=>row.id==='angle/random/57')
const topology={vertices:26,edges:30,halfEdges:60,walks:6,faces:6,components:1}

// Vertex ids are ranks in the exact input. Signed bulges are k/256.
// The five arcs 8->10->13->14->15->16 and the three arcs
// 17->11->13->21 cross at 13. Continue both strands through 17.
const chains=[
  [[8,11,16,21,24,23,4,3,5,8],[32,33,32,64,72,8,32,64,72]],
  [[9,2,8,10,13,14,15,16,17,12],[-32,-8,-64,-72,-32,-33,-32,-64,-72]],
  [[20,17,11,13,21,22],[-32,-128,-32,-128,-32]],
  [[1,4,7],[-32,-32]],
  [[0,5,6],[-32,-32]],
  [[25,23,18,19],[32,32,32]]
]

// Fix bearings 11->16 and 13->21 along (1,0), 14->15 along (4,-3).
// Each successive chord rotates by 2 atan(k/256) + 2 atan(next/256).
// Take primitive integer directions and solve for positive multipliers
// with zero sum of chord vectors around the rim and equal positions
// at every shared vertex. One solution relative to 11 in 2^-26 units.
const grid=[
  [-112764656,234028288],
  [94468742,353517546],
  [-39043596,17941670],
  [-2528026,336711904],
  [94468742,342780128],
  [-102027238,234028288],
  [-92592505,228905632],
  [89346086,333345395],
  [-44351268,24524224],
  [-37025832,16616747],
  [-45755748,35598672],
  [0,0],
  [99532364,-134173416],
  [43670940,104810256],
  [113679132,95059312],
  [132750032,80756137],
  [169025516,0],
  [127063916,-128131680],
  [308406599,280312963],
  [323377415,270590850],
  [140739116,-122567520],
  [358571483,104810256],
  [367863478,82509468],
  [303283943,289747696],
  [387968543,191476336],
  [303283943,300485114]
]

function drawing(graph) {
  const origin=[-100000000,12]
  const points=grid.map(pair=>pair.map((x,i)=>{
    const value=origin[i]+x*2**-26
    assert.equal((value-origin[i])*2**26,x)
    return value
  }))
  const bulges=[],fans=grid.map(()=>[])
  const walks=chains.map(([ids,turns])=>{
    const walk=[]
    const rays=turns.map((k,j)=>{
      const a=ids[j],b=ids[j+1]
      const i=graph.edges.findIndex(({from,to})=>from===a && to===b || from===b && to===a)
      assert.ok(i>=0 && bulges[i]===undefined)
      const reverse=graph.edges[i].from===b
      walk.push(2*i+Number(reverse))
      bulges[i]=(reverse?-k:k)/256

      // Exact forward tangent rays are D (256 +/- ik)^2 for chord D.
      const [x,y]=grid[b].map((v,d)=>BigInt(v)-BigInt(grid[a][d]))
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
  assert.deepEqual(crossings,[4,5,8,11,13,16,17,21,23])
  return {candidate:{points,bulges},path:walks[0],atCrossing:[walks[1][4],walks[2][3]]}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

for (const reverse of [false,true]) test('mixed angle 57 crossing smooth chains, reversed '+reverse,async()=>{
  const raw=reverse?rows.toReversed().map(flip):rows
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,path,atCrossing}=drawing(graph)
  function replay(image) {
    const drift=recoveryDrift(graph,base,image,upper)
    const result={status:'constructed',size:9,topology,drift}
    const proof={base,labels,path,bound:null,candidate:image,result}
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
    return drift.upper
  }
  const bound=replay(candidate)
  assert.ok(BigInt(bound.mantissa)<(7n<<BigInt(-bound.exponent)))

  // Change one outgoing bulge at 13 by one ulp on each chain in turn.
  // The embedding survives. Recompute drift so rejection tests tangency.
  for (const h of atCrossing) {
    const damaged=structuredClone(candidate)
    const value=Float64Array.of(damaged.bulges[h>>1])
    new BigUint64Array(value.buffer)[0]++
    damaged.bulges[h>>1]=value[0]
    assert.deepEqual(auditRoundedEmbedding(graph,damaged).topology,topology)
    assert.throws(()=>replay(damaged),/tangent label mismatch after/)
  }
})
