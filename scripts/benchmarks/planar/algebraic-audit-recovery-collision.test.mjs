import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {suites} from './algebraic-audit-suites.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRecovery,replayRecovery} from './algebraic-audit-recovery.mjs'

function fixture(suite,id) {
  for (const row of suites[suite][0]()) if (row.id===id) return row.raw
  assert.fail(id)
}

async function collision(raw) {
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph)
  const proof=auditRecovery(raw,graph)
  const {base,block,assignment,bulges,result}=proof
  assert.throws(()=>auditRoundedEmbedding(graph,base),/rounded vertex collision/)
  assert.equal(block.kind,'collision')
  assert.equal(result.fixed,'impossible')

  function accept(p) {
    assert.deepEqual(replayRecovery(raw,graph,JSON.parse(JSON.stringify(p))),p)
  }
  function reject(edit,reason,original=proof) {
    const bad=structuredClone(original)
    edit(bad)
    assert.throws(()=>replayRecovery(raw,graph,bad),reason)
  }
  function changes(points,values) {
    const moved=points.filter(([x,y],i)=>x!==base.points[i][0] || y!==base.points[i][1]).length
    const changed=values.filter((b,i)=>b!==base.bulges[i]).length
    return {moved,changed}
  }
  // Hand-built alternatives below have only isolated arcs, lines or
  // intact circles. Their tangent relations are known independently.
  function alternative(points,bulges) {
    const {upper}=verifyRecoveryBase(raw,graph,network,base)
    const drift=recoveryDrift(graph,base,{points,bulges},upper)
    return {...proof,assignment:{kind:'assigned',points},bulges,result:{
      status:'certified',fixed:'impossible',...changes(points,bulges),
      tangents:'preserved',drift,topology:network.topology}}
  }
  accept(proof)
  if (result.status==='certified') {
    assert.equal(assignment.kind,'assigned')
    const {points}=assignment
    assert.deepEqual(auditRoundedEmbedding(graph,{points,bulges}).topology,network.topology)
    assert.deepEqual(result.topology,network.topology)
    assert.deepEqual({moved:result.moved,changed:result.changed},changes(points,bulges))
  }
  return {graph,network,proof,accept,reject,alternative}
}

// At +/-2^29 the inward spacing is half the outward one. The radius
// 2^-48 puts both exact quarter tips strictly inside the center cell.
const X=2**29,inner=2**-24,outer=2**-23,center=[X,-X]
const step=2**-54 // spacing at tan(pi/8) = sqrt(2)-1
for (const suffix of ['','/reverse']) test('hidden quarter admits alternative one-step embeddings'+suffix,async()=>{
  const raw=fixture('angles','angle/support/hidden/quarter'+suffix)
  const {graph,proof,accept,alternative}=await collision(raw)
  const {base,witness,assignment,bulges,result}=proof
  assert.equal(witness.reason,'rounded vertex collision')
  assert.deepEqual(witness.point,center)
  assert.deepEqual(base.points,[center,center])
  assert.equal(result.status,'certified')
  assert.notDeepEqual(assignment.points[0],assignment.points[1])
  for (const [x,y] of assignment.points) {
    assert.ok([X-inner,X,X+outer].includes(x))
    assert.ok([-X-outer,-X,-X+inner].includes(y))
  }
  // Square the two exact rounding midpoints after adding one.
  const [k]=base.bulges,d=1n<<55n,n=d+BigInt(Math.abs(k)*2**55)
  assert.ok((n-1n)**2n<2n*d*d && 2n*d*d<(n+1n)**2n)
  assert.equal(Math.sign(k),raw[0].clockwise===graph.edges[0].uses[0].reverse?1:-1)
  assert.ok([k-step,k,k+step].includes(bulges[0]))
  assert.equal(result.tangents,'preserved')

  // A single arc with distinct tips has no other edge to hit. Move
  // only one tip, independently of which images the search selected.
  for (const [tip,b] of [[[X-inner,-X+inner],k-step],[[X+outer,-X-outer],k+step]]) {
    const other=alternative([center,tip],[b])
    accept({...other,witness:{...witness,vertices:[...witness.vertices].reverse()}})
  }
})

test('collision replay binds the nearest cell, distinct images, arc turn and conclusion',async()=>{
  const {proof,reject}=await collision(fixture('angles','angle/support/hidden/quarter'))
  const [k]=proof.base.bulges
  reject(p=>p.witness.point[0]+=outer,/coordinate rounding/)
  reject(p=>p.base.points[0][0]+=outer,/coordinate rounding/)
  reject(p=>p.block.vertices=[0,0],/fixed vertex obstruction/)
  reject(p=>p.assignment.points=[center,center],/repeated image/)
  // These look close enough under a symmetric absolute tolerance.
  for (const tip of [[X-outer,-X],[X,-X+outer]])
    reject(p=>p.assignment.points=[center,tip],/outside neighborhood/)
  reject(p=>p.bulges[0]=-k,/arc sign or type/)
  reject(p=>p.bulges[0]=k+2*step,/non-adjacent bulge/)
  reject(p=>p.result.moved++,/recovery evidence mismatch/)
  reject(p=>{
    p.assignment={kind:'crowded',vertices:[0,1]}
    p.bulges=null
    p.result={status:'crowded',fixed:'impossible'}
  },/Hall inequality/)
})

test('a collision and an underflow can witness the same refusal beside a straight line',async()=>{
  const raw=[...fixture('angles','angle/support/hidden/half-min/reverse'),[0,0,0,1,0]]
  const {graph,proof,accept,reject,alternative}=await collision(raw)
  const arc=graph.edges.findIndex(e=>e.uses[0].source===0),line=1-arc
  const {from,to,uses:[{reverse}]}=graph.edges[arc]
  const tiny=(reverse?1:-1)*Number.MIN_VALUE
  assert.equal(proof.result.status,'certified')
  assert.deepEqual(proof.base.bulges,[0,0])
  assert.equal(proof.bulges[arc],tiny)
  assert.equal(proof.bulges[line],0)
  accept({...proof,witness:{reason:'rounded vertex collision',vertices:[from,to],point:center}})
  accept({...proof,witness:{reason:'bulge underflow',edge:arc}})
  // Both signs of the least subnormal are legal neighbors of zero.
  const origin=proof.base.points.findIndex(([x,y])=>x===0 && y===0)
  const points=proof.assignment.points.slice()
  points[origin]=[-Number.MIN_VALUE,Number.MIN_VALUE]
  accept(alternative(points,proof.bulges))
  reject(p=>p.assignment.points[origin]=[0,2*Number.MIN_VALUE],/outside neighborhood/)
  for (const b of [0,-tiny,2*tiny])
    reject(p=>p.bulges[arc]=b,/incorrect underflow or straight recovery/)
  reject(p=>p.bulges[line]=tiny,/incorrect underflow or straight recovery/)
})

const shells=fixture('circles','shells')
const [O]=shells[0].center,Q=2**-26

test('separating four seam tips can preserve nesting or create a non-vertex tangency',async()=>{
  const {graph,proof,accept,reject,alternative}=await collision(shells.slice(0,2))
  function diameters(...rows) {
    const points=[]
    for (const [source,[y,z]] of rows.entries()) {
      const {from,to}=graph.edges.find(e=>e.uses[0].source===source)
      points[from]=[O-Q,O+y*Q]
      points[to]=[O+Q,O+z*Q]
    }
    return points
  }
  // A diagonal and a horizontal diameter give concentric radii sqrt(2)Q and Q.
  const nested=alternative(diameters([-1,1],[0,0]),proof.base.bulges)
  accept(nested)
  // Two horizontal diameters at +/-Q leave the same peak drift. Their
  // circles touch at (O,O), strictly inside both semicircular spans.
  const points=diameters([-1,-1],[1,1]),reason='rounded non-vertex contact'
  const touching=alternative(points,proof.base.bulges)
  assert.deepEqual(touching.result,nested.result)
  assert.throws(()=>auditRoundedEmbedding(graph,{points,bulges:proof.base.bulges}),/non-vertex contact/)
  reject(p=>p.assignment.points=points,/recovery evidence mismatch/,nested)
  accept({...touching,result:{status:'unresolved',fixed:'impossible',reason}})
})

async function crowded(raw) {
  // Two seam tips per disjoint or concentric circle. All radii are
  // below half a step and all centers share the same three y rows.
  const sample=await collision(raw)
  const {base,assignment,bulges,result,witness}=sample.proof
  for (const c of raw) assert.ok(c.radius<Q/2 && c.center[1]===O)
  assert.equal(sample.network.topology.components,raw.length)
  const xs=raw.flatMap(c=>[c.center[0],c.center[0]]).sort((a,b)=>a-b)
  assert.deepEqual(base.points.map(p=>p[0]).sort((a,b)=>a-b),xs)
  assert.ok(base.points.every(p=>p[1]===O))
  assert.equal(witness.reason,'rounded vertex collision')
  assert.equal(result.status,'crowded')
  assert.equal(bulges,null)
  assert.equal(assignment.kind,'crowded')
  const ids=assignment.vertices,columns=new Set()
  assert.equal(new Set(ids).size,ids.length)
  for (const i of ids) {
    assert.ok(Number.isInteger(i) && i>=0 && i<xs.length)
    const [x]=base.points[i]
    for (const u of [x-Q,x,x+Q]) columns.add(u)
  }
  assert.ok(3*columns.size<ids.length)
  return sample
}

test('twelve seam tips share nine sites and any ten certify the obstruction',async()=>{
  const {proof,accept,reject}=await crowded(shells)
  const ids=proof.base.points.map((_,i)=>i)
  assert.equal(ids.length,12)
  const ten=ids.slice(0,10).reverse()
  accept({...proof,witness:{...proof.witness,vertices:[3,7]},block:{kind:'collision',vertices:[11,10]},
    assignment:{kind:'crowded',vertices:ten}})
  reject(p=>p.assignment.vertices=ten.slice(1),/Hall inequality/)
  reject(p=>p.assignment.vertices=[...ten,ten[0]],/repeated vertex index/)
  reject(p=>p.assignment.vertices=[...ten,ids.length],/vertex index/)
  reject(p=>p.bulges=p.base.bulges,/invalid crowded recovery/)
  reject(p=>p.block=null,/invalid crowded recovery/)
  reject(p=>p.result.status='unresolved',/recovery evidence mismatch/)
})

test('overlapping neighborhoods require a strict Hall deficit for the submitted subset',async()=>{
  const shift=(c,i)=>({...c,center:[O+i*Q,O,0]})
  const raw=[...shells.slice(0,3),...shells.slice(0,4).map(c=>shift(c,1)),shift(shells[0],5)]
  const {proof,accept,reject}=await crowded(raw)
  const group=x=>proof.base.points.flatMap(([u],i)=>u===x?[i]:[])
  const a=group(O),b=group(O+Q),far=group(O+5*Q)
  // Six and eight fit separately. Together they have four columns,
  // hence twelve sites. Replacing one tip by a remote one adds nine.
  const twelve=[...a,...b.slice(0,6)]
  accept({...proof,assignment:{kind:'crowded',vertices:[...twelve,b[6]]}})
  for (const bad of [twelve,[...twelve,far[0]]])
    reject(p=>p.assignment.vertices=bad,/Hall inequality/)
  reject(p=>p.block.vertices=[a[0],b[0]],/fixed vertex obstruction/)
  reject(p=>p.witness={reason:'rounded vertex collision',vertices:[a[0],b[0]],point:[O,O]},
    /coordinate rounding/)
})
