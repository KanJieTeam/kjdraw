import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {transverse as strands,transverseGrid as grid} from './algebraic-audit-sweep-specimens.mjs'

const id='angle/random/169'
const {raw:rows}=Array.from(mixedAngleCases(170)).find(row=>row.id===id)
const topology={vertices:38,edges:49,halfEdges:98,walks:15,faces:14,components:2}

const det=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v

function drawing(graph) {
  const points=grid.map(p=>p.map(x=>x*2**-49))
  const ticks=points.map(p=>p.map(x=>BigInt(x*2**49)))
  assert.deepEqual(ticks,grid.map(p=>p.map(BigInt)))
  const half=new Map()
  for (const [i,{from,to}] of graph.edges.entries()) {
    half.set([from,to].join(),2*i)
    half.set([to,from].join(),2*i+1)
  }
  assert.equal(half.size,topology.halfEdges)
  const edge=(a,b)=>half.get([a,b].join())
  const bulges=[],rings=[]
  for (const [vs,ks] of strands) {
    assert.equal(vs.length,ks.length+1)
    const path=ks.map((k,j)=>{
      const h=edge(vs[j],vs[j+1])
      assert.ok(Number.isInteger(h) && bulges[h>>1]===undefined)
      bulges[h>>1]=k?(h%2?-k:k)/2048:0
      return h
    })
    if (vs[0]===vs.at(-1)) rings.push(path)
  }
  assert.deepEqual(rings.map(p=>p.length),[9,7])
  assert.equal(bulges.filter(Number.isFinite).length,topology.edges)

  // Compute all signed classes directly from the binary64 endpoints.
  // At the start of a directed chord D the ray is D (2048 - ik)^2.
  const fans=points.map(()=>[]),rays=[]
  for (const [i,{from,to}] of graph.edges.entries()) {
    for (const [a,b] of [[from,to],[to,from]]) {
      const h=edge(a,b),k=BigInt(2048*bulges[i])*(h%2?-1n:1n)
      const [x,y]=ticks[b].map((v,j)=>v-ticks[a][j])
      const c=2048n**2n-k*k,s=4096n*k
      assert.ok(x || y)
      rays[h]=[c*x+s*y,c*y-s*x]
      fans[a].push(h)
    }
  }
  const labels=[]
  for (const fan of fans) for (const h of fan) {
    const first=Math.min(...fan.filter(j=>det(rays[h],rays[j])===0n))
    labels[h]=(first+1)*(dot(rays[h],rays[first])>0n?1:-1)
  }
  assert.equal(labels.length,topology.halfEdges)
  assert.equal(new Set(labels.map(Math.abs)).size,54)
  for (const [vs] of strands) {
    const closed=vs[0]===vs.at(-1)
    for (let j=closed?0:1;j<vs.length-1;j++) {
      const v=vs[j],prev=j?vs[j-1]:vs.at(-2)
      assert.equal(labels[edge(v,prev)],-labels[edge(v,vs[j+1])])
    }
  }
  const ray=(a,b)=>rays[edge(a,b)]
  // The two clockwise strands touch externally at 10. The two closed
  // rings cross in opposite senses at 2 and 12.
  assert.equal(fans[10].length,4)
  assert.equal(new Set(fans[10].map(h=>Math.abs(labels[h]))).size,1)
  assert.ok(dot(ray(10,8),ray(10,11))<0n)
  assert.ok(det(ray(2,1),ray(2,10))>0n)
  assert.ok(det(ray(12,13),ray(12,18))<0n)
  return {candidate:{points,bulges},labels,rings,edge}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

async function check(raw,original) {
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,labels,rings,edge}=drawing(graph)
  const read=proof=>replaySweep(raw,graph,JSON.parse(JSON.stringify(proof)))
  function replay(image,path) {
    const drift=recoveryDrift(graph,base,image,upper)
    const result={status:'constructed',size:path.length,topology,drift}
    const proof={base,labels,path,bound:null,candidate:image,result}
    assert.deepEqual(read(proof),proof)
    return proof
  }
  for (const [i,path] of rings.entries()) {
    const proof=replay(candidate,path)
    const {mantissa,exponent}=proof.result.drift.upper
    // Certified atomwise displacement, including baseline rounding, below 2/5.
    assert.ok(5n*BigInt(mantissa)<(2n<<BigInt(-exponent)))
    if (i===0) {
      const band=bracketHausdorff(raw,graph,proof)
      assert.deepEqual(replayHausdorff(raw,graph,proof,JSON.parse(JSON.stringify(band))),band)
      assert.ok(4n*BigInt(band.lower.mantissa)>(1n<<BigInt(-band.lower.exponent)))
      assert.ok(10n*BigInt(band.upper.mantissa)<(3n<<BigInt(-band.upper.exponent)))
    }

    // A cyclic shift preserves the vertex ranks but changes half-edge ids.
    // Keep the fresh geometry and drift, then reuse each stale field alone.
    if (original) {
      assert.throws(()=>read({...proof,labels:original.labels}),/tangent label mismatch before/)
      assert.throws(()=>read({...proof,path:original.rings[i]}),/broken smooth cycle/)
    }
  }

  function perturb(a,b,step) {
    const damaged=structuredClone(candidate),i=edge(a,b)>>1
    const value=Float64Array.of(damaged.bulges[i])
    new BigUint64Array(value.buffer)[0]+=step
    damaged.bulges[i]=value[0]
    return damaged
  }

  // One step towards zero breaks tangency but retains the embedding.
  for (const [a,b] of [[10,8],[2,1],[12,18]]) {
    const damaged=perturb(a,b,-1n)
    assert.deepEqual(auditRoundedEmbedding(graph,damaged).topology,topology)
    assert.throws(()=>replay(damaged,rings[0]),/tangent label mismatch after/)
  }
  // The other neighbor of the bulge at 10 creates a second intersection.
  assert.throws(()=>auditRoundedEmbedding(graph,perturb(10,8,1n)),error=>{
    assert.equal(error.message,'rounded non-vertex contact')
    assert.deepEqual(new Set(error.witness.edges),new Set([edge(10,8)>>1,edge(10,2)>>1]))
    return true
  })
  return {labels,rings}
}

test(`${id} transverse rings and tangent at 10, original and cyclic shift`,async()=>{
  const original=await check(rows)
  await check([...rows.slice(5),...rows.slice(0,5)],original)
})

test(`${id} transverse rings and tangent at 10, reversed`,async()=>{
  await check(rows.toReversed().map(flip))
})
