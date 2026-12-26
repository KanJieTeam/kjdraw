import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Exact vertex ranks. Each rim runs CCW. The two lists at the contact
// give opposite outgoing rays, each in increasing signed curvature order.
// Each face is identified by shell length (0 outside) and hole lengths.
const cases=[
  {id:62,vertices:29,edges:31,components:4,
    rims:[[20,19,2,1,7,16,22,24,21],[11,16,26,27,21]],
    // At (16,-1000001) the radii 1 and 3 touch internally and both
    // touch the radius 4 externally.
    contact:11,sides:[[3,7,16],[21,9,10]],
    owners:[[0,2,11],[2],[3],[4],[5,2],[8],[23,2]]},
  {id:110,vertices:30,edges:32,components:3,
    rims:[[16,15,14,13,7,4,3,5,6,22,24,23,19],[2,5,11,4,1]],
    // Common bottom of the radii 4 and 3.
    contact:2,sides:[[1,0],[6,5]],
    owners:[[0,10,16],[3],[4],[5],[5],[19,2]]},
  {id:419,vertices:17,edges:20,components:2,
    rims:[[9,8,5,4,2,0,10],[5,14,16,7,3]],
    // External contact (9/5,67/5) on the line of centers (3,4).
    contact:5,sides:[[8,14],[3,4]],
    owners:[[0,10],[4],[4],[5],[6],[9,2]]}
]
const fixtures=new Map(Array.from(mixedAngleCases(420),({id,raw})=>[id,raw]))

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

// Lift before subtracting. In units of 2^-1074 all binary64 values,
// including the adjacent bulges in the negative controls, are integers.
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}
const det=(a,b)=>a.x*b.y-a.y*b.x
const dot=(a,b)=>a.x*b.x+a.y*b.y

function inspect({edges,walks},{candidate:{points,bulges},labels,path},{contact,sides,rims}) {
  const at=h=>edges[h>>1][h%2?'to':'from']
  const coords=points.map(p=>p.map(units)),q=units(1)
  const fans=points.map(()=>[]),rays=[],ccw=[]
  for (const walk of walks) for (const [i,h] of walk.entries()) ccw[h]=walk.at(i-1)^1
  for (let h=0;h<2*edges.length;h++) {
    const [x,y]=coords[at(h)],[u,v]=coords[at(h^1)]
    const p=units(h%2?-bulges[h>>1]:bulges[h>>1])
    // Multiply the directed chord by (q - ip)^2.
    const c=q*q-p*p,s=2n*p*q
    const ray={x:c*(u-x)+s*(v-y),y:c*(v-y)-s*(u-x),s}
    assert.ok(ray.x || ray.y)
    rays.push(ray)
    fans[at(h)].push(h)
  }
  // Recover the entire signed partition from the candidate alone.
  const signature=rays.map((r,h)=>{
    const j=fans[at(h)].find(t=>det(r,rays[t])===0n)
    return (j+1)*(dot(r,rays[j])>0n?1:-1)
  })
  assert.deepEqual(labels,signature)
  // Away from the contact these fixtures have only tips, smooth joins
  // and transverse crossings. Each non-tip ray has exactly one opposite.
  for (const [v,fan] of fans.entries()) {
    if (v===contact || fan.length===1) continue
    assert.ok(fan.length===2 || fan.length===4)
    assert.equal(new Set(fan.map(h=>signature[h])).size,fan.length)
    for (const h of fan) assert.ok(fan.some(t=>signature[t]===-signature[h]))
  }
  function half(a,b) {
    const hits=fans[a].filter(h=>at(h^1)===b)
    assert.equal(hits.length,1)
    return hits[0]
  }
  const groups=sides.map(side=>side.map(v=>half(contact,v)))
  const order=groups.flat()
  assert.deepEqual(new Set(fans[contact]),new Set(order))
  assert.deepEqual(order.map(h=>ccw[h]),order.slice(1).concat(order[0]))
  const first=rays[order[0]]
  for (const [i,group] of groups.entries()) {
    const ref=rays[group[0]]
    assert.equal(det(first,ref),0n)
    assert.equal(dot(first,ref)>0n,i===0)
    for (const [j,h] of group.entries()) {
      const b=rays[h]
      assert.equal(det(ref,b),0n)
      assert.ok(dot(ref,b)>0n)
      if (!j) continue
      // Signed curvature is proportional to s / |ray|. On one ray
      // the dot with ref replaces the norm by a common positive factor.
      const a=rays[group[j-1]]
      assert.ok(a.s*dot(ref,b)<b.s*dot(ref,a))
    }
  }
  const circuits=rims.map(vertices=>{
    const ring=vertices.map((v,i)=>half(v,vertices[(i+1)%vertices.length]))
    for (const [i,h] of ring.entries()) {
      assert.ok(rays[h].s>0n)
      assert.equal(signature[h],-signature[ring.at(i-1)^1])
    }
    return ring
  })
  const selected=circuits.find(r=>r.length===path.length)
  assert.ok(selected)
  const start=selected.indexOf(path[0])
  assert.deepEqual(path,selected.slice(start).concat(selected.slice(0,start)))
  return {circuits,branch:groups[0][1]}
}

for (const fixture of cases) for (const reverse of [false,true]) {
  const {id,vertices,edges,components,owners}=fixture
  test(`mixed angle ${id} replays both rims and the tangent fan${reverse?' (reversed)':''}`,async()=>{
    const rows=fixtures.get('angle/random/'+id)
    const raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const {walks,faces}=graph
    const length=i=>walks[i].length
    assert.deepEqual(faces.map(({shell,holes})=>[
      shell===null?0:length(shell),...holes.map(length).sort((a,b)=>a-b)
    ]).sort((a,b)=>a[0]-b[0]),owners)
    const proof=auditSweep(raw,graph)
    assert.equal(proof?.result.status,'constructed')
    assert.equal(proof.result.size,proof.path.length)
    assert.deepEqual(proof.result.topology,{vertices,edges,halfEdges:2*edges,
      components,faces:owners.length,walks:owners.length+components-1})
    for (const [i,{uses}] of graph.edges.entries()) for (const {source,reverse} of uses) {
      const row=raw[source]
      const turn=Array.isArray(row)?Math.sign(row[2]):row.clockwise?-1:1
      assert.equal(Math.sign(proof.candidate.bulges[i]),(reverse?-turn:turn)||0)
    }
    const {circuits,branch}=inspect(graph,proof,fixture)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    assert.deepEqual(replay(proof),proof)
    const path=circuits.find(r=>r.length!==proof.path.length)
    const other={...proof,path,result:{...proof.result,size:path.length}}
    assert.deepEqual(replay(other),other)

    const forged=structuredClone(proof)
    forged.labels[branch]*=-1
    assert.throws(()=>replay(forged),/tangent label mismatch before/)

    // Split the shared tangent by one ULP without changing turn sign.
    const bent=structuredClone(proof),k=bent.candidate.bulges,i=branch>>1
    const value=Float64Array.of(k[i])
    new BigUint64Array(value.buffer)[0]++
    k[i]=value[0]
    assert.throws(()=>replay(bent),/tangent label mismatch after/)

    // Send an isolated arc from a bounded face beyond every other arc.
    // The chord midpoint to arc distance is at most half the chord
    // length times max(1, |bulge|). All signed tangent classes survive.
    const owner=faces.find(f=>f.shell!==null && f.holes.length)
    const [h,t]=walks[owner.holes[0]]
    assert.equal(t,h^1)
    const moved=structuredClone(proof),{points,bulges}=moved.candidate
    const {from,to}=graph.edges[h>>1]
    const radius=Math.max(...points.flat().map(Math.abs))
    const far=16*radius*Math.max(1,...bulges.map(Math.abs))
    points[from]=[far,0]
    points[to]=[far,radius]
    inspect(graph,moved,fixture)
    assert.throws(()=>replay(moved),/incorrect face ownership/)
  })
}
