// A world-coordinate binary64 witness for the unmodified angle/random/139.
// The offline integer search permuted the 17 turns to shorten the primitive
// chords near 14, 17 and 19, then solved the bounded walks simultaneously.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {originalLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {lens as strands} from './algebraic-audit-sweep-specimens.mjs'

const {raw:rows}=Array.from(mixedAngleCases(140)).find(c=>c.id==='angle/random/139')
const topology={vertices:36,edges:44,halfEdges:88,walks:10,faces:10,components:1}
const origin=[2**27,2**23]
const unit=2**-26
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
  const z=[2048n,BigInt(k)]
  return mul(z,z)
}

function construct(graph,reverse) {
  const offsets=[],bulges=[],paths=[]
  offsets[25]=[-19956628n,253331314n]
  for (const [j,[ids,ks,first,weights]] of strands.entries()) {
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
      const matches=graph.edges.flatMap(({from,to,uses},index)=>{
        if (a===20 && b===26) {
          const source=j===0?3:9
          const id=reverse?rows.length-1-source:source
          if (!uses.some(u=>u.source===id)) return []
        }
        if (from===a && to===b) return [2*index]
        if (from===b && to===a) return [2*index+1]
        return []
      })
      assert.equal(matches.length,1)
      const [h]=matches
      assert.equal(bulges[h>>1],undefined)
      bulges[h>>1]=(h%2?-k:k)/2048 || 0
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
  // The x grid doubles in spacing at 2^27. On its high side we selected
  // even offsets. Check the exact inverse after the world translation.
  const points=offsets.map(pair=>pair.map((x,r)=>{
    assert.ok(abs(x)<2n**30n)
    if (r===0 && x>=0n) assert.equal(x%2n,0n)
    const world=origin[r]+Number(x)*unit
    assert.equal(BigInt((world-origin[r])/unit),x)
    return world
  }))
  return {candidate:{points,bulges},paths}
}

// Match each directed use to the synthetic source that generated it.
// The four overlapping source spans have distinct cuts on the same rim.
function checkSources({edges},paths,reverse) {
  const [rim,line,...rest]=paths
  const spans=[
    rim.slice(0,7),rim.slice(6,10),line,rim.slice(6,15),
    rim.slice(13).concat(rim.slice(0,6)),...rest
  ]
  assert.equal(spans.length,rows.length)
  for (const [j,path] of spans.entries()) {
    const id=reverse?rows.length-1-j:j
    const used=edges.flatMap((e,i)=>e.uses.filter(u=>u.source===id)
      .map(u=>2*i+Number(u.reverse)))
    const expected=reverse?path.map(h=>h^1):path
    assert.deepEqual(used.sort((a,b)=>a-b),expected.toSorted((a,b)=>a-b))
  }
}

// Independently reconstruct every signed tangent class from the actual
// world coordinates. A ray is the chord rotated by -2 atan(bulge).
function checkRays({edges},{points,bulges},labels) {
  assert.equal(labels.length,topology.halfEdges)
  const fans=points.map(()=>[])
  for (const [i,{from,to}] of edges.entries()) for (const s of [1,-1]) {
    const [a,b]=s>0?[from,to]:[to,from]
    const chord=points[b].map((x,r)=>BigInt((x-points[a][r])/unit))
    const ray=primitive(mul(chord,turn(-s*bulges[i]*2048)))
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
  return {...a,clockwise:!a.clockwise,startAngle:a.endAngle,endAngle:a.startAngle}
}

for (const reverse of [false,true]) test('angle/random/139 world-coordinate 17-arc closure, reversed '+reverse,async()=>{
  const raw=reverse?rows.toReversed().map(flip):rows
  assert.deepEqual(rows[0].center,[...origin,0])
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,paths}=construct(graph,reverse)
  const path=paths[0]
  checkSources(graph,paths,reverse)
  checkRays(graph,candidate,labels)
  const drift=recoveryDrift(graph,base,candidate,upper)
  const result={status:'constructed',size:17,topology,drift}
  const proof={base,labels,path,bound:null,candidate,result}
  const replay=change=>replaySweep(raw,graph,json({...proof,...change}))
  assert.deepEqual(replay({}),proof)
  const trace=bracketHausdorff(raw,graph,proof)
  assert.deepEqual(replayHausdorff(raw,graph,json(proof),json(trace)),trace)
  assert.ok(BigInt(drift.upper.mantissa)*2n < (25n<<BigInt(-drift.upper.exponent)))
  assert.ok(BigInt(trace.upper.mantissa)*1000n < (9228n<<BigInt(-trace.upper.exponent)))

  // A smaller claimed bound must have its own certificate.
  const forged={...trace,upper:{mantissa:'9',exponent:0}}
  assert.throws(()=>replayHausdorff(raw,graph,json(proof),json(forged)),assert.AssertionError)

  // Changing the source center by one ULP must invalidate the proof.
  const shifted=structuredClone(raw)
  shifted[reverse?rows.length-1:0].center[0]+=2**-25
  assert.throws(()=>replaySweep(shifted,graph,json(proof)),/circle source mismatch/)

  // Keep the same endpoints but substitute the other arc of the lens.
  assert.throws(()=>replay({path:path.with(11,paths[6][1])}),/broken smooth cycle/)
  const bent=structuredClone(candidate),i=paths[2][2]>>1
  const value=Float64Array.of(bent.bulges[i])
  new BigUint64Array(value.buffer)[0]++
  bent.bulges[i]=value[0]
  assert.throws(()=>replay({candidate:bent}),/tangent label mismatch after/)

  // Shorten 15 -> 16 along its chord and move 35 with 15. This leaves
  // every tangent intact, but 35 -> 15 now intersects 16 -> 23.
  const crossed=structuredClone(candidate)
  for (const v of [15,35]) for (const [r,x] of [15487,15841].entries())
    crossed.points[v][r]-=7000*x*unit
  checkRays(graph,crossed,labels)
  assert.throws(()=>replay({candidate:crossed}),error=>{
    assert.match(error.message,/rounded non-vertex contact/)
    const expected=[paths[1][1]>>1,paths[2][0]>>1]
    assert.deepEqual(new Set(error.witness.edges),new Set(expected))
    return true
  })
})
