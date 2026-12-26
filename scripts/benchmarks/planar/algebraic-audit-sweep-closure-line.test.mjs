import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {failure} from './algebraic-audit-recovery-search.mjs'
import {closureImages} from './algebraic-audit-sweep-forest.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Exact input vertex ranks. List each circular strand CCW. The first
// line has a chord between its second and third vertices in every case.
const cases=[
  {id:48,ring:[0,7,14,16,20,17,13,3,2],lines:[[5,6,11,14,18],[0,4,8]],
    arcs:[[9,1,2,4,6,11,15,17,21,10],[12,15,16,22],[19,23]],
    topology:{vertices:24,edges:28,halfEdges:56,walks:8,faces:7,components:2}},
  {id:413,ring:[5,6,7,8,9,17,18,20,15,14,11],lines:[[0,2,3,8,10,18,21]],
    arcs:[[1,2,3,7,11,12],[13,10,9,4,19,17,16],[22,23]],
    topology:{vertices:24,edges:29,halfEdges:58,walks:9,faces:8,components:2}},
  {id:415,ring:[0,9,17,19,18,16,13],lines:[[0,3,5,12,15]],
    arcs:[[20,17,9,8,10],[6,5,3,2,4,7],[1,4,12,14,13,11]],
    topology:{vertices:21,edges:25,halfEdges:50,walks:6,faces:6,components:1}}
]
const inputs=new Map(Array.from(mixedAngleCases(416),({id,raw})=>[id,raw]))

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  return {...a,clockwise:!a.clockwise,startAngle:a.endAngle,endAngle:a.startAngle}
}

function signature(raw,{edges,walks,faces},{ring,arcs,lines}) {
  const at=h=>edges[h>>1][h%2?'to':'from']
  function sourceTurn({source,reverse}) {
    const a=raw[source],s=Array.isArray(a)?Math.sign(a[2]):a.clockwise?-1:1
    return (reverse?-s:s)||0
  }
  const turns=edges.map(({uses})=>{
    const signs=uses.map(sourceTurn)
    assert.ok(signs.length && signs.every(s=>s===signs[0]))
    return signs[0]
  })
  const labels=Array.from({length:2*edges.length},(_,i)=>i+1),seen=new Set()
  function join(h,j) {
    labels[Math.max(h,j)]=-(Math.min(h,j)+1)
  }
  function strand(vertices,turn) {
    const path=[]
    for (const [i,b] of vertices.slice(1).entries()) {
      const a=vertices[i]
      const ids=edges.flatMap(({from,to},j)=>from===a && to===b && turns[j]===turn?[2*j]:
        from===b && to===a && turns[j]===-turn?[2*j+1]:[])
      assert.equal(ids.length,1)
      const [h]=ids
      assert.ok(!seen.has(h>>1))
      seen.add(h>>1)
      if (i) join(path.at(-1)^1,h)
      path.push(h)
    }
    return path
  }
  const path=strand([...ring,ring[0]],1)
  join(path.at(-1)^1,path[0])
  const curved=arcs.flatMap(v=>strand(v,1))
  const [wire]=lines.map(v=>strand(v,0)),chord=wire[1]
  assert.equal(seen.size,edges.length)
  // The segment face must traverse the CCW arc and return on the
  // straight edge. A second pair of parallel edges in 415 is all arcs.
  const [,a,b]=lines[0]
  const arc=curved.find(h=>at(h)===a && at(h^1)===b || at(h)===b && at(h^1)===a)
  assert.ok(arc!==undefined)
  const line=at(arc)===a?chord^1:chord
  const shell=walks.findIndex(w=>w.length===2 && w.includes(arc) && w.includes(line))
  assert.ok(shell>=0)
  assert.deepEqual(faces.find(f=>f.shell===shell),{shell,holes:[]})
  // In a left-face walk the twin of the incoming edge is immediately
  // counterclockwise from the outgoing edge.
  const ccw=[]
  for (const w of walks) for (const [i,h] of w.entries()) ccw[h]=w.at(i-1)^1
  return {turns,labels,ccw,path,arc:arc>>1,wire}
}

function ticks(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}

// Derive signed classes directly from outgoing chord tangents on the
// binary64 grid. A bulge p/q rotates the chord by -2 atan(p/q).
function signedRays({edges},{points,bulges}) {
  const xy=points.map(p=>p.map(ticks)),fans=points.map(()=>[]),q=ticks(1)
  const labels=[]
  for (const [i,{from,to}] of edges.entries()) for (const reverse of [0,1]) {
    const [a,b]=reverse?[to,from]:[from,to],h=2*i+reverse
    const dx=xy[b][0]-xy[a][0],dy=xy[b][1]-xy[a][1]
    const p=ticks(bulges[i])*(reverse?-1n:1n),c=q*q-p*p,s=2n*p*q
    const x=c*dx+s*dy,y=c*dy-s*dx
    assert.ok(x || y)
    const prior=fans[a].find(r=>r.x*y===r.y*x)
    labels[h]=prior?(prior.x*x+prior.y*y>0n?1:-1)*(prior.h+1):h+1
    fans[a].push({h,x,y})
  }
  // No two outgoing rays in these fixtures point in the same direction.
  const lower=({x,y})=>Number(y<0n || y===0n && x<0n)
  const ccw=[]
  for (const fan of fans) {
    fan.sort((a,b)=>{
      const det=a.x*b.y-a.y*b.x
      return lower(a)-lower(b) || (det>0n?-1:det<0n?1:0)
    })
    for (const [i,{h}] of fan.entries()) ccw[h]=fan[(i+1)%fan.length].h
  }
  return {labels,ccw}
}

function step(x) {
  const value=Float64Array.of(x)
  new BigUint64Array(value.buffer)[0]++
  return value[0]
}

for (const spec of cases) for (const reverse of [false,true]) {
  const {id,lines,arcs,topology}=spec
  test(`angle/random/${id} line and arc closure${reverse?' (reversed)':''}`,async()=>{
    const rows=inputs.get('angle/random/'+id),raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const {turns,labels,ccw,path,arc,wire}=signature(raw,graph,spec)
    const proof=auditSweep(raw,graph),{base,candidate,result}=proof
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    assert.equal(result.status,'constructed')
    assert.equal(result.size,path.length)
    assert.deepEqual(result.topology,topology)
    assert.deepEqual(proof.labels,labels)
    assert.deepEqual(new Set(proof.path),new Set(path))
    assert.deepEqual(candidate.bulges.map(Math.sign),turns)
    assert.deepEqual(signedRays(graph,candidate),{labels,ccw})
    assert.deepEqual(replay(proof),proof)
    const forged=structuredClone(proof)
    forged.labels[2*arc]*=-1
    assert.throws(()=>replay(forged),/tangent label mismatch before/)
    const miscounted=structuredClone(proof)
    miscounted.result.topology.faces--
    assert.throws(()=>replay(miscounted),/sweep evidence mismatch/)

    const {upper}=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
    function certificate(image) {
      const drift=recoveryDrift(graph,base,image,upper)
      return {...proof,path,candidate:image,result:{...result,drift}}
    }
    // Exercise the raw forest proposals before fitting. Some guesses
    // have extra crossings or a rounded tip that misses its tangent.
    let witness
    for (const image of closureImages(graph,base,turns,labels,[path])) {
      const rays=signedRays(graph,image)
      if (rays.labels.some((v,i)=>v!==labels[i]) || rays.ccw.some((v,i)=>v!==ccw[i])) continue
      try { auditRoundedEmbedding(graph,image) } catch (error) {
        failure(error)
        continue
      }
      witness=certificate(image)
      break
    }
    assert.ok(witness,'no replayable forest closure')
    assert.deepEqual(replay(witness),witness)

    // One ULP on either strand keeps the embedding but breaks a join.
    const tip=lines[0].at(-1),pivot=lines[0].at(-2)
    const bent=structuredClone(candidate),curved=structuredClone(candidate)
    const axis=bent.points[tip][0]===bent.points[pivot][0]?0:1
    bent.points[tip][axis]=step(bent.points[tip][axis])
    curved.bulges[arc]=step(curved.bulges[arc])
    for (const image of [bent,curved]) {
      assert.deepEqual(auditRoundedEmbedding(graph,image).topology,topology)
      const rays=signedRays(graph,image)
      assert.deepEqual(rays.ccw,ccw)
      assert.notDeepEqual(rays.labels,labels)
      assert.throws(()=>replay(certificate(image)),/tangent label mismatch after/)
    }

    // Preserve every signed class. Pierce the shared chord with the
    // isolated arc, or extend the last line atom through the rim in 415.
    const crossed=structuredClone(candidate),p=crossed.points
    if (id===415) p[tip]=p[pivot].map((v,i)=>v+256*(p[tip][i]-v))
    else {
      const [,a,b]=lines[0],[u,v]=arcs.at(-1)
      const [dx,dy]=p[b].map((x,i)=>x-p[a][i])
      for (const [j,s] of [[u,-1],[v,1]])
        p[j]=p[a].map((x,i)=>(x+p[b][i])/2+s*[-dy,dx][i]/8)
    }
    assert.deepEqual(signedRays(graph,crossed),{labels,ccw})
    assert.throws(()=>replay(certificate(crossed)),error=>{
      assert.equal(error.message,'rounded non-vertex contact')
      const hit=error.witness.edges
      if (id===415) assert.ok(hit.includes(wire.at(-1)>>1))
      else {
        const [u,v]=arcs.at(-1)
        assert.ok(hit.some(i=>[u,v].includes(graph.edges[i].from)))
      }
      return true
    })
  })
}
