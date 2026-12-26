import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditRounding} from './algebraic-audit-round.mjs'
import {suites} from './algebraic-audit-suites.mjs'

const [mixed]=suites.mixedAngles
const {raw}=Array.from(mixed()).find(c=>c.id==='angle/random/460')
const far=-100000000, A=1, B=1-Number.EPSILON
const abs=x=>x<0n?-x:x
const S=1n<<96n

// Independent Taylor bounds for S*(cos(t),sin(t)), t=n/d. Each sum
// loses <15 units to integer division and the tails are smaller than
// S*1.1^30/30! < 1. Keep the powers and factorials exact.
function direction(n,d) {
  assert.ok(n>=0n && 10n*n<=11n*d)
  let a=S,b=1n,x=0n,y=0n
  for (let i=0n;i<30n;i++) {
    const term=(i&2n)?-a/b:a/b
    if (i&1n) y+=term
    else x+=term
    a*=n
    b*=d*(i+1n)
  }
  return [x,y]
}

// One turn is exactly 2*Math.PI in the input. Bracket mathematical pi
// by checking where sin overtakes cos at a quarter of each candidate.
const P=3797952473636338580787993n,Q=1n<<80n
function tips(origin) {
  const [c,s]=direction(P,4n*Q),[u,v]=direction(P+1n,4n*Q)
  assert.ok(c-s>32n && v-u>32n)
  // Each coordinate is 1-Lipschitz on the unit circle. Allow 1/Q for
  // the phase, 16/S for Taylor, and 8/S for any audited 96-bit proxy.
  const margin=4n*(S/Q+16n+8n)
  function offset(value,bits) {
    const step=S>>bits, nearest=(4n*value+step/2n)/step
    assert.ok(abs(4n*value-nearest*step)+margin<step/2n)
    return Number(nearest)*2**-Number(bits)
  }
  const coords=[A,B].map(angle=>direction(BigInt(angle*2**52)*P,BigInt(Math.PI*2**52)*Q))
  const [[ax,ay],[bx,by]]=coords
  assert.ok(4n*(bx-ax)>2n*margin && 4n*(ay-by)>2n*margin,'both coordinates differ before rounding')
  // Local x and y lie in (2,4). At the distant origin x has step 2^-26.
  return coords.map(([x,y])=>[origin+offset(x,origin===0?51n:26n),offset(y,51n)])
}

async function audit(rows) {
  const graph=await computeAlgebraicNetwork(structuredClone(rows))
  return {graph,...auditRounding(rows,graph)}
}

// The two outgoing rays were opposite on one circle. For a chord D
// pointing away from A, its tangent is parallel to D*(1-i*k)^2.
// Lift coordinates before subtraction and keep even the tiny bulge.
function ray([x,y],[u,v],k) {
  const lift=t=>BigInt(t*2**51)
  const dx=lift(u)-lift(x),dy=lift(v)-lift(y)
  const p=BigInt(k*2**107),q=1n<<107n
  const a=q*q-p*p,b=2n*p*q
  return [a*dx+b*dy,a*dy-b*dx]
}

function checkAngle(same,[x,y],[u,v],nano) {
  const cross=abs(x*v-y*u),dot=-(x*u+y*v)
  assert.ok(cross>0n && dot>0n)
  let a=cross,b=dot
  while (b) [a,b]=[b,a%b]
  assert.equal(same.cross,String(cross/a))
  assert.equal(same.dot,String(dot/a))

  // Check both endpoints against the reconstructed rays by the sign
  // of sin(theta-t), then place the entire proof in one nanoradian.
  const {lo,hi,exponent}=same.radians,scale=1n<<BigInt(-exponent)
  const [c0,s0]=direction(BigInt(lo),scale),[c1,s1]=direction(BigInt(hi),scale)
  assert.ok(cross*(c0-16n)>dot*(s0+16n))
  assert.ok(cross*(c1+16n)<dot*(s1-16n))
  assert.ok(BigInt(lo)*1000000000n>nano*scale)
  assert.ok(BigInt(hi)*1000000000n<(nano+1n)*scale)
}

async function checkCap(rows,origin,nano) {
  const {graph,projection,tangents,topology}=await audit(rows)
  const {points,bulges}=projection
  const tipsByAngle=new Map()
  for (const {source,start,end,bits} of graph.angleBounds) {
    if (source>1) continue
    assert.deepEqual(rows[source].center,[origin,0,0])
    assert.equal(rows[source].radius,4)
    assert.ok(bits>=96)
    tipsByAngle.set(rows[source].startAngle,start)
    tipsByAngle.set(rows[source].endAngle,end)
  }
  const a=tipsByAngle.get(A),b=tipsByAngle.get(B)
  const [p,q]=tips(origin)
  assert.deepEqual([points[a],points[b]],[p,q])
  assert.deepEqual([(q[0]-p[0])*2**51,(q[1]-p[1])*2**51],[origin===0?2:0,-1])

  // Locate both outgoing half-edges geometrically, independent of storage
  // order. The vertical cap points almost due south. The other tangent
  // after alignment is close to (sin(1),-cos(1)), a radian east of south.
  const fan=[]
  for (const [i,{from,to}] of graph.edges.entries()) {
    if (from===a) fan.push({h:2*i,to,k:bulges[i]})
    if (to===a) fan.push({h:2*i+1,to:from,k:-bulges[i]})
  }
  assert.equal(fan.length,2)
  const cap=fan.find(e=>e.to===b),other=fan.find(e=>e.to!==b)
  assert.ok(cap && other,'expected a cap from phase 1 to phase 1-2^-52')
  assert.ok(cap.k<-(2**-55) && cap.k>-(2**-53))
  const {same,external}=tangents.deflection
  assert.equal(external,null)
  assert.deepEqual(same.pair,fan.map(e=>e.h))
  assert.equal(tangents.labels.before[cap.h],-tangents.labels.before[other.h])
  checkAngle(same,ray(p,q,cap.k),ray(p,points[other.to],other.k),nano)
  const sources=e=>graph.edges[e.h>>1].uses.map(u=>u.source).sort()
  assert.deepEqual(sources(other),[0])
  const {cross,dot,radians}=same
  return {topology,previous:points[other.to],sources:sources(cap),angle:{cross,dot,radians}}
}

// Trim the incoming arc to the left seam and keep A->B once. Only
// three vertices and one possible pair remain.
function trimmed(x) {
  const arc=(startAngle,endAngle)=>({center:[x,0,0],radius:4,clockwise:true,startAngle,endAngle})
  return [arc(Math.PI,A),arc(A,B)]
}

test('angle/random/460 needs only the two overlapping arcs at phases 1 and 1-2^-52',async()=>{
  const [first,second]=raw
  assert.equal(first.endAngle,B)
  assert.equal(second.startAngle,A)
  const full=await checkCap(raw,far,1000000013n)
  assert.deepEqual(full.sources,[0,1])
  for (const row of raw) {
    const {same}=(await audit([row])).tangents.deflection
    if (same) assert.ok(BigInt(same.radians.hi)*1000000000n<(1n<<BigInt(-same.radians.exponent)))
  }
  const reduced=await checkCap([first,second],far,999999999n)
  assert.deepEqual(reduced.sources,[0,1])
  assert.deepEqual(reduced.previous,[far-4,0])
  assert.equal(reduced.topology.edges,4)
  const minimal=await checkCap(trimmed(far),far,999999999n)
  assert.deepEqual(minimal.angle,reduced.angle)
})

// Reversing both traversals preserves the bend. Translation gives a
// (2,-1) chord instead of (0,-1), leaving about atan(2)-1 radians.
for (const x of [far,0]) test('two-edge cap and its reversal at x='+x,async()=>{
  const rows=trimmed(x),nano=x===0?107148717n:999999999n
  const result=await checkCap(rows,x,nano)
  assert.deepEqual(result.topology,{vertices:3,edges:2,halfEdges:4,walks:1,faces:1,components:1})
  assert.deepEqual(result.sources,[1])
  assert.deepEqual(result.previous,[x-4,0])
  const reversed=rows.map(r=>({...r,clockwise:!r.clockwise,startAngle:r.endAngle,endAngle:r.startAngle}))
  assert.deepEqual(await checkCap(reversed,x,nano),result)
})
