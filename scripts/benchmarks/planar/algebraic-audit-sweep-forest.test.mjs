import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const angles=[0,30,60,69,180,240,300,360]
const isolated=[[-1,1,0,1,1],[1,5,0,-1,5]]
const radial=[2,0,0,4,0]
const cases=[
  ['two isolated segments',isolated,{vertices:11,edges:9,halfEdges:18,walks:4,faces:2,components:3}],
  ['a radial crossing',[radial],{vertices:9,edges:9,halfEdges:18,walks:2,faces:2,components:1}],
  ['two isolated segments and a radial crossing',[...isolated,radial],
    {vertices:13,edges:11,halfEdges:22,walks:4,faces:2,components:3}]
]

async function fixture(reverse,lines) {
  const raw=angles.slice(1).map((end,i)=>{
    const clockwise=(i%2===1)!==reverse
    const [a,b]=clockwise?[end,angles[i]]:[angles[i],end]
    return {center:[0,0,0],radius:3,clockwise,startAngleDegrees:a,endAngleDegrees:b,
      startAngle:a*Math.PI/180,endAngle:b*Math.PI/180}
  })
  raw.push(...lines.map(([x,y,k,u,v])=>reverse?[u,v,k,x,y]:[x,y,k,u,v]))
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const proof=auditSweep(raw,graph)
  const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
  return {raw,graph,proof,replay}
}

// Coordinates in units of 2^-30, outgoing CCW bulges in units of 1/128.
// The first radius points along +x and has length strictly between 3 and 4.
// Thus all six line tips can stay fixed, including both sides of the cut.
const ring=[
  [3429859225,0,16],[3014217113,1636590816,24],[1117859225,3242580000,36],
  [-2374525543,2474987424,29],[-3417449063,-291506784,32],
  [-1661756647,-3000416496,36],[1910752025,-2848326000,32]
]

function witness(raw,graph,base,lines,topology) {
  const path=[],bulges=graph.edges.map(()=>0),points=[]
  const labels=Array.from({length:2*graph.edges.length},(_,h)=>h+1)
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  const opposite=(a,b)=>{ labels[Math.max(a,b)]=-(Math.min(a,b)+1) }
  for (const [i,{uses}] of graph.edges.entries()) {
    assert.equal(uses.length,1)
    const [{source,reverse}]=uses
    if (source<7) path[source]=2*i+Number(reverse!==raw[source].clockwise)
  }
  const d=128n,r=BigInt(ring[0][0])
  assert.ok(3n*2n**30n<r && r<4n*2n**30n)
  for (const [i,h] of path.entries()) {
    const j=(i+1)%7
    assert.equal(at(h^1),at(path[j]))
    opposite(h^1,path[j])
    const [x,y,p]=ring[i].map(BigInt),[u,v]=ring[j].map(BigInt)
    // Each chord has the origin as its bulge center. Positive minor
    // turns visit the upper and lower half planes exactly once.
    assert.equal(x*x+y*y,r*r)
    assert.ok(p>0n && p<d && x*v>y*u)
    assert.equal(Math.sign(Number(y)),i===0?0:i<4?1:-1)
    assert.equal(2n*p*d*(x+u),(d*d-p*p)*(v-y))
    assert.equal(2n*p*d*(y+v),(d*d-p*p)*(x-u))
    points[at(h)]=[Number(x)/2**30,Number(y)/2**30]
    bulges[h>>1]=(h%2?-1:1)*Number(p)/128
  }
  // Orient the straight atoms by their sources. Only the common pole
  // moves. Each isolated segment must keep its own two-edge walk.
  const pole=at(path[0]),rays=[],segments=[]
  for (const [i,{from,to,uses}] of graph.edges.entries()) {
    const [{source,reverse}]=uses
    if (source<7) continue
    const [a,b]=reverse?[to,from]:[from,to]
    if (a!==pole) points[a]=raw[source].slice(0,2)
    if (b!==pole) points[b]=raw[source].slice(3)
    if (lines[source-7]===radial) {
      const h=2*i+Number(to===pole)
      assert.equal(at(h),pole)
      rays.push(h)
    } else {
      segments[source-7]=[a,b]
      const owner=graph.faces.find(f=>(f.shell===null)===(source===8))
      assert.ok(owner.holes.some(w=>graph.walks[w].length===2 && graph.walks[w].includes(2*i)))
    }
  }
  assert.equal(rays.length,lines.includes(radial)?2:0)
  if (rays.length) opposite(...rays)
  const {upper}=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
  function certificate(coords) {
    const candidate={points:coords,bulges}
    const drift=recoveryDrift(graph,base,candidate,upper)
    const result={status:'constructed',size:7,topology,drift}
    return {base,labels,path,bound:null,candidate,result}
  }
  return {certificate,points,segments,rays,tips:rays.map(h=>at(h^1))}
}

for (const [name,lines,topology] of cases) for (const reverse of [false,true]) {
  const title=`${name} (${reverse?'reversed':'forward'})`
  test(`independent seven-arc replay with ${title}`,async()=>{
    const {raw,graph,proof,replay}=await fixture(reverse,lines)
    const {certificate,points,segments,rays,tips}=witness(raw,graph,proof.base,lines,topology)
    const valid=certificate(points)
    assert.deepEqual(proof.labels,valid.labels)
    assert.deepEqual(replay(valid),valid)
    const back={...valid,path:valid.path.toReversed().map(h=>h^1)}
    assert.deepEqual(replay(back),back)

    // Recompute drift after each edit so a stale bound cannot cause rejection.
    if (segments.length) {
      const swapped=points.slice()
      for (const i of [0,1]) {
        const a=segments[0][i],b=segments[1][i]
        swapped[a]=points[b]
        swapped[b]=points[a]
      }
      assert.throws(()=>replay(certificate(swapped)),/incorrect face ownership/)
    }
    const wrong=structuredClone(valid)
    wrong.labels[rays[0]??valid.path[0]]*=-1
    assert.throws(()=>replay(wrong),/tangent label mismatch before/)

    // Swapping the two leaves keeps the same opposite line rays but
    // reverses their cyclic order relative to the two circle tangents.
    if (!rays.length) return
    const [a,b]=tips,flipped=points.with(a,points[b]).with(b,points[a])
    assert.throws(()=>replay(certificate(flipped)),/invalid left turn/)
    const bent=points.with(a,[points[a][0],2**-50])
    assert.throws(()=>replay(certificate(bent)),/tangent label mismatch after/)
  })

  test(`mixed seven-arc sweep constructs ${title}`,async()=>{
    const {proof,replay}=await fixture(reverse,lines)
    assert.equal(proof.result.status,'constructed')
    assert.equal(proof.result.size,7)
    assert.deepEqual(proof.result.topology,topology)
    assert.deepEqual(replay(proof),proof)
  })
}
