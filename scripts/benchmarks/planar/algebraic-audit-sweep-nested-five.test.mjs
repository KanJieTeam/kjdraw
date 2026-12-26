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

const {raw:rows}=Array.from(mixedAngleCases(187)).find(row=>row.id==='angle/random/186')
const topology={vertices:27,edges:32,halfEdges:64,walks:7,faces:7,components:1}

// Exact vertex ranks, then [primitive x, primitive y, multiplier, 512*bulge].
// Both clockwise rings start at 21 with tangent (1,0). Each uses the
// same five turns in a different order. With bearings fixed, solve for
// positive integer multipliers to close both rings and fit the three
// successive chords 18->20->22->23 of the crossing chain. The remaining
// chains attach at 5 and 4, at 10, then at 9.
const chains=[
  [[21,23,26,17,18,21],[
    [63,-16,16576175,-64],
    [39567,-59944,21997,-128],
    [-12137,-24816,51468,-144],
    [-117,44,22905099,-256],
    [3,4,463303125,-256]
  ]],
  [[21,22,24,20,19,21],[
    [15,-8,66502975,-128],
    [47,-1104,879375,-144],
    [-837,-116,1885725,-256],
    [-33,56,10022958,-64],
    [3,4,290078063,-256]
  ]],
  [[3,2,4,5,10,12,18,20,22,23,25,16],[
    [-3404,-747,114496,64],
    [-308,-435,1497253,128],
    [276,-2107,438150,66],
    [308,-435,3493590,59],
    [108884,-84987,4333,16],
    [81796,-30003,16793,64],
    [84,13,10124200,66],
    [2756,2133,557700,64],
    [92,525,508200,128],
    [-2044,5133,312955,16],
    [-9374156,11354517,217,64]
  ]],
  [[7,5,1,4,6],[
    [-1561004,335853,200,-64],
    [-20996,29397,14605,-128],
    [44,117,4220845,-128],
    [122996,62853,2312,-64]
  ]],
  [[11,9,0,10,15],[
    [-315056,407217,775,64],
    [-80,-39,67997424,320],
    [80,-39,79205790,320],
    [315056,407217,775,64]
  ]],
  [[14,9,8,13],[
    [-2016,-3713,94442,64],
    [0,-1,266011900,64],
    [2016,-3713,62961,64]
  ]]
]

function sameRay([x,y],[u,v]) {
  assert.equal(x*v,y*u)
  assert.ok(x*u+y*v>0n)
}

function drawing(graph) {
  const grid=[],bulges=[]
  grid[21]=[0,0]
  const walks=chains.map(([ids,chords])=>{
    const local=[[0,0]]
    for (const [x,y,m] of chords) {
      const [u,v]=local.at(-1)
      local.push([u+m*x,v+m*y])
    }
    const anchor=ids.findIndex(id=>grid[id])
    assert.ok(anchor>=0)
    const offset=grid[ids[anchor]].map((x,d)=>x-local[anchor][d])
    for (const [j,id] of ids.entries()) {
      const p=local[j].map((x,d)=>x+offset[d])
      assert.ok(p.every(Number.isSafeInteger))
      if (grid[id]) assert.deepEqual(p,grid[id])
      grid[id]=p
    }

    const walk=[]
    const rays=chords.map(([,,,k],j)=>{
      const a=ids[j],b=ids[j+1]
      const i=graph.edges.findIndex(({from,to})=>from===a && to===b || from===b && to===a)
      assert.ok(i>=0 && bulges[i]===undefined)
      const reverse=graph.edges[i].from===b
      walk.push(2*i+Number(reverse))
      bulges[i]=(reverse?-k:k)/512

      // Forward tangent rays at each end are D (512 +/- ik)^2.
      const [x,y]=grid[b].map((v,d)=>BigInt(v)-BigInt(grid[a][d]))
      const c=BigInt(512**2-k*k),s=BigInt(1024*k)
      return [[c*x+s*y,c*y-s*x],[c*x-s*y,c*y+s*x]]
    })
    for (let j=1;j<rays.length;j++) sameRay(rays[j-1][1],rays[j][0])
    if (ids[0]===21) {
      sameRay(rays.at(-1)[1],rays[0][0])
      sameRay(rays[0][0],[1n,0n])
    }
    return walk
  })
  assert.equal(bulges.filter(Number.isFinite).length,graph.edges.length)
  const origin=[20,-1000002]
  const points=grid.map(pair=>pair.map((x,d)=>{
    const value=origin[d]+x*2**-30
    assert.equal((value-origin[d])*2**30,x)
    return value
  }))
  return {candidate:{points,bulges},walks}
}

function flip(a) {
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

for (const reverse of [false,true]) test('mixed angle 186 nested five-arc rings, reversed '+reverse,async()=>{
  const raw=reverse?rows.toReversed().map(flip):rows
  const graph=await computeAlgebraicNetwork(structuredClone(raw))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,walks:[outer,inner,chain]}=drawing(graph)

  function replay(image,path) {
    const drift=recoveryDrift(graph,base,image,upper)
    const result={status:'constructed',size:5,topology,drift}
    const proof={base,labels,path,bound:null,candidate:image,result}
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
    return drift.upper
  }
  const bound=replay(candidate,outer)
  assert.deepEqual(replay(candidate,inner),bound)
  assert.ok(BigInt(bound.mantissa)<(5n<<BigInt(-bound.exponent)))

  // Move each outgoing arc at the pole away from the other ring by
  // one ulp, then perturb 20->22 separately. Recompute drift for each
  // replay so only the broken tangent class can trigger rejection.
  for (const [h,step,path] of [[outer[0],1n,outer],[inner[0],-1n,inner],[chain[7],1n,outer]]) {
    const damaged=structuredClone(candidate)
    const value=Float64Array.of(damaged.bulges[h>>1])
    new BigUint64Array(value.buffer)[0]+=step
    damaged.bulges[h>>1]=value[0]
    assert.deepEqual(auditRoundedEmbedding(graph,damaged).topology,topology)
    assert.throws(()=>replay(damaged,path),/tangent label mismatch after/)
  }
})
