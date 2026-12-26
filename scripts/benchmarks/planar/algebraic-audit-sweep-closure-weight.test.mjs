import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Exact vertex ranks in the original source order. The two rays from 2
// cut the open arc before the rim. Only the second cuts that arc again.
const rim=[13,17,16,15,14,12,11,9,4,0,10,13]
const chain=[8,5,3,4,6,7,16,19,20]
const lines=[[1,5,8,22],[2,6,14,24],[2,7,15,19,23]]
const isolated=[18,21],lower=[0,10,13,17]
const sources=[rim.slice(0,-1),[11,9],lower,lines[0],lines[1],[10,0,4,9,11,12],
  isolated,lower,lines[2],chain,lower]
const topology={vertices:25,edges:30,halfEdges:60,walks:9,faces:8,components:2}
const shells=[[13,17,16,7,2,6,4,0,10],[16,15,7],[15,16,19],[15,14,6,7],
  [14,12,11,9,4,6],[5,8],[6,2,7]]
const exterior=[[17,13,10,0,4,3,5,1,5,8,22,8,5,3,4,9,11,12,14,24,14,15,19,20,19,23,19,16],
  isolated]
const rotate=(row,i)=>row.slice(i).concat(row.slice(0,i))
const key=row=>row.map((_,i)=>rotate(row,i).join()).sort()[0]
const sub=([x,y],[u,v])=>[x-u,y-v]
const det=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v

// Lift binary64 coordinates and bulges before subtracting or multiplying.
const q=1n<<1074n
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}

function routes({edges,points,walks,faces},{labels,path}) {
  assert.equal(points.length,topology.vertices)
  assert.equal(edges.length,topology.edges)
  const edge=(a,b)=>edges.findIndex(e=>e.from===a && e.to===b)
  const route=row=>row.slice(1).map((v,i)=>edge(row[i],v))
  const strands=[rim,chain,isolated,...lines].map(route)
  assert.deepEqual(strands.flat().sort((a,b)=>a-b),[...edges.keys()])
  const uses=edges.map(()=>[])
  for (const [source,row] of sources.entries()) {
    const reverse=source===5
    for (const i of route(reverse?row.toReversed():row)) uses[i].push({source,reverse})
  }
  assert.deepEqual(edges.map(e=>e.uses.map(({source,reverse})=>({source,reverse}))),uses)
  const loop=strands[0].map(i=>2*i)
  assert.deepEqual(path,rotate(loop,loop.indexOf(path[0])))
  const expected=Array.from({length:topology.halfEdges},(_,h)=>h+1)
  for (const [s,row] of strands.entries()) for (const [i,e] of row.entries()) {
    if (s && !i) continue
    const h=2*row.at(i-1)+1,k=2*e
    expected[Math.max(h,k)]=-Math.min(h,k)-1
  }
  assert.deepEqual(labels,expected)
  assert.equal(walks.length,topology.walks)
  assert.deepEqual(walks.flat().sort((a,b)=>a-b),[...expected.keys()])
  const at=h=>edges[h>>1][h%2?'to':'from']
  const boundary=i=>key(walks[i].map(at))
  const inside=[],outside=[]
  for (const {shell,holes} of faces) {
    if (shell===null) outside.push(...holes.map(boundary))
    else {
      assert.deepEqual(holes,[])
      inside.push(boundary(shell))
    }
  }
  assert.equal(faces.length,topology.faces)
  assert.deepEqual(inside.sort(),shells.map(key).sort())
  assert.deepEqual(outside.sort(),exterior.map(key).sort())
  return {arcs:strands.slice(0,3).flat(),segments:strands.slice(3).flat(),free:strands[2][0]}
}

function geometry({edges,walks},{candidate:{points,bulges},labels},{arcs,segments}) {
  const xy=points.map(p=>p.map(units))
  assert.equal(xy.length,topology.vertices)
  assert.equal(bulges.length,topology.edges)
  assert.equal(new Set(xy.map(p=>p.join())).size,topology.vertices)
  // Strictly increasing projections on the original directed chord rule
  // out both backtracking and swapping consecutive intersections.
  for (const [a,...rest] of lines) {
    const d=sub(xy[rest.at(-1)],xy[a])
    let last=0n
    for (const v of rest) {
      const t=sub(xy[v],xy[a])
      assert.equal(det(d,t),0n,'bent line')
      assert.ok(dot(d,t)>last,'line crossing order')
      last=dot(d,t)
    }
  }
  // The first line is disjoint from both rays. The rays themselves
  // share just their origin, since their tangents there are distinct.
  function separates(row,other) {
    const a=xy[row[0]],d=sub(xy[row.at(-1)],a)
    return det(d,sub(xy[other[0]],a))*det(d,sub(xy[other.at(-1)],a))>0n
  }
  for (const row of lines.slice(1))
    assert.ok(separates(lines[0],row) || separates(row,lines[0]))
  const rays=[],fans=xy.map(()=>[])
  const atoms=edges.map(({from,to},i)=>{
    const a=xy[from],b=xy[to],d=sub(b,a),p=units(bulges[i])
    assert.ok(arcs.includes(i)?p>0n:p===0n)
    const [x,y]=d,c=q*q-p*p,s=2n*p*q
    rays[2*i]=[c*x+s*y,c*y-s*x]
    rays[2*i+1]=[-c*x+s*y,-c*y-s*x]
    fans[from].push(2*i)
    fans[to].push(2*i+1)
    return {a,b,d,c,s}
  })
  for (const fan of fans) for (const h of fan) for (const k of fan) if (h<k) {
    const opposite=labels[h]===-labels[k]
    assert.equal(det(rays[h],rays[k])===0n,opposite,'tangent class')
    if (opposite) assert.ok(dot(rays[h],rays[k])<0n)
  }
  // In a left-face walk the incoming twin is the next CCW ray. Include
  // the three-way junction at 8 where a line and arc bound a digon.
  const half=([x,y])=>Number(y<0n || y===0n && x<0n)
  for (const fan of fans) fan.sort((h,k)=>
    half(rays[h])-half(rays[k]) || sign(det(rays[k],rays[h])))
  for (const walk of walks) for (const [i,h] of walk.entries()) {
    const k=walk.at(i-1)^1,v=edges[h>>1][h%2?'to':'from']
    const fan=fans[v]
    assert.ok(fans[v].includes(k))
    assert.equal(fan[(fan.indexOf(h)+1)%fan.length],k)
    if (fan.length===4) assert.ok(det(rays[h],rays[k])>0n)
  }
  const missing=[]
  for (const i of segments) for (const j of arcs) {
    const line=atoms[i],arc=atoms[j]
    const shared=[line.a,line.b].filter(p=>p===arc.a || p===arc.b).length
    const count=intersections(line,arc)
    assert.ok(count>=shared)
    if (count>shared) {
      assert.equal(count,1)
      assert.ok(det(line.d,sub(arc.a,line.a))*det(line.d,sub(arc.b,line.a))<0n)
      missing.push([i,j])
    }
  }
  return missing
}

// Sign of x+y sqrt(r), with no floating-point root approximation.
const sign=x=>x<0n?-1:x>0n?1:0
function radical(x,y,r) {
  if (!r || !y) return sign(x)
  if (!x || sign(x)===sign(y)) return sign(y)
  return sign(x)*sign(x*x-y*y*r)
}

// Substitute the segment P+tV in the circle equation. Filter each real
// root by 0 <= t <= 1 and the right side of the directed CCW arc chord.
function intersections({a:P,d:V},{a,b,d,c,s}) {
  const u=sub(P,a),v=sub(P,b),h=det(d,u),k=det(d,V)
  const A=s*dot(V,V),B=s*(dot(V,u)+dot(V,v))-c*k,C=s*dot(u,v)-c*h
  const r=B*B-4n*A*C
  if (r<0n) return 0
  return (r?[1n,-1n]:[0n]).filter(t=>radical(-B,t,r)>=0 &&
    radical(-B-2n*A,t,r)<=0 && radical(2n*A*h-B*k,t*k,r)<=0).length
}

test('angle/random/334 weighted closure preserves both crossing orders and every line split',async()=>{
  const {id,raw}=Array.from(mixedAngleCases(335))[334]
  assert.equal(id,'angle/random/334')
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const proof=auditSweep(raw,graph)
  const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
  const spec=routes(graph,proof)
  assert.equal(proof.result.status,'constructed')
  assert.equal(proof.result.size,11)
  assert.deepEqual(proof.result.topology,topology)
  assert.deepEqual(geometry(graph,proof,spec),[])
  assert.deepEqual(replay(proof),proof)

  for (const [a,b] of [[6,14],[7,15],[15,19]]) {
    // Swap two crossings without changing the set of collinear points.
    const swapped=structuredClone(proof),xy=swapped.candidate.points
    const saved=xy[a]
    xy[a]=xy[b]
    xy[b]=saved
    assert.throws(()=>geometry(graph,swapped,spec),/line crossing order/)
    assert.throws(()=>replay(swapped),/tangent label mismatch after/)

    // Move only the isolated arc across the open line atom. The order,
    // all existing tangent classes and all local rotations still agree.
    const crossed=structuredClone(proof),p=crossed.candidate.points
    const [dx,dy]=sub(p[b],p[a]),normal=[-dy,dx]
    for (const [v,s] of [[18,-1],[21,1]])
      p[v]=p[a].map((x,i)=>(x+p[b][i])/2+s*normal[i]/1024)
    crossed.candidate.bulges[spec.free]=0.25
    const line=graph.edges.findIndex(e=>e.from===a && e.to===b)
    assert.deepEqual(geometry(graph,crossed,spec),[[line,spec.free]])
    assert.throws(()=>replay(crossed),error=>{
      assert.equal(error.message,'rounded non-vertex contact')
      assert.deepEqual(new Set(error.witness.edges),new Set([line,spec.free]))
      return true
    })
  }
})
