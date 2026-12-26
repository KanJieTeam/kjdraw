// Optional second pass for unresolved odd smooth circuits. A specimen
// supplies a placement, never a verdict. The lookup uses directed edge
// incidence, not fixture ids. Every reused placement must pass the same
// exact ray, intersection, face and distance checks as a fresh image.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {specimens} from './algebraic-audit-sweep-specimens.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {saturate} from './algebraic-audit-recovery.mjs'
import {failure} from './algebraic-audit-recovery-search.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {projectedLabels} from './algebraic-audit-tangent-labels.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'

function primitive([x,y]) {
  let a=x<0n?-x:x,b=y<0n?-y:y
  while (b) [a,b]=[b,a%b]
  assert.ok(a,'zero chord direction')
  return [x/a,y/a]
}

// The successive chord direction is obtained by rotating through
// 2 atan(p/q) + 2 atan(r/q). The real and imaginary parts below
// represent ((q+ip)(q+ir))^2. The backward recurrence conjugates it.
function chords(q,ks,anchor,index) {
  const d=[]
  d[index]=anchor.map(BigInt)
  assert.deepEqual(primitive(d[index]),d[index])
  for (const s of [-1,1]) for (let j=index+s;j>=0 && j<ks.length;j+=s) {
    const p=BigInt(s*ks[j-s]),r=BigInt(s*ks[j])
    const a=q*q-p*r,b=q*(p+r),u=a*a-b*b,v=2n*a*b
    const [x,y]=d[j-s]
    d[j]=primitive([x*u-y*v,x*v+y*u])
  }
  return d
}

function compile({name,strands,q,bits,roots,grid,offset=[0n,0n],stride=1n}) {
  const edges=[],links=[]
  for (const [vs,ks,anchor,weights,index=0] of strands) {
    assert.equal(vs.length,ks.length+1)
    const d=grid?null:chords(BigInt(q),ks,anchor,index)
    for (const [i,k] of ks.entries()) {
      const a=vs[i],b=vs[i+1]
      assert.ok(a!==b && Number.isSafeInteger(k))
      edges.push([a,b,k/q])
      if (!grid) {
        assert.ok(Number.isSafeInteger(weights[i]) && weights[i]>0)
        const [x,y]=d[i].map(v=>v*BigInt(weights[i]))
        links[a]??=[]
        links[b]??=[]
        links[a].push([b,x,y])
        links[b].push([a,-x,-y])
      }
    }
  }
  const coords=grid?grid.map(p=>p.map(BigInt)):[]
  if (!grid) {
    const todo=new Set()
    for (const [i,x,y] of roots) {
      coords[i]=[x,y]
      todo.add(i)
    }
    for (const i of todo) for (const [j,x,y] of links[i]) {
      const p=[coords[i][0]+x,coords[i][1]+y]
      if (coords[j]) assert.deepEqual(coords[j],p,'inconsistent integer closure')
      else { coords[j]=p; todo.add(j) }
    }
    assert.equal(todo.size,links.length)
  }
  const points=Array.from(coords,p=>p.map((x,j)=>{
    const n=x*stride+offset[j],value=Number(n)*2**-bits
    assert.equal(BigInt(value*2**bits),n,'lossy specimen placement')
    return value
  }))
  return {name,points,edges}
}

const library=specimens.map(compile)

// For parallel edges a pair of endpoint ranks need not identify an
// atom. Enumerate all bijections compatible with the directed turn.
// The finite library bounds each bucket to at most two edges.
function* assignments(graph,turns,plan) {
  if (graph.points.length!==plan.points.length || graph.edges.length!==plan.edges.length) return
  const choices=plan.edges.map(([a,b,k])=>graph.edges.flatMap(({from,to},j)=>{
    const s=Math.sign(turns[j])
    if (from===a && to===b && s===Math.sign(k)) return [2*j]
    if (from===b && to===a && -s===Math.sign(k)) return [2*j+1]
    return []
  }))
  if (choices.some(row=>!row.length || row.length>2)) return
  const selected=[],used=new Set()
  function* extend(i) {
    if (i===choices.length) { yield selected.slice(); return }
    for (const h of choices[i]) {
      const j=h>>1
      if (used.has(j)) continue
      selected[i]=h
      used.add(j)
      yield* extend(i+1)
      used.delete(j)
    }
  }
  yield* extend(0)
}

// Direct reconstruction from the supplied map, independent of search.
// A reused edge would silently overwrite a bulge without the bijection.
function decode(graph,plan,map) {
  assert.ok(plan,'unknown specimen')
  assert.ok(Array.isArray(map) && map.length===plan.edges.length &&
    map.length===graph.edges.length && graph.points.length===plan.points.length,'specimen size')
  const bulges=[]
  for (const [i,[a,b,k]] of plan.edges.entries()) {
    const h=map[i]
    assert.ok(Number.isSafeInteger(h) && h>=0 && h<2*map.length,'invalid half-edge')
    const j=h>>1,{from,to}=graph.edges[j]
    assert.ok(bulges[j]===undefined,'reused specimen edge')
    assert.ok(h%2?from===b && to===a:from===a && to===b,'wrong specimen incidence')
    bulges[j]=h%2?-k||0:k
  }
  return {points:plan.points.map(p=>p.slice()),bulges}
}

export function replaySupplement(raw,graph,record,options) {
  const {name,map,proof,interval}=record
  assert.deepEqual(record,{name,map,proof,interval})
  const plan=library.find(p=>p.name===name)
  const candidate=decode(graph,plan,map)
  assert.deepEqual(proof.candidate,candidate,'specimen image mismatch')
  assert.equal(proof.result.status,'constructed')
  // This replays the entire sweep proof before checking both distances.
  replayHausdorff(raw,graph,proof,interval,options)
  return record
}

export function supplementSweep(raw,graph,initial,options) {
  if (initial?.result?.status!=='unresolved') return null
  replaySweep(raw,graph,initial,options)
  const {base,labels,path}=initial
  const turns=saturate(raw,graph,base)
  for (const plan of library) for (const map of assignments(graph,turns,plan)) {
    const candidate=decode(graph,plan,map)
    if (!same(projectedLabels(graph,candidate),labels)) continue
    let topology
    try { topology=auditRoundedEmbedding(graph,candidate).topology }
    catch (e) { failure(e); continue }
    const network=auditNetwork(raw,graph,options)
    const prior=verifyRecoveryBase(raw,graph,network,base)
    const drift=recoveryDrift(graph,base,candidate,prior.upper)
    const result={status:'constructed',size:path.length,topology,drift}
    const proof={base,labels,path,bound:null,candidate,result}
    const interval=bracketHausdorff(raw,graph,proof,options)
    return {name:plan.name,map,proof,interval}
  }
  return null
}

// The ordered request list comes from the verified automatic pass.
// A null record makes no feasibility claim. Retain it so a missing
// candidate cannot disappear from the counts or the digest.
function summarize(records) {
  const hash=createHash('sha256')
  let constructed=0,edges=0
  for (const row of records) {
    hash.update(JSON.stringify(row)+'\n')
    if (!row.record) continue
    constructed++
    edges+=row.record.proof.result.topology.edges
  }
  return {constructed,unresolved:records.length-constructed,edges,
    sha256:hash.digest('hex'),records}
}

function distinct(cases) {
  const keys=cases.map(({suite,id})=>{
    assert.ok(typeof suite==='string' && typeof id==='string','invalid supplement key')
    return JSON.stringify([suite,id])
  })
  assert.equal(new Set(keys).size,cases.length,'duplicate supplement key')
}

export function collectSupplements(cases) {
  distinct(cases)
  const records=cases.map(({suite,id,raw,graph,closed,initial})=>{
    assert.equal(initial?.result?.status,'unresolved','unexpected automatic outcome')
    const record=supplementSweep(raw,graph,initial,{closed})
    return {suite,id,record}
  })
  return summarize(records)
}

// This reader needs the requested graphs and their original inputs.
// It never runs auditSweep or enumerates possible edge assignments.
export function replaySupplements(cases,bundle) {
  distinct(cases)
  assert.ok(Array.isArray(bundle.records) && bundle.records.length===cases.length,
    'incomplete supplement list')
  for (const [i,{suite,id,raw,graph,closed}] of cases.entries()) {
    const row=bundle.records[i]
    assert.equal(row.suite,suite,'supplement suite mismatch')
    assert.equal(row.id,id,'supplement id mismatch')
    const {record}=row
    assert.deepEqual(row,{suite,id,record})
    if (record!==null) replaySupplement(raw,graph,record,{closed})
  }
  assert.deepEqual(bundle,summarize(bundle.records),'supplement summary mismatch')
  return bundle
}
