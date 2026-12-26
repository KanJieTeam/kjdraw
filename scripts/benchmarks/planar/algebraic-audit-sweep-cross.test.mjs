import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Vertex numbers are lexicographic ranks of the exact input vertices.
// Record the CCW rim and each face's shell length (0 outside) and holes.
const cases=[
  {id:159,ring:[1,0,7,8,3],vertices:15,edges:17,faces:[[0,2,14],[3],[3],[4],[8]],
    corners:[1,3,2,5],segment:[2,3],island:[12,14]},
  {id:222,ring:[9,1,0,4,8,10,15,16,17,13,11],vertices:23,edges:24,faces:[[0,20],[3],[3],[18,4]],
    corners:[15,16,14,21],segment:[14,16],island:[7,2,5]},
  {id:229,ring:[4,3,2,9,11,10,8,7,6],vertices:15,edges:17,faces:[[0,2,2,11],[2],[2],[3],[4],[8]],
    segment:[0,4],island:[5,1]}
]
const inputs=Array.from(mixedAngleCases(230))

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

// Subtract only after lifting to integer multiples of the least subnormal.
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}
const delta=([x,y],[u,v])=>[x-u,y-v]
const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v
const q=units(1)

function geometry({edges,walks},{candidate:{points,bulges},labels},raw) {
  const xy=points.map(p=>p.map(units)),fans=points.map(()=>[]),rays=[]
  assert.equal(new Set(xy.map(p=>p.join())).size,xy.length)
  const at=h=>edges[h>>1][h%2?'to':'from']
  const turn=h=>(h%2?-1n:1n)*units(bulges[h>>1])
  for (const [i,{uses}] of edges.entries()) for (const {source,reverse} of uses) {
    const row=raw[source],sign=Array.isArray(row)?Math.sign(row[2]):row.clockwise?-1:1
    assert.equal(Math.sign(bulges[i])||0,(reverse?-sign:sign)||0)
  }
  for (let h=0;h<2*edges.length;h++) {
    const [x,y]=delta(xy[at(h^1)],xy[at(h)])
    const p=turn(h),c=q*q-p*p,s=2n*p*q
    rays[h]=[c*x+s*y,c*y-s*x]
    fans[at(h)].push(h)
  }
  // In these fixtures only two halves of a common source can be
  // parallel at a vertex. Derive the pairs without using the labels.
  for (const fan of fans) for (const h of fan) for (const j of fan) if (h<j) {
    const through=edges[h>>1].uses.some(a=>edges[j>>1].uses.some(b=>a.source===b.source))
    assert.equal(cross(rays[h],rays[j])===0n,through,'tangent continuity')
    assert.equal(Math.abs(labels[h])===Math.abs(labels[j]),through)
    if (through) {
      assert.ok(dot(rays[h],rays[j])<0n)
      assert.equal(labels[h],-labels[j])
    }
  }
  for (const walk of walks) for (const [i,h] of walk.entries()) {
    const next=walk.at(i-1)^1,degree=fans[at(h)].length
    assert.equal(at(next),at(h))
    if (degree===4) assert.ok(cross(rays[h],rays[next])>0n)
    if (degree===3) assert.ok(cross(rays[h],rays[next])>=0n)
  }
  function side(a,b,line=false) {
    const choices=fans[a].filter(h=>at(h^1)===b && (turn(h)===0n)===line)
    assert.equal(choices.length,1)
    return choices[0]
  }
  return {xy,at,turn,side}
}

// X-A-Y is one circular arc split at the apex A, and X-B-Y is
// its chord. Recover the center from each half independently, using
// signed homogeneous weight 4pq for the bulge p/q.
function pairedCorners({xy,turn,side},[a,b,x,y]) {
  const center=v=>{
    const p=turn(side(a,v)),c=q*q-p*p,w=4n*p*q
    const [X,Y]=xy[a],[U,V]=xy[v]
    return [w*(X+U)/2n-c*(V-Y),w*(Y+V)/2n+c*(U-X),w]
  }
  const [X,Y,W]=center(x),[U,V,T]=center(y)
  assert.equal(W,-T)
  assert.equal(X*T,U*W)
  assert.equal(Y*T,V*W)
  side(b,x,true)
  side(b,y,true)
  assert.deepEqual(delta(xy[x],xy[b]),delta(xy[b],xy[y]))
  assert.equal(dot(delta(xy[x],xy[y]),delta(xy[a],xy[b])),0n)
}

// The external corner 0 must be on both *backward* extensions of
// rim chords 4->6 and 2->11. Intersect their homogeneous line equations.
function rayCorner({xy,side},ring) {
  function line(a,b) {
    side(a,b,true)
    side(a,0,true)
    const [dx,dy]=delta(xy[a],xy[b])
    assert.ok(dot([dx,dy],delta(xy[0],xy[a]))>0n)
    return [dy,-dx,cross(xy[a],xy[b])]
  }
  const [a,b,c]=line(4,6),[d,e,f]=line(2,11)
  const w=a*e-b*d
  assert.notEqual(w,0n)
  assert.deepEqual(xy[0].map(t=>w*t),[b*f-c*e,c*d-a*f])

  // Clearing powers of two on the rim grid must leave an odd factor.
  // Even a finer dyadic grid alone would miss this intersection.
  function gcd(m,n) {
    while (n) [m,n]=[n,m%n]
    return m<0n?-m:m
  }
  const offset=v=>delta(xy[v],xy[4])
  const grid=ring.flatMap(offset).reduce(gcd)
  const denominator=grid/offset(0).reduce(gcd,grid)
  const odd=denominator/(denominator&-denominator)
  assert.ok(odd>1n && odd%2n===1n)
}

for (const {id,ring,vertices,edges,faces,corners,segment,island} of cases) for (const reverse of [false,true]) {
  test(`mixed angle ${id} closes ${corners?'paired corners':'two tangent rays'}${reverse?' (reversed)':''}`,async()=>{
    const rows=inputs[id].raw,raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const proof=auditSweep(raw,graph)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    const length=i=>graph.walks[i].length
    assert.deepEqual(graph.faces.map(({shell,holes})=>[
      shell===null?0:length(shell),...holes.map(length).sort((a,b)=>a-b)
    ]).sort((a,b)=>a[0]-b[0]),faces)
    const components=faces.reduce((n,f)=>n+f.length-1,0)
    assert.equal(proof.result.status,'constructed')
    assert.equal(proof.result.size,ring.length)
    assert.deepEqual(proof.result.topology,{
      vertices,edges,halfEdges:2*edges,walks:faces.length-1+components,faces:faces.length,components
    })
    const g=geometry(graph,proof,raw),path=proof.path.map(g.at)
    const start=path.indexOf(ring[0])
    assert.deepEqual(path.slice(start).concat(path.slice(0,start)),ring)
    for (const [i,h] of proof.path.entries()) {
      assert.ok(g.turn(h)>0n)
      assert.equal(g.at(h^1),path[(i+1)%path.length])
    }
    if (corners) pairedCorners(g,corners)
    else rayCorner(g,ring)
    assert.deepEqual(replay(proof),proof)

    // Change one bulge or the intersection abscissa by a single ULP.
    const bent=structuredClone(proof)
    const values=corners?bent.candidate.bulges:bent.candidate.points[0]
    const index=corners?g.side(corners[0],corners[2])>>1:0
    const scalar=Float64Array.of(values[index])
    new BigUint64Array(scalar.buffer)[0]++
    values[index]=scalar[0]
    assert.throws(()=>geometry(graph,bent,raw),/tangent continuity/)
    assert.throws(()=>replay(bent),/tangent label mismatch after/)

    // Move an isolated component onto the open segment at its exact
    // midpoint. A positive similarity preserves every tangent class.
    const hit=structuredClone(proof),{points}=hit.candidate
    const [a,b]=segment,origin=points[island[0]]
    const mid=points[a].map((t,i)=>(t+points[b][i])/2)
    for (const v of island) points[v]=mid.map((t,i)=>t+(points[v][i]-origin[i])/16)
    const moved=geometry(graph,hit,raw)
    const contact=moved.xy[island[0]]
    assert.deepEqual(delta(contact,g.xy[a]),delta(g.xy[b],contact))
    for (const v of island) {
      assert.deepEqual(delta(moved.xy[v],contact).map(t=>16n*t),delta(g.xy[v],g.xy[island[0]]))
    }
    const edge=g.side(a,b,true)>>1
    assert.throws(()=>replay(hit),error=>{
      assert.match(error.message,/rounded non-vertex contact/)
      assert.ok(error.witness.edges.includes(edge))
      const other=graph.edges[error.witness.edges.find(i=>i!==edge)]
      assert.ok(island.includes(other.from) && island.includes(other.to))
      return true
    })
  })
}
