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
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const {raw:rows}=Array.from(mixedAngleCases(201)).find(row=>row.id==='angle/random/200')
const topology={vertices:17,edges:20,halfEdges:40,components:2,walks:7,faces:6}

// Vertex numbers follow the lexicographic order of the exact input.
// Fix the chords 5->8, 4->3 and 3->6 along (8,15), (-1,-4) and (3,1).
// Consecutive chords rotate by twice the sum of the two atan(bulge)
// angles. With these directions fixed, ring closure and agreement at
// the shared vertices are linear constraints on positive chord lengths.
// One integral solution in units of 2^-44, anchored at vertex 8.
const grid=[
  [-93894048273100,-54507179337407],
  [-57102280660275,-12808526612007],
  [-37059005614835,-20204973570052],
  [-44687003752350,9367325345968],
  [-42755584413600,17093002700968],
  [-23444972850000,-79143696182582],
  [-30168883209600,14206698860218],
  [-11390588470460,-37010655637552],
  [0,-35184372088832],
  [-9495778513610,39225285878288],
  [23735626176480,25457847982408],
  [34411349249730,2743768963408],
  [33463267042276,-328711097464],
  [35184372088832,35184372088832],
  [24577897019118,-84999825877356],
  [50516541887283,-18159917220613],
  [140737488355328,70368744177664]
]

// Signed numerators over 32. The two open chains meet at 3 and 11.
// In particular, the outer path 6->11->10->9->4 spans four arcs.
const chains=[
  [[0,5,8,6,4,0],[16,8,9,4,16]],
  [[12,11,10,9,4,3,2,7,8],[8,4,8,8,4,4,8,4]],
  [[14,5,1,3,6,11,15],[-8,-8,-8,-4,-4,-8]],
  [[13,16],[0]]
]

function smooth([a,b],[x,y]) {
  assert.equal(a*y-b*x,0n)
  assert.ok(a*x+b*y>0n)
}

function construct(graph) {
  const points=grid.map(p=>p.map(x=>{
    assert.ok(Number.isSafeInteger(x))
    return x*2**-44
  }))
  const bulges=[],path=[]
  for (const [vertices,turns] of chains) {
    const closed=vertices[0]===vertices.at(-1)
    let first,last
    for (const [i,k] of turns.entries()) {
      const a=vertices[i],b=vertices[i+1]
      const j=graph.edges.findIndex(({from,to})=>from===a && to===b || from===b && to===a)
      assert.ok(j>=0 && bulges[j]===undefined)
      const reverse=graph.edges[j].from===b
      bulges[j]=(reverse?-k:k)/32 || 0
      if (closed) path.push(2*j+Number(reverse))

      // Forward start and end tangents from the exact chord, with
      // the common positive denominator 32^2 + k^2 removed.
      const [x,y]=grid[b].map((v,d)=>BigInt(v)-BigInt(grid[a][d]))
      const c=BigInt(1024-k*k),s=BigInt(64*k)
      const start=[c*x+s*y,c*y-s*x]
      if (last) smooth(last,start)
      else first=start
      last=[c*x-s*y,c*y+s*x]
    }
    if (closed) smooth(last,first)
  }
  assert.equal(bulges.filter(Number.isFinite).length,graph.edges.length)
  return {path,candidate:{points,bulges}}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  if (!('startAngle' in a)) return {...a,clockwise:!a.clockwise}
  return {...a,clockwise:!a.clockwise,startAngle:a.endAngle,endAngle:a.startAngle}
}

for (const reverse of [false,true]) test('mixed angle 200 coupled chains, reversed '+reverse,async()=>{
  const raw=reverse?rows.toReversed().map(flip):rows
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph)
  const base=baseline(raw,graph,network),labels=originalLabels(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {path,candidate}=construct(graph)
  function replay(image) {
    const drift=recoveryDrift(graph,base,image,upper)
    const result={status:'constructed',size:5,topology,drift}
    const proof={base,labels,path,bound:null,candidate:image,result}
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
    return drift
  }
  // The certified total displacement stays below two drawing units.
  const {upper:bound}=replay(candidate)
  const generated=auditSweep(raw,graph)
  assert.equal(generated.result.status,'constructed')
  assert.deepEqual(generated.result.topology,topology)
  assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(generated))),generated)
  const certified=generated.result.drift.upper
  assert.ok(BigInt(certified.mantissa)<(2n<<BigInt(-certified.exponent)))
  assert.ok(BigInt(bound.mantissa)<(2n<<BigInt(-bound.exponent)))

  // Move each shared crossing by one binary64 step. The face walks
  // survive, but the exact tangent constraints must fail on replay.
  for (const v of [3,11]) {
    const [x,y]=candidate.points[v]
    const bits=new DataView(new ArrayBuffer(8))
    bits.setFloat64(0,x)
    bits.setBigUint64(0,bits.getBigUint64(0)+1n)
    const damaged={...candidate,points:candidate.points.with(v,[bits.getFloat64(0),y])}
    assert.deepEqual(auditRoundedEmbedding(graph,damaged).topology,topology)
    assert.throws(()=>replay(damaged),/tangent label mismatch after/)
  }
})
