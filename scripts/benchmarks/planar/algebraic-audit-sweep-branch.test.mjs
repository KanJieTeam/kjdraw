import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {binary} from './algebraic-audit-geometry.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {openArm} from './algebraic-audit-sweep-arm.mjs'
import {ringTemplate} from './algebraic-audit-sweep-polygon.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const cases=Array.from(mixedAngleCases())
async function fixture(id,reverse=false) {
  const input=cases[id].raw,raw=reverse?input.toReversed():input
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const proof=auditSweep(raw,graph)
  const {base,labels,path}=proof
  const {upper}=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  const fans=graph.points.map(()=>[])
  for (const h of labels.keys()) fans[at(h)].push(h)
  const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
  // Rebind the displacement claim even for damaged candidates.
  function certificate(candidate,topology) {
    const drift=recoveryDrift(graph,base,candidate,upper)
    return {base,labels,path,bound:null,candidate,result:{status:'constructed',size:path.length,topology,drift}}
  }
  return {graph,proof,at,fans,replay,certificate}
}

// Exit tangent of a unit-frame arm. Rotate the final integer chord
// by twice atan(p/q) and cancel the common factor before conversion.
function exitRay({points,bulges}) {
  const [x,y]=points.at(-1),[u,v]=points.at(-2)
  const dx=BigInt(x-u),dy=BigInt(y-v)
  const [p,e]=binary(bulges.at(-1)),q=1n<<BigInt(-e)
  const c=q*q-p*p,s=2n*p*q
  const a=c*dx-s*dy,b=c*dy+s*dx
  let m=a,n=b
  while (n) [m,n]=[n,m%n]
  const g=m<0n?-m:m
  return [Number(a/g),Number(b/g)]
}

// Independent of forestImages. In case 1 a strand touches the triangle
// at its horizontal tangent. Follow opposite signed rays through the
// transverse crossings, irrespective of source order and edge storage.
function longBranch({graph,proof,at,fans}) {
  const {path,labels,base}=proof
  const points=[],bulges=[],ccw=[]
  for (const walk of graph.walks) for (const [i,h] of walk.entries())
    ccw[walk[(i+1)%walk.length]]=h^1
  function strand(h) {
    const chain=[]
    while (h!==undefined) {
      assert.ok(chain.length<graph.edges.length)
      chain.push(h)
      h=fans[at(h^1)].find(j=>labels[j]===-labels[h^1])
    }
    return chain
  }
  const start=path.findIndex(h=>fans[at(h)].length===4)
  const ring=path.slice(start).concat(path.slice(0,start))
  const put=(h,k)=>{bulges[h>>1]=(h%2?-k:k)||0}
  for (const [i,[x,y,k]] of ringTemplate(ring.length).entries()) {
    points[at(ring[i])]=[x,y]
    put(ring[i],k)
  }
  const short=strand(ccw[ccw[ring[0]]]),long=strand(ccw[short[0]])
  assert.deepEqual([short.length,long.length],[2,8])
  function length(h) {
    const [x,y]=points[at(h)],[u,v]=points[at(h^1)]
    return Math.max(Math.abs(u-x),Math.abs(v-y))
  }
  function plant(chain,[a,b],reach) {
    const signs=chain.map(h=>(h%2?-1:1)*Math.sign(base.bulges[h>>1])||0)
    const arm=openArm(signs,[1,0])
    const [x,y]=points[at(chain[0])]
    const offsets=arm.points.slice(1).map(([u,v])=>[a*u-b*v,a*v+b*u])
    assert.ok(offsets.flat().every(Number.isSafeInteger))
    const scale=2**Math.floor(Math.log2(reach/Math.max(...offsets.flat().map(Math.abs))))
    for (const [i,h] of chain.entries()) {
      const [u,v]=offsets[i]
      points[at(h^1)]=[x+scale*u,y+scale*v]
      put(h,arm.bulges[i])
    }
    return arm
  }

  // Splitting after five keeps the rotated three-edge offsets exact.
  // Center the join before adding them so their low bits survive.
  plant(short,[-1,0],1)
  const direction=exitRay(plant(long.slice(0,5),[1,0],1))
  const [x,y]=points[at(long[5])]
  points.forEach(([u,v],i)=>{points[i]=[u-x,v-y]})
  plant(long.slice(5),direction,length(long[4])/16)

  // Use opposite coordinate axes across each strand. The original
  // left-face walks determine which side receives which branch.
  for (const arm of [short,long]) for (const [i,h] of arm.entries()) {
    if (!i || fans[at(h)].length!==4) continue
    const [x,y]=points[at(h)],[u,v]=points[at(h^1)]
    const normal=Math.abs(u-x)>Math.abs(v-y)?[0,Math.sign(u-x)]:[Math.sign(y-v),0]
    const reach=Math.min(length(arm[i-1]),length(h))/16
    plant(strand(ccw[h]),normal,reach)
    plant(strand(ccw[arm[i-1]^1]),normal.map(t=>-t),reach)
  }
  return {candidate:{points,bulges},pole:at(ring[0])}
}

for (const reverse of [false,true]) test('mixed angle 1 replays a centered 5+3 arm, reverse order '+reverse,async()=>{
  const ctx=await fixture(1,reverse)
  const {replay,certificate,graph,proof}=ctx
  const topology={vertices:21,edges:21,halfEdges:42,walks:2,faces:2,components:1}
  const {candidate,pole}=longBranch(ctx)
  const witness=certificate(candidate,topology)
  assert.deepEqual(replay(witness),witness)
  if (proof.candidate) assert.deepEqual(replay(proof),proof)

  // Moving the pole back to zero costs bits at the far join. All
  // vertices and face walks still pass the independent embedding audit.
  const [x,y]=candidate.points[pole]
  const moved={...candidate,points:candidate.points.map(([u,v])=>[u-x,v-y])}
  assert.deepEqual(auditRoundedEmbedding(graph,moved).topology,topology)
  assert.throws(()=>replay(certificate(moved,topology)),/tangent label mismatch after/)
})

for (const [id,size,vertices,edges,walks,faces,components] of [
  [130,3,15,14,5,3,3],[151,7,21,19,4,2,3],[249,3,20,19,3,2,2],
  [290,7,19,17,4,2,3],[510,3,11,10,3,2,2]
]) test('mixed angle '+id+' preserves branches under dyadic scaling and rejects a displaced tip',async()=>{
  const {proof,certificate,replay,at,fans}=await fixture(id)
  const {candidate,result,labels}=proof
  const topology={vertices,edges,halfEdges:2*edges,walks,faces,components}
  assert.equal(result.status,'constructed')
  assert.equal(result.size,size)
  assert.deepEqual(result.topology,topology)
  assert.deepEqual(replay(proof),proof)

  const points=candidate.points.map(([x,y])=>[-2*y||0,2*x||0])
  const scaled=certificate({...candidate,points},topology)
  assert.deepEqual(replay(scaled),scaled)
  // Find a pendant edge whose root has an opposite ray. Turn only
  // its chord by a quarter turn, preserving its bulge and sweep sign.
  const h=labels.findIndex((l,j)=>fans[at(j^1)].length===1 && fans[at(j)].some(t=>labels[t]===-l))
  assert.ok(h>=0)
  const [x,y]=points[at(h)],[u,v]=points[at(h^1)]
  const bent=points.with(at(h^1),[x-(v-y),y+(u-x)])
  assert.throws(()=>replay(certificate({...candidate,points:bent},topology)),/tangent label mismatch after/)
})
