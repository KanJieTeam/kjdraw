import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {lex,point} from './algebraic-audit-geometry.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {refineDrift,replayDrift} from './algebraic-audit-sweep-refine.mjs'

const fixtures=new Map(Array.from(mixedAngleCases(486),({id,raw})=>[id,raw]))
const json=x=>JSON.parse(JSON.stringify(x))

function flip(row) {
  if (Array.isArray(row)) return [row[3],row[4],-row[2]||0,row[0],row[1]]
  const copy={...row,clockwise:!row.clockwise}
  return 'startAngle' in row?{...copy,startAngle:row.endAngle,endAngle:row.startAngle}:copy
}

// Rank exact input vertices before looking at either projection. All
// points in one network have the same positive power-of-two scale.
function ranks(graph) {
  const points=graph.points.map(({x,y,w,u,v,r})=>point(...[x,y,w,u,v,r].map(BigInt)))
  const ids=[...points.keys()].sort((a,b)=>lex(points[a],points[b]))
  const rank=[]
  for (const [i,v] of ids.entries()) rank[v]=i
  return {ids,rank}
}

const signed=(h,k)=>h%2 && k?-k:k
function normalize(graph,{base,candidate},order,flipped) {
  const {ids,rank}=ranks(graph)
  const at=h=>rank[graph.edges[h>>1][h%2?'to':'from']]
  // Source reversal exchanges horizontal halves. Taking the twin
  // reverses traversal relative to every use but keeps its source half.
  const keys=graph.edges.flatMap(({uses},i)=>[2*i,2*i+1].map(h=>{
    const sources=uses.map(({source,reverse,half})=>[
      order[source],Number(reverse)^Number(flipped)^(h%2),
      half===undefined?null:half^Number(flipped)
    ]).sort((a,b)=>a[0]-b[0])
    return JSON.stringify([at(h),at(h^1),sources])
  }))
  const halves=new Map()
  for (const walk of graph.walks) for (const [i,h] of walk.entries()) {
    const next=walk[(i+1)%walk.length]
    assert.ok(!halves.has(keys[h]),'ambiguous directed edge')
    halves.set(keys[h],{
      next:keys[next],base:signed(h,base.bulges[h>>1]),candidate:signed(h,candidate.bulges[h>>1])
    })
  }
  assert.equal(halves.size,2*graph.edges.length)
  return {base:ids.map(v=>base.points[v]),candidate:ids.map(v=>candidate.points[v]),halves}
}

// The two traces from rank 0 to rank 3 have the same turn sign. Swapping
// them preserves the entire multiset of directed chords and bulges.
function checkMismatch(raw,graph,proof,order,reference) {
  const {rank}=ranks(graph)
  const pair=graph.edges.flatMap(({from,to},i)=>{
    if (rank[from]===0 && rank[to]===3) return [2*i]
    if (rank[from]===3 && rank[to]===0) return [2*i+1]
    return []
  })
  assert.deepEqual(pair.map(h=>graph.edges[h>>1].uses.map(u=>u.source).sort()).sort(),[[1,3,6],[2]])
  const [h,j]=pair,wrong=structuredClone(proof),k=wrong.candidate.bulges
  const a=signed(h,k[h>>1]),b=signed(j,k[j>>1])
  assert.ok(a*b>0 && a!==b)
  k[h>>1]=signed(h,b)
  k[j>>1]=signed(j,a)
  assert.notDeepEqual(normalize(graph,wrong,order,false),reference)
  assert.throws(()=>replaySweep(raw,graph,wrong),/tangent label mismatch after/)
}

// Euler counts are fixed even when the proof starts on a different rim.
for (const [id,vertices,edges,components] of [
  [82,21,22,2],[96,24,25,4],[127,30,33,2],[153,26,24,5],[175,7,7,1],
  [200,17,20,2],[310,18,19,3],[348,15,14,3],[361,17,21,1],[380,14,14,2],[395,7,7,1],
  [396,13,14,1],[433,18,20,1],[480,9,9,1],[483,27,26,4],[485,26,27,3]
]) test(`mixed angle ${id} preserves the binary64 image and drift under reordering and reversal`,async()=>{
  const rows=fixtures.get('angle/random/'+id),indices=[...rows.keys()]
  const faces=edges-vertices+components+1
  const topology={vertices,edges,halfEdges:2*edges,components,faces,walks:faces+components-1}
  let reference
  for (const reversed of [false,true]) for (const flipped of [false,true]) {
    const order=reversed?indices.toReversed():indices
    const raw=order.map(i=>flipped?flip(rows[i]):rows[i])
    const tag=`${id} reversed=${reversed} flipped=${flipped}`
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const proof=auditSweep(raw,graph)
    assert.equal(proof?.result.status,'constructed',tag)
    assert.deepEqual(proof.result.topology,topology,tag)
    assert.deepEqual(replaySweep(raw,graph,json(proof)),proof,tag)
    const {base,candidate,result:{drift}}=proof
    const image=normalize(graph,proof,order,flipped)
    // Compare canonical dyadics directly. A violating witness may move
    // to a different edge or parameter when traversal is reversed.
    const interval=refineDrift(graph,base,candidate,drift.extra)
    assert.deepEqual(replayDrift(graph,base,candidate,json(interval)),interval,tag)
    const {lower,upper}=interval
    if (!reference) {
      reference={image,drift,lower,upper}
      if (id===396) checkMismatch(raw,graph,proof,order,image)
    } else {
      assert.deepEqual(image,reference.image,tag)
      assert.deepEqual(drift,reference.drift,tag)
      assert.deepEqual([lower,upper],[reference.lower,reference.upper],tag)
    }
  }
})
