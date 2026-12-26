import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {originalLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'

// Exact vertex ranks and signed bulge numerators over 512 in path order.
// The line and the clockwise arc between 0 and 5 are distinct atoms.
const paths=[
  [[1,11,15,17,16,14,12,10,8,6,2,1],[128,144,16,64,128,66,59,16,64,66,64]],
  [[1,9,3,1],[256,384,256]],
  [[4,3,2,0,5,6,7],[-16,-64,-256,-256,-64,-64]],
  [[0,5,13],[0,0]],
  [[18,19],[128]]
]
const mul=([x,y],[u,v])=>[x*u-y*v,x*v+y*u]

function drawing() {
  const p=[]
  p[1]=[0n,0n]
  // Grid in quarters so the short free tip at 7 also fits.
  function step(a,b,x,y,factor) {
    const [u,v]=p[a],t=4n*factor
    const end=[u+t*x,v+t*y]
    if (p[b]) assert.deepEqual(end,p[b])
    p[b]=end
  }

  // Directions of the eleven-arc template starting at row 9. Vary
  // chord lengths at 2 and 6, compensating on 1->11->15 and 16->14.
  step(1,11,92n,525n,16474n)
  step(11,15,-156n,133n,39993n)
  step(15,17,-220n,21n,5000n)
  step(17,16,-3404n,-747n,1250n)
  step(16,14,-308n,-435n,14418n)
  step(14,12,276n,-2107n,2112n)
  step(12,10,308n,-435n,7552n)
  step(10,8,108884n,-84987n,8n)
  step(8,6,81796n,-30003n,50n)
  step(6,2,84n,13n,40344n)
  step(2,1,2756n,2133n,1183n)

  // Inward normal at the pole. The 3-4-5 template shares its tangent.
  // 1183*(-2756,-2133) - 79*(4+3i)*normal = 204*(1559,-12719).
  const normal=[-7139n,5580n]
  step(1,9,...mul(normal,[4n,-3n]),79n)
  step(1,3,...mul(normal,[4n,3n]),79n)
  step(3,2,1559n,-12719n,204n)
  // Consecutive clockwise chord directions differ by the factors
  // (1-i|k|)^2 (1-i|k'|)^2 up to positive scale. The next three
  // chords sum to -40344*(84,13), closing exactly at 6.
  step(2,0,-857n,-487n,3925n)
  step(0,5,-5689n,23977n,50n)
  step(5,6,259279n,188153n,1n)
  step(5,13,-5689n,23977n,2n)
  step(3,4,-8527n,18439n,8n)
  p[7]=[p[6][0]+2147231n,p[6][1]+281449n]

  const origin=[-100000003,11],scale=2**26
  const points=p.map(v=>mul(v,[-5n,-3n]).map((x,i)=>{
    const value=origin[i]+Number(x)/scale
    assert.equal(BigInt((value-origin[i])*scale),x)
    return value
  }))
  points[18]=[-99999996,7]
  points[19]=[-99999995,9]
  return points
}

// Check the actual binary64 chords independently, including both seams,
// the common tangent at 1 and the line continuation at 5.
function checkTangents(points) {
  const grid=points.map(p=>p.map(x=>BigInt(x*2**26)))
  const starts=[]
  for (const [ids,turns] of paths) {
    const rays=turns.map((k,i)=>{
      const [x,y]=grid[ids[i]],[u,v]=grid[ids[i+1]]
      const ray=t=>mul([u-x,v-y],[512n**2n-t*t,1024n*t])
      return [ray(-BigInt(k)),ray(BigInt(k))]
    })
    for (let i=ids[0]===ids.at(-1)?0:1;i<rays.length;i++) {
      sameRay(rays.at(i-1)[1],rays[i][0])
    }
    starts.push(rays[0][0])
  }
  sameRay(starts[0],starts[1])
}

function sameRay([x,y],[u,v]) {
  assert.equal(x*v,y*u)
  assert.ok(x*u+y*v>0n)
}

function image(graph,raw) {
  const points=drawing(),bulges=[]
  checkTangents(points)
  const walks=paths.map(([ids,turns])=>turns.map((k,j)=>{
    const a=ids[j],b=ids[j+1]
    const i=graph.edges.findIndex(({from,to,uses})=>
      ((from===a && to===b) || (from===b && to===a)) &&
      (k===0)===Array.isArray(raw[uses[0].source]))
    assert.ok(i>=0 && bulges[i]===undefined)
    const reverse=graph.edges[i].from!==a
    bulges[i]=k?(reverse?-k:k)/512:0
    return 2*i+Number(reverse)
  }))
  assert.equal(bulges.filter(Number.isFinite).length,graph.edges.length)
  return {candidate:{points,bulges},rings:walks.slice(0,2),arc:walks[2][3]>>1}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

const rows=Array.from(mixedAngleCases(253)).find(({id})=>id==='angle/random/252').raw
for (const reverse of [false,true]) test('mixed angle 252 tangent rings and chord, reversed '+reverse,async()=>{
  const raw=reverse?rows.toReversed().map(flip):rows
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  const {upper}=verifyRecoveryBase(raw,graph,network,base)
  const {candidate,rings,arc}=image(graph,raw)
  const topology={vertices:20,edges:23,halfEdges:46,walks:7,faces:6,components:2}
  function replay(candidate,path) {
    const drift=recoveryDrift(graph,base,candidate,upper)
    const result={status:'constructed',size:path.length,topology,drift}
    const proof={base,labels,path,bound:null,candidate,result}
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  }
  for (const path of rings) replay(candidate,path)

  // Independently disturb the curved side of the lens and the line
  // continuation by one ulp. Both retain the original embedding.
  for (const part of ['arc','line']) {
    const damaged=structuredClone(candidate)
    const [coords,i]=part==='arc'?[damaged.bulges,arc]:[damaged.points[13],1]
    const value=Float64Array.of(coords[i])
    new BigUint64Array(value.buffer)[0]++
    coords[i]=value[0]
    assert.deepEqual(auditRoundedEmbedding(graph,damaged).topology,topology)
    assert.throws(()=>replay(damaged,rings[0]),/tangent label mismatch after/)
  }
})
