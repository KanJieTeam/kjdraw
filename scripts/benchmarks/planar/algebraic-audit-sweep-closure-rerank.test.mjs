import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const id='angle/random/447'
const {raw:rows}=Array.from(mixedAngleCases(448)).find(c=>c.id===id)
const topology={vertices:34,edges:43,halfEdges:86,walks:13,faces:12,components:2}

// CCW strands by exact vertex rank and original source indices. Sources
// 0 and 1 coincide. The two lenses share chords 18-20 and 13-15.
const strands=[
  [[5],[18,19,31,33,20,18]],
  [[0,1],[28,19,7,12,14,23,25,27,31]],
  [[2],[30,29,27,21,14,11,10,5,9,26]],
  [[3],[18,20,8]],
  [[4],[22,23,21,12,11,13,15,17]],
  [[6],[3,6,4]],
  [[7],[1,0,9,16,15,13,10,2]],
  [[8],[24,25,29,32]]
]
const shells=[
  [28,19,31,33,20,18,19],[19,7,12,21,27,31],[12,14,21],[14,12,11],
  [14,23,21],[23,25,24,25,27,21],[27,25,29],[11,10,13],[10,5,9,16,15,13],
  [18,20],[13,15]
]
const exterior=[
  [7,19,18,20,8,20,33,31,27,29,32,29,30,29,25,23,22,23,14,11,13,15,17,15,
    16,9,26,9,0,1,0,9,5,10,2,10,11,12],
  [3,6,4,6]
]
function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}
function cycle(row) {
  const i=row.indexOf(Math.min(...row))
  return row.slice(i).concat(row.slice(0,i)).join()
}

function fixture(raw,reverse,{edges,walks,faces}) {
  const at=h=>edges[h>>1][h%2?'to':'from']
  const turns=edges.map(({uses})=>{
    const signs=uses.map(({source,reverse})=>{
      const a=raw[source],s=Array.isArray(a)?Math.sign(a[2]):a.clockwise?-1:1
      return reverse?-s:s
    })
    assert.ok(signs.length && signs.every(s=>s===signs[0]))
    return signs[0]
  })
  const labels=Array.from({length:topology.halfEdges},(_,h)=>h+1)
  const used=new Set()
  const routes=strands.map(([sources,row])=>{
    const route=row.slice(1).map((v,i)=>{
      const hits=turns.map((s,j)=>2*j+Number(s<0)).filter(h=>at(h)===row[i] && at(h^1)===v)
      assert.equal(hits.length,1)
      const [h]=hits
      assert.ok(!used.has(h>>1))
      used.add(h>>1)
      assert.deepEqual(edges[h>>1].uses.map(({source})=>reverse?raw.length-1-source:source)
        .sort((a,b)=>a-b),sources)
      return h
    })
    for (const [i,h] of route.entries()) {
      if (!i && row[0]!==row.at(-1)) continue
      const t=route.at(i-1)^1
      labels[Math.max(h,t)]=-Math.min(h,t)-1
    }
    return route
  })
  assert.equal(used.size,topology.edges)
  assert.equal(edges.length,topology.edges)
  assert.equal(walks.length,topology.walks)
  assert.equal(faces.length,topology.faces)
  assert.deepEqual(walks.flat().sort((a,b)=>a-b),labels.map((_,i)=>i))
  const inside=[],outside=[],ccw=[]
  for (const {shell,holes} of faces) {
    if (shell===null) outside.push(...holes.map(i=>cycle(walks[i].map(at))))
    else {
      assert.deepEqual(holes,[])
      const w=walks[shell]
      if (w.length===2) assert.ok(w.every(h=>turns[h>>1]===(h%2?-1:1)))
      inside.push(cycle(w.map(at)))
    }
  }
  assert.deepEqual(inside.sort(),shells.map(cycle).sort())
  assert.deepEqual(outside.sort(),exterior.map(cycle).sort())
  for (const w of walks) for (const [i,h] of w.entries()) {
    const t=w.at(i-1)^1
    assert.equal(at(t),at(h))
    ccw[h]=t
  }
  return {at,turns,labels,ccw,routes}
}

// Lift before subtracting so even a one-ULP edit is tested exactly.
const q=1n<<1074n
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}
const det=(a,b)=>a.x*b.y-a.y*b.x
const lower=r=>Number(r.y<0n || r.y===0n && r.x<0n)

function inspect({at,turns,labels,ccw},{points,bulges}) {
  assert.deepEqual(bulges.map(Math.sign),turns)
  const xy=points.map(p=>p.map(units)),fans=xy.map(()=>[])
  assert.equal(xy.length,topology.vertices)
  assert.equal(new Set(xy.map(p=>p.join())).size,xy.length)
  const actual=[],order=[]
  for (let h=0;h<topology.halfEdges;h++) {
    const [x,y]=xy[at(h)],[u,v]=xy[at(h^1)]
    const p=units(bulges[h>>1])*(h%2?-1n:1n),c=q*q-p*p,s=2n*p*q
    // Multiply the outgoing chord by (q - ip)^2.
    const r={h,x:c*(u-x)+s*(v-y),y:c*(v-y)-s*(u-x)}
    const fan=fans[at(h)],first=fan.find(t=>det(t,r)===0n)
    actual[h]=first?(first.x*r.x+first.y*r.y>0n?1:-1)*(first.h+1):h+1
    fan.push(r)
  }
  assert.deepEqual(actual,labels,'signed tangent classes')
  // No two rays in a fan have the same sense on the same line here.
  for (const fan of fans) {
    fan.sort((a,b)=>lower(a)-lower(b) || (det(a,b)>0n?-1:det(a,b)<0n?1:0))
    for (const [i,r] of fan.entries()) order[r.h]=fan[(i+1)%fan.length].h
  }
  assert.deepEqual(order,ccw,'rotation at every vertex')
  return xy
}

// Signed power in the supporting disk of a CCW arc, scaled by 2pq.
function power([x,y],[u,v],k,[a,b]) {
  const p=units(Math.abs(k))
  return 2n*p*q*((a-x)*(a-u)+(b-y)*(b-v))-(q*q-p*p)*((u-x)*(b-y)-(v-y)*(a-x))
}

for (const reverse of [false,true]) {
  test(`${id} five-arc closure with two lenses (${reverse?'reversed':'original'})`,async()=>{
    const raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const spec=fixture(raw,reverse,graph),{routes,at}=spec
    const proof=auditSweep(raw,graph)
    assert.equal(proof?.result.status,'constructed')
    assert.equal(proof.result.size,5)
    assert.deepEqual(proof.result.topology,topology)
    assert.equal(cycle(proof.path),cycle(routes[0]))
    assert.deepEqual(proof.labels,spec.labels)
    inspect(spec,proof.candidate)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    assert.deepEqual(replay(proof),proof)
    const back={...proof,path:proof.path.toReversed().map(h=>h^1)}
    assert.deepEqual(replay(back),back)

    // One ULP on the rim and each open strand, including the shared
    // source pair and the otherwise disconnected two-arc component.
    for (const [h] of routes) {
      const bent=structuredClone(proof),k=bent.candidate.bulges,i=h>>1
      const value=Float64Array.of(k[i])
      new BigUint64Array(value.buffer)[0]++
      k[i]=value[0]
      assert.throws(()=>inspect(spec,bent.candidate),/signed tangent classes/)
      assert.throws(()=>replay(bent),/tangent label mismatch after/)
    }

    // Put the isolated strand at the midpoint of the 18-20 lens.
    // The two 1/2 bulges on (3,-4),(3,4) join exactly horizontally.
    // Increasing their scale forces a crossing without changing a fan.
    const lens=[routes[0].at(-1),routes[3][0]]
    for (const cross of [false,true]) {
      const moved=structuredClone(proof),{points,bulges}=moved.candidate
      const [x,y]=points[18].map((v,i)=>(v+points[20][i])/2)
      const span=Math.max(...points[18].map((v,i)=>Math.abs(v-points[20][i])))
      const s=2**(Math.floor(Math.log2(span))-(cross?3:8))
      points[3]=[x-3*s,y+4*s]
      points[6]=[x,y]
      points[4]=[x+3*s,y+4*s]
      for (const h of routes[5]) bulges[h>>1]=spec.turns[h>>1]/2
      const xy=inspect(spec,moved.candidate)
      const inside=v=>lens.every(h=>power(xy[at(h)],xy[at(h^1)],bulges[h>>1],xy[v])<0n)
      assert.ok(inside(6))
      assert.equal(inside(3),!cross)
      if (!cross) assert.throws(()=>replay(moved),/incorrect face ownership/)
      else assert.throws(()=>replay(moved),error=>{
        assert.equal(error.message,'rounded non-vertex contact')
        const hit=error.witness.edges
        assert.ok(lens.some(h=>hit.includes(h>>1)))
        assert.ok(routes[5].some(h=>hit.includes(h>>1)))
        return true
      })
    }
  })
}
