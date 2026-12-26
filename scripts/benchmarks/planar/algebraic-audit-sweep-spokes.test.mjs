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

// Vertex ids are ranks in the exact input. Bulges along each path are
// signed numerators over 128, independently of the SDK edge directions.
const paths=[
  [[5,8,10,14,15,3,4,5],[16,24,32,36,29,32,36]],
  [[9,8,6,4,1,0,7],[16,24,24,36,32,16]],
  [[13,10,11,14,16],[-36,-24,-24,-16]],
  [[2,5,6,11,12],[-16,-16,-64,-16]]
]
const sub=([x,y],[u,v])=>[x-u,y-v]
const dot=([x,y],[u,v])=>x*u+y*v
const mul=([x,y],[u,v])=>[x*u-y*v,x*v+y*u]

function drawing() {
  const p=[]
  p[5]=[0n,0n]
  function step(a,b,x,y,n) {
    const [u,v]=p[a]
    const end=[u+x*n,v+y*n]
    if (p[b]) assert.deepEqual(end,p[b])
    p[b]=end
  }
  // Keep the chord directions of the seven-arc circle and vary lengths.
  // The two splits below give D56 = 25s (3592 - 4569i). For bulges
  // -1/8 and -1/2, D6,11 must point along D56 (8-i)^2 (2-i)^2,
  // i.e. (-2836,-5073). Setting their determinant to zero gives
  // this linear equation. The three lengths from 14 to 4 close the
  // ring. checkPaths also checks the sense of every continuation.
  const s=1798n,m=289863n,n=1255n
  assert.equal(253374609n*s,425939n*m+264624375n*n)
  step(5,8,-3416n,-2937n,26n*s)
  step(8,10,-264n,-1073n,m)
  step(10,14,400n,-561n,494n*n)
  step(14,15,264n,23n,1559403n)
  step(15,3,8n,15n,24100892n)
  step(3,4,-7424n,15543n,23164n)
  step(4,5,-264n,23n,36n*26n*s)

  // Two equal -3/16 arcs split a chord D at A+(247+96i)D/494.
  // This fixes both ends of 6->11 before the other tips are added.
  function split(a,b,id) {
    const delta=mul(sub(p[b],p[a]),[247n,96n])
    p[id]=delta.map((x,j)=>{
      assert.equal(x%494n,0n)
      return p[a][j]+x/494n
    })
  }
  split(4,8,6)
  split(10,14,11)
  // Radius is chord length times (1+k²)/(4|k|). The two arcs
  // on 5->6->11 have different radii despite the common tangent.
  const u=sub(p[6],p[5]),v=sub(p[11],p[6])
  assert.notEqual(169n*dot(u,u),16n*dot(v,v))
  step(4,1,536n,4473n,1024n)
  step(1,0,-9312n,7105n,512n)
  step(0,7,-264n,-23n,8192n)
  step(8,9,-503304n,548447n,8n)
  step(10,13,-11937136n,-4200273n,1n)
  step(14,16,-96n,-247n,16384n)
  step(5,2,-901928n,388929n,4n)
  step(11,12,-75056n,8667n,64n)
  return p
}

// For chord D, the start and end tangents are positive multiples
// of D(128-ip)^2 and D(128+ip)^2. Include the ring seam.
function checkPaths(points) {
  const fans=points.map(()=>[])
  for (const [ids,turns] of paths) {
    const rays=turns.map((k,i)=>{
      const d=sub(points[ids[i+1]],points[ids[i]])
      const ray=p=>mul(d,[128n**2n-p*p,256n*p])
      return [ray(-BigInt(k)),ray(BigInt(k))]
    })
    for (let i=ids[0]===ids.at(-1)?0:1;i<rays.length;i++) {
      const [x,y]=rays.at(i-1)[1],[u,v]=rays[i][0]
      assert.equal(x*v,y*u)
      assert.ok(x*u+y*v>0n)
      fans[ids[i]].push([u,v])
    }
  }
  const crossings=[]
  for (const [i,fan] of fans.entries()) if (fan.length>1) {
    const [[x,y],[u,v]]=fan
    assert.notEqual(x*v,y*u)
    crossings.push(i)
  }
  assert.deepEqual(crossings,[4,5,6,8,10,11,14])
}

function image(graph) {
  const grid=drawing()
  checkPaths(grid)
  const origin=[-99999998,13],scale=2**29
  const points=grid.map(pair=>pair.map((x,i)=>{
    const value=origin[i]+Number(x)/scale
    assert.equal(BigInt((value-origin[i])*scale),x)
    return value
  }))
  const bulges=[]
  const walks=paths.map(([ids,turns])=>turns.map((k,j)=>{
    const a=ids[j],b=ids[j+1]
    const i=graph.edges.findIndex(({from,to})=>from===a && to===b || from===b && to===a)
    assert.ok(i>=0 && bulges[i]===undefined)
    const reverse=graph.edges[i].from!==a
    bulges[i]=(reverse?-k:k)/128
    return 2*i+Number(reverse)
  }))
  return {candidate:{points,bulges},path:walks[0],bridge:walks[3][2]>>1}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

const rows=Array.from(mixedAngleCases(362)).find(({id})=>id==='angle/random/361').raw
for (const reverse of [false,true]) test('mixed angle 361 smooth spokes, reversed '+reverse,async()=>{
  const raw=reverse?rows.toReversed().map(flip):rows
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,path,bridge}=image(graph)
  const topology={vertices:17,edges:21,halfEdges:42,walks:6,faces:6,components:1}
  function replay(candidate) {
    const drift=recoveryDrift(graph,base,candidate,upper)
    const result={status:'constructed',size:7,topology,drift}
    const proof={base,labels,path,bound:null,candidate,result}
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  }
  replay(candidate)
  const automated=auditSweep(raw,graph)
  assert.equal(automated.result.status,'constructed')
  assert.deepEqual(automated.result.topology,topology)
  assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(automated))),automated)

  // Moving the bridge bulge one ulp keeps the embedding but breaks
  // the exact tangent continuation. Recompute drift for this replay.
  const damaged=structuredClone(candidate)
  const value=Float64Array.of(damaged.bulges[bridge])
  new BigUint64Array(value.buffer)[0]++
  damaged.bulges[bridge]=value[0]
  assert.deepEqual(auditRoundedEmbedding(graph,damaged).topology,topology)
  assert.throws(()=>replay(damaged),/tangent label mismatch after/)
})
