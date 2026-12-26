import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {binary} from './algebraic-audit-geometry.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {refineDrift,replayDrift} from './algebraic-audit-sweep-refine.mjs'

const {raw:rows}=Array.from(mixedAngleCases(486)).find(row=>row.id==='angle/random/485')
const topology={vertices:26,edges:27,halfEdges:54,components:3,walks:7,faces:5}
const json=x=>JSON.parse(JSON.stringify(x))
const orders=[[...rows.keys()],[8,10,5,9,2,0,6,4,7,1,3],[3,7,1,6,0,9,10,8,5,2,4]]

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  return {...a,clockwise:!a.clockwise,startAngle:a.endAngle,endAngle:a.startAngle}
}

const sub=([x,y],[u,v])=>[x-u,y-v]
const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v
function ticks(x) {
  const [n,e]=binary(x)
  return n<<BigInt(e+1074)
}

// Trace the sole straight source in input direction. Its two interior
// triangle sides separate a one-edge tail from a two-edge tail.
function inspectChord(raw,graph,{points,bulges}) {
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  const fans=points.map(()=>[]),next=new Map()
  for (const [i,{from,to,uses}] of graph.edges.entries()) {
    fans[from].push(2*i)
    fans[to].push(2*i+1)
    for (const {source,reverse} of uses) {
      const a=raw[source],turn=Array.isArray(a)?Math.sign(a[2]):a.clockwise?-1:1
      assert.equal(Math.sign(bulges[i]),reverse && turn?-turn:turn)
      if (!turn) next.set(reverse?to:from,reverse?from:to)
    }
  }
  const ends=new Set(next.values())
  const line=[...next.keys()].filter(v=>!ends.has(v))
  assert.equal(line.length,1)
  for (let i=0;i<5;i++) line.push(next.get(line[i]))
  assert.equal(next.size,5)
  assert.equal(new Set(line).size,6)
  assert.deepEqual(line.map(v=>fans[v].length),[1,4,4,4,4,1])

  const triangles=graph.walks.filter(w=>w.length===3)
  const shared=triangles[0].find(h=>triangles[1].includes(h^1))
  assert.ok(Number.isInteger(shared) && bulges[shared>>1])
  const middle=line.findIndex(v=>v===at(shared) || v===at(shared^1))
  assert.ok(middle===2 || middle===3)
  for (const [i,v] of line.entries()) {
    const count=triangles.filter(w=>w.some(h=>at(h)===v)).length
    assert.equal(count,Math.max(0,2-Math.abs(i-middle)))
  }

  // Subtract on the exact grid, then rotate the outgoing chord by
  // -2 atan(k). Each crossing must have two opposite transverse rays.
  const xy=points.map(p=>p.map(ticks)),q=1n<<1074n
  const axis=sub(xy[line.at(-1)],xy[line[0]])
  const transverse=[]
  for (const [i,v] of line.entries()) {
    if (!i) continue
    const d=sub(xy[v],xy[line[i-1]])
    assert.equal(cross(axis,d),0n)
    assert.ok(dot(axis,d)>0n)
    if (i===5) break
    const rays=fans[v].filter(h=>bulges[h>>1]).map(h=>{
      transverse.push(h>>1)
      const [x,y]=sub(xy[at(h^1)],xy[v])
      const p=ticks(bulges[h>>1])*(h%2?-1n:1n),c=q*q-p*p,s=2n*p*q
      return [c*x+s*y,c*y-s*x]
    })
    assert.equal(rays.length,2)
    assert.equal(cross(...rays),0n)
    assert.ok(cross(axis,rays[0])*cross(axis,rays[1])<0n)
  }
  const tips=transverse.flatMap(i=>{
    const {from,to}=graph.edges[i]
    return [from,to].filter(v=>fans[v].length===1)
  })
  assert.equal(tips.length,2)
  return {line,middle,transverse,tips}
}

// This bracket is for the maximum extra motion at corresponding
// parameters, measured from the verified nearest projection.
function intervalCheck(graph,{base,candidate,result}) {
  const {extra}=result.drift
  const interval=refineDrift(graph,base,candidate,extra)
  const replay=p=>replayDrift(graph,base,candidate,json(p))
  assert.deepEqual(replay(interval),interval)
  const units=d=>BigInt(d.mantissa)<<BigInt(d.exponent+4096)
  const lo=units(interval.lower),hi=units(interval.upper)
  assert.ok(interval.witness && lo>0n && lo<hi && hi<=units(extra))
  assert.ok((hi-lo)*256n<=units(extra))
  assert.throws(()=>replay({...interval,upper:interval.lower}),/unverified upper/)
  assert.throws(()=>replay({...interval,lower:interval.upper}),/invalid lower witness/)
}

function bump(x) {
  const bits=new DataView(new ArrayBuffer(8))
  bits.setFloat64(0,x)
  bits.setBigUint64(0,bits.getBigUint64(0)+1n)
  return bits.getFloat64(0)
}

for (const [index,order] of orders.entries()) for (const reverse of [false,true]) {
  test(`mixed angle 485 full pendant embedding, order ${index}, reverse ${reverse}`,async()=>{
    const raw=order.map(i=>reverse?flip(rows[i]):rows[i])
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const proof=auditSweep(raw,graph)
    const {base,path,candidate,result}=proof
    assert.equal(result.status,'constructed')
    assert.equal(result.size,7)
    assert.deepEqual(result.topology,topology)
    assert.deepEqual(graph.walks.map(w=>w.length).sort((a,b)=>a-b),[2,2,3,3,4,5,35])
    const {line,middle,transverse,tips}=inspectChord(raw,graph,candidate)
    const replay=p=>replaySweep(raw,graph,json(p))
    assert.deepEqual(replay(proof),proof)
    const back={...proof,path:path.toReversed().map(h=>h^1)}
    assert.deepEqual(replay(back),back)
    intervalCheck(graph,proof)
    if (index || reverse) return

    const {upper}=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
    function bind(image) {
      const drift=recoveryDrift(graph,base,image,upper)
      return {...proof,candidate:image,result:{...result,drift}}
    }
    const {points,bulges}=candidate
    const rotated=bind({points:points.map(([x,y])=>[-y||0,x]),bulges})
    assert.deepEqual(replay(rotated),rotated)
    intervalCheck(graph,rotated)
    const stale=json(proof)
    stale.result.topology.faces++
    assert.throws(()=>replay(stale),/sweep evidence mismatch/)
    assert.throws(()=>replay({...rotated,result}),/sweep evidence mismatch/)

    // A one-ULP tilt leaves the face walks intact. Recompute the drift
    // so that rejection specifically requires the signed tangent ties.
    function rejectTilt(image) {
      assert.deepEqual(auditRoundedEmbedding(graph,image).topology,topology)
      assert.throws(()=>replay(bind(image)),/tangent label mismatch after/)
    }
    function tilt(vertex,anchor) {
      const p=points[vertex],d=p[0]===points[anchor][0]?0:1
      rejectTilt({points:points.with(vertex,p.with(d,bump(p[d]))),bulges})
    }
    for (const v of line) tilt(v,v===line[0]?line.at(-1):line[0])
    for (const v of tips) {
      const edge=graph.edges.find(e=>e.from===v || e.to===v)
      tilt(v,edge.from===v?edge.to:edge.from)
    }
    for (const i of new Set(transverse))
      rejectTilt({points,bulges:bulges.with(i,bump(bulges[i]))})

    // Move an isolated arc across one half of the split chord. It has
    // no tangent ties, so the embedding check must detect the contact.
    const i=graph.walks.find(w=>w.length===2)[0]>>1
    const {from,to}=graph.edges[i]
    const [x,y]=points[line[middle]],[u,v]=points[line[middle+1]]
    const a=(x+u)/2,b=(y+v)/2,dx=(u-x)/2,dy=(v-y)/2
    const crossed=bind({points:points.with(from,[a-dy,b+dx]).with(to,[a+dy,b-dx]),
      bulges:bulges.with(i,Math.sign(bulges[i])/2)})
    assert.throws(()=>replay(crossed),error=>{
      assert.match(error.message,/rounded non-vertex contact/)
      assert.ok(error.witness.edges.includes(i))
      return true
    })
  })
}
