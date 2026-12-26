import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {originalLabels} from './algebraic-audit-tangent-labels.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {fiveArc as strands} from './algebraic-audit-sweep-specimens.mjs'

const id='angle/random/198'
const {raw:rows}=Array.from(mixedAngleCases(199)).find(c=>c.id===id)
const topology={vertices:40,edges:51,halfEdges:102,walks:13,faces:13,components:1}

const origin=[2**27,0],unit=2**-26
const json=x=>JSON.parse(JSON.stringify(x))

const mul=([x,y],[u,v])=>[x*u-y*v,x*v+y*u]
const abs=x=>x<0n?-x:x
function primitive([x,y]) {
  let a=abs(x),b=abs(y)
  while (b) [a,b]=[b,a%b]
  assert.ok(a)
  return [x/a,y/a]
}
function turn(k) {
  const z=[512n,BigInt(k)]
  return mul(z,z)
}

function construct(graph) {
  const offsets=[],bulges=[],paths=[]
  offsets[9]=[-12029614301251n,-9115424185305n]
  for (const [ids,ks,first,weights] of strands) {
    const local=[[0n,0n]],path=[]
    let d=first.map(BigInt)
    assert.equal(ks.length,ids.length-1)
    assert.equal(weights.length,ks.length)
    for (const [i,k] of ks.entries()) {
      // Chord directions differ by the sum of adjacent half turns.
      if (i) d=primitive(mul(mul(d,turn(ks[i-1])),turn(k)))
      assert.ok(Number.isSafeInteger(weights[i]) && weights[i]>0)
      local.push(local[i].map((v,r)=>v+d[r]*BigInt(weights[i])))

      const a=ids[i],b=ids[i+1]
      const matches=graph.edges.flatMap(({from,to},index)=>{
        if (from===a && to===b) return [2*index]
        if (from===b && to===a) return [2*index+1]
        return []
      })
      assert.equal(matches.length,1)
      const [h]=matches
      assert.equal(bulges[h>>1],undefined)
      bulges[h>>1]=(h%2?-k:k)/512 || 0
      path.push(h)
    }
    const anchor=ids.findIndex(v=>offsets[v])
    assert.ok(anchor>=0)
    const shift=offsets[ids[anchor]].map((x,r)=>x-local[anchor][r])
    for (const [i,v] of ids.entries()) {
      const point=local[i].map((x,r)=>x+shift[r])
      if (offsets[v]) assert.deepEqual(offsets[v],point)
      offsets[v]=point
    }
    paths.push(path)
  }
  assert.equal(Object.keys(offsets).length,topology.vertices)
  assert.equal(Object.keys(bulges).length,topology.edges)
  for (const r of [0,1]) {
    const axis=offsets.map(p=>Number(p[r]))
    assert.ok(Math.max(...axis)-Math.min(...axis)<2**45)
  }
  // Stay below 2^27 where adjacent x ticks still differ by 2^-26.
  const points=offsets.map(pair=>pair.map((x,r)=>{
    assert.ok(abs(x)<2n**45n)
    if (r===0) assert.ok(x<0n)
    const world=origin[r]+Number(x)*unit
    assert.equal(BigInt((world-origin[r])/unit),x)
    return world
  }))
  return {candidate:{points,bulges},paths}
}

// Independently reconstruct every signed tangent class from the actual
// world coordinates. A ray is the chord rotated by -2 atan(bulge).
function checkRays({edges},{points,bulges},labels) {
  assert.equal(labels.length,topology.halfEdges)
  const fans=points.map(()=>[])
  for (const [i,{from,to}] of edges.entries()) for (const s of [1,-1]) {
    const [a,b]=s>0?[from,to]:[to,from]
    const chord=points[b].map((x,r)=>BigInt((x-points[a][r])/unit))
    const ray=primitive(mul(chord,turn(-s*bulges[i]*512)))
    fans[a].push({h:2*i+Number(s<0),ray})
  }
  const actual=[]
  for (const fan of fans) for (const {h,ray:[x,y]} of fan) {
    const ref=fan.find(({ray:[u,v]})=>x*v===y*u)
    const [u,v]=ref.ray
    actual[h]=(ref.h+1)*(x*u+y*v>0n?1:-1)
  }
  assert.deepEqual(actual,labels)
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

for (const reverse of [false,true]) test('angle/random/198 world-coordinate five-arc closure, reversed '+reverse,async()=>{
  const raw=reverse?rows.toReversed().map(flip):rows
  assert.deepEqual(rows[2].center,[2**27-2,-2,0])
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,paths}=construct(graph)
  const path=paths[0]
  assert.equal(labels[path[0]],labels[paths[3][5]])
  assert.equal(labels[path[4]^1],labels[paths[3][4]^1])
  assert.equal(labels[path[0]],-labels[path[4]^1])
  checkRays(graph,candidate,labels)
  const drift=recoveryDrift(graph,base,candidate,upper)
  const result={status:'constructed',size:5,topology,drift}
  const proof={base,labels,path,bound:null,candidate,result}
  const replay=change=>replaySweep(raw,graph,json({...proof,...change}))
  assert.deepEqual(replay({}),proof)
  const trace=bracketHausdorff(raw,graph,proof)
  assert.deepEqual(replayHausdorff(raw,graph,json(proof),json(trace)),trace)
  assert.ok(BigInt(drift.upper.mantissa)<(386266n<<BigInt(-drift.upper.exponent)))
  assert.ok(BigInt(trace.upper.mantissa)<(282375n<<BigInt(-trace.upper.exponent)))

  const forged={...trace,upper:{mantissa:'1',exponent:0}}
  assert.throws(()=>replayHausdorff(raw,graph,json(proof),json(forged)),assert.AssertionError)

  // Alter one ULP in a source center and then in the tangent arc 9 -> 27.
  const shifted=structuredClone(raw)
  shifted[reverse?rows.length-1:0].center[0]+=2**-25
  assert.throws(()=>replaySweep(shifted,graph,json(proof)),/circle source mismatch/)
  const bent=structuredClone(candidate),i=paths[3][5]>>1
  const value=Float64Array.of(bent.bulges[i])
  new BigUint64Array(value.buffer)[0]++
  bent.bulges[i]=value[0]
  assert.throws(()=>replay({candidate:bent}),/tangent label mismatch after/)
})
