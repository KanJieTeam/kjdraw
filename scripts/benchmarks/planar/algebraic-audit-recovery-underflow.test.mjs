import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditRounding,auditRoundedEmbedding} from './algebraic-audit-round.mjs'
import {verifyProjection,verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {auditRecovery,replayRecovery} from './algebraic-audit-recovery.mjs'

const tiny=Number.MIN_VALUE
const point=(x,y)=>({x:String(x),y:String(y),u:'0',v:'0',r:'0',w:'1'})
const edge=(from,to,source,reverse=false)=>({from,to,uses:[{source,reverse}]})

// The horizontal secant hits the upper unit semicircle at (+/-sqrt(D²-j²),j)
// in units of 1/D. Store the left short arc backwards to give the two
// underflow candidates opposite turns on the same source.
function cut(j) {
  const D=1n<<1074n,h=Number(j)*tiny
  const raw=[[1,0,1,-1,0],[-2,h,0,2,h]]
  const hit=u=>({...point(0,j),u:String(u),r:String(D*D-j*j)})
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:-1074,
    sources:raw.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge})),
    points:[point(D,0),hit(1),hit(-1),point(-D,0),point(-2n*D,j),point(2n*D,j)],
    edges:[edge(0,1,0),edge(1,2,0),edge(3,2,0,true),edge(4,2,1),edge(2,1,1),edge(1,5,1)],
    walks:[[0,9,5,4,7,6,3,10,11,1],[2,8]],
    faces:[{shell:null,holes:[0]},{shell:1,holes:[]}]}
  return {raw,graph}
}

function recover(raw,graph) {
  const network=auditNetwork(raw,graph)
  const proof=JSON.parse(JSON.stringify(auditRecovery(raw,graph)))
  assert.equal(proof.witness.reason,'bulge underflow')
  assert.equal(proof.result.status,'certified')
  assert.deepEqual(proof.result.topology,network.topology)
  const candidate={points:proof.assignment.points,bulges:proof.bulges}
  assert.deepEqual(auditRoundedEmbedding(graph,candidate).topology,network.topology)
  assert.deepEqual(replayRecovery(raw,graph,proof),proof)
  return {network,proof}
}

// For a short arc with bulge magnitude b, h=sin(4 atan b)=4b(1-b²)/(1+b²)².
// At b=1/(2D) this lies strictly between 1/D and 2/D. At b=1/D it exceeds
// 2/D. Thus moving the cut by one tick crosses the zero rounding midpoint.
test('either short arc witnesses refusal and both must regain their own turn',()=>{
  const {raw,graph}=cut(1n)
  const {network,proof}=recover(raw,graph)
  const {base,bulges,witness}=proof
  assert.deepEqual(base.bulges,[0,1,0,0,0,0])
  assert.equal(bulges[0],tiny)
  assert.equal(bulges[2],-tiny)
  assert.deepEqual(bulges.slice(3),[0,0,0])
  assert.ok(witness.edge===0 || witness.edge===2)
  const other={...proof,witness:{...witness,edge:2-witness.edge}}
  assert.deepEqual(replayRecovery(raw,graph,other),other)

  verifyRecoveryBase(raw,graph,network,base)
  assert.throws(()=>verifyProjection(raw,graph,network,base),/arc direction/)
  const saturated={points:base.points,bulges:[tiny,1,-tiny,0,0,0]}
  assert.throws(()=>verifyProjection(raw,graph,network,saturated),/bulge rounding/)
})

test('one tick higher, the short arcs round to nonzero bulges without recovery',()=>{
  const {raw,graph}=cut(2n)
  const network=auditNetwork(raw,graph)
  const {projection}=auditRounding(raw,graph)
  assert.deepEqual(projection.bulges,[tiny,1,-tiny,0,0,0])
  verifyProjection(raw,graph,network,projection)
  assert.throws(()=>auditRecovery(raw,graph),/projection was certified/)
  const flat={points:projection.points,bulges:[0,1,0,0,0,0]}
  assert.throws(()=>verifyRecoveryBase(raw,graph,network,flat),/unproved bulge underflow/)
  const low=cut(1n)
  const proof=auditRecovery(low.raw,low.graph)
  assert.throws(()=>replayRecovery(raw,graph,proof),/unproved bulge refusal/)
})

test('replay checks every atom even when a different arc witnesses underflow',()=>{
  const {raw,graph}=cut(1n)
  const {proof}=recover(raw,graph)
  function reject(edit,reason) {
    const bad=structuredClone(proof)
    edit(bad)
    assert.throws(()=>replayRecovery(raw,graph,bad),reason)
  }
  for (const i of [0,2]) {
    const k=proof.bulges[i]
    for (const b of [0,-k,2*k])
      reject(p=>p.bulges[i]=b,/underflow or straight/)
    reject(p=>p.base.bulges[i]=k,/bulge rounding/)
  }
  reject(p=>p.bulges[4]=tiny,/underflow or straight/)
  reject(p=>p.base.bulges[1]=0,/unproved bulge underflow/)
  reject(p=>p.witness.edge=1,/unproved bulge refusal/)
  reject(p=>p.witness.edge=3,/bulge refusal for a line/)
  reject(p=>p.witness.reason='bulge overflow',/unproved bulge refusal/)
  reject(p=>p.result.changed=0,/recovery evidence mismatch/)
})

test('clockwise and counterclockwise angle sources recover on both sides of the seam',async()=>{
  const raw=[-1,1].map(s=>({center:[0,0,0],radius:1,startAngle:0,endAngle:s*tiny,clockwise:s<0}))
  const graph=await computeAlgebraicNetwork(structuredClone(raw))
  const {proof}=recover(raw,graph)
  // Near (1,0) the sign of the directed rise gives the turn independently
  // of source ordering and edge orientation. Each chord rises or falls one tick.
  const y=proof.base.points.map(p=>p[1])
  assert.deepEqual([...y].sort((a,b)=>a-b),[-tiny,0,tiny])
  assert.deepEqual(proof.base.bulges,[0,0])
  for (const [i,{from,to}] of graph.edges.entries()) {
    const rise=y[to]-y[from]
    assert.equal(Math.abs(rise),tiny)
    assert.equal(proof.bulges[i],rise)
  }
})
