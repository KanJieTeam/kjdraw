import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Case, circuit length, vertices, edges, then each shell length (0 for
// the exterior) followed by the lengths of the walks it owns as holes.
const cases=[
  [119,3,17,16,[[0,2,6,19],[2],[3]]],
  [192,3,21,20,[[0,2,15],[6,2],[15]]],
  [353,9,18,20,[[0,2,15],[2],[5],[8],[8]]]
]
const fixtures=new Map(Array.from(mixedAngleCases(354),({id,raw})=>[id,raw]))

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

// Use a common binary64 unit for exact chord differences and rotations.
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}

function checkJunctions({edges,walks},{candidate:{points,bulges},labels}) {
  const at=h=>edges[h>>1][h%2?'to':'from']
  const coords=points.map(p=>p.map(units)),q=units(1)
  const fans=points.map(()=>[]),rays=[]
  for (let h=0;h<2*edges.length;h++) {
    const [x,y]=coords[at(h)],[u,v]=coords[at(h^1)]
    const p=units(h%2?-bulges[h>>1]:bulges[h>>1])
    const c=q*q-p*p,s=2n*p*q
    rays.push([c*(u-x)+s*(v-y),c*(v-y)-s*(u-x)])
    fans[at(h)].push(h)
  }
  const det=(h,j)=>rays[h][0]*rays[j][1]-rays[h][1]*rays[j][0]
  // In these three inputs only continuations of a common source are
  // parallel at a vertex, and their outgoing directions must oppose.
  for (const fan of fans) for (const h of fan) for (const j of fan) if (h<j) {
    const through=edges[h>>1].uses.some(a=>edges[j>>1].uses.some(b=>a.source===b.source))
    assert.equal(det(h,j)===0n,through)
    assert.equal(Math.abs(labels[h])===Math.abs(labels[j]),through)
    if (through) {
      assert.equal(labels[h],-labels[j])
      assert.ok(rays[h][0]*rays[j][0]+rays[h][1]*rays[j][1]<0n)
    }
  }
  // At a crossing or T the next CCW gap in a left-face walk is at
  // most pi. A gap of pi occurs on the unsplit side of a T.
  for (const walk of walks) for (const [i,h] of walk.entries()) {
    const next=walk.at(i-1)^1
    assert.equal(at(h),at(next))
    const degree=fans[at(h)].length
    if (degree===3) assert.ok(det(h,next)>=0n)
    if (degree===4) assert.ok(det(h,next)>0n)
  }
  return {fans,at}
}

for (const [id,size,vertices,edges,owners] of cases) for (const reverse of [false,true]) {
  test(`mixed angle ${id} preserves junctions and face owners${reverse?' (reversed)':''}`,async()=>{
    const rows=fixtures.get('angle/random/'+id)
    const raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const {walks,faces}=graph
    const length=i=>walks[i].length
    assert.deepEqual([graph.points.length,graph.edges.length],[vertices,edges])
    assert.deepEqual(faces.map(({shell,holes})=>[
      shell===null?0:length(shell),...holes.map(length).sort((a,b)=>a-b)
    ]).sort((a,b)=>a[0]-b[0]),owners)

    const proof=auditSweep(raw,graph)
    assert.equal(proof?.result.status,'constructed')
    assert.equal(proof.result.size,size)
    assert.deepEqual(proof.result.topology,{
      vertices,edges,halfEdges:2*edges,walks:walks.length,faces:faces.length,
      components:faces.flatMap(f=>f.holes).length
    })
    const {fans,at}=checkJunctions(graph,proof)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    assert.deepEqual(replay(proof),proof)

    const damaged=structuredClone(proof)
    const {points,bulges}=damaged.candidate
    if (id===119) {
      // Disturb just the link between the two bounded faces. The ring
      // stays intact, but the link no longer continues its exterior arm.
      const [a,b]=faces.filter(f=>f.shell!==null).map(f=>walks[f.shell])
      const shared=a.filter(h=>b.includes(h^1))
      assert.equal(shared.length,1)
      const i=shared[0]>>1
      assert.ok(proof.path.every(h=>(h>>1)!==i))
      const value=Float64Array.of(bulges[i])
      new BigUint64Array(value.buffer)[0]++
      bulges[i]=value[0]
      assert.throws(()=>replay(damaged),/tangent label mismatch after/)
    } else if (id===192) {
      // Move the detached inner arc beyond every span, including major
      // arcs. Distance from chord midpoint is at most half the chord
      // length times max(1, |bulge|). All local rays remain valid.
      const owner=faces.find(f=>f.shell!==null && f.holes.length)
      const [h,j]=walks[owner.holes[0]]
      assert.equal(j,h^1)
      assert.ok(bulges[h>>1])
      const r=Math.max(...points.flat().map(Math.abs))
      const far=4*r*Math.max(1,...bulges.map(Math.abs))
      points[at(h)]=[far,-r]
      points[at(j)]=[far,r]
      checkJunctions(graph,damaged)
      assert.throws(()=>replay(damaged),/incorrect face ownership/)
    } else {
      const tee=fans.find(f=>f.length===3)
      assert.ok(tee && tee.every(h=>bulges[h>>1]===0))
      const arms=tee.filter(h=>fans[at(h^1)].length===1)
      assert.equal(arms.length,2)
      assert.equal(proof.labels[arms[0]],-proof.labels[arms[1]])
      const [a,b]=arms.map(h=>at(h^1)),v=at(tee[0])
      // Moving the center to a tip makes opposite rays parallel in the
      // same sense. Swapping only the tips instead reverses the fan.
      const swap=(i,j)=>points.with(i,points[j]).with(j,points[i])
      damaged.candidate.points=swap(v,a)
      assert.throws(()=>replay(damaged),/tangent label mismatch after/)
      damaged.candidate.points=swap(a,b)
      assert.throws(()=>replay(damaged),/invalid left turn/)
    }
  })
}
