import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditRounding,replayRounding} from './algebraic-audit-round.mjs'
import {maximumDeflection} from './algebraic-audit-deflection.mjs'
import {verifyMaximumDeflection} from './algebraic-audit-deflection-proof.mjs'

function checkAngle(witness,cross,dot) {
  let a=cross,b=dot<0n?-dot:dot
  while (b) [a,b]=[b,a%b]
  assert.equal(witness.cross,String(cross/a))
  assert.equal(witness.dot,String(dot/a))
}

// sqrt(2)-1 lies in [1/4,1/2). Find the first binary64 cell whose
// upper midpoint exceeds it by comparing (1 + midpoint)^2 with 2.
function quarterTangent() {
  const d=1n<<54n
  let lo=d/4n,hi=d/2n
  while (lo<hi) {
    const p=(lo+hi)>>1n
    if ((2n*(d+p)+1n)**2n<8n*d*d) lo=p+1n
    else hi=p
  }
  // The chord (1,1) with outgoing bulge -lo/d turns by 2 atan(lo/d).
  const z=d*d-lo*lo,m=2n*d*lo
  return {a:z-m,b:z+m,bulge:Number(lo)/Number(d)}
}

test('128 tangent circular supports and a line attain both maxima at opposite tilts',async()=>{
  const n=32,raw=[[0,-3*n,0,0,3*n]]
  for (const s of [-1,1]) for (let r=1;r<=n;r++) {
    const y=r%2?r:-r
    raw.push([s*r,y,s*Math.sign(y),s*r,-y])
    raw.push({center:[s*(n+r),0,0],radius:n+r,clockwise:r%3===0})
  }
  const input=raw.map(row=>Array.isArray(row)
    ? {start:[row[0],row[1],0],end:[row[3],row[4],0],bulge:row[2]}
    : structuredClone(row))
  const graph=await computeAlgebraicNetwork(input)
  const proof=auditRounding(raw,graph)
  const {projection,tangents:{counts,deflection}}=proof
  const {a,b,bulge}=quarterTangent()
  assert.ok(0n<a && a<b)
  assert.equal(projection.bulges.filter(k=>Math.abs(k)===bulge).length,4*n)
  assert.equal(counts.sameSupportLost,2*n)

  // Align all rays upwards. Each split semicircle contributes one
  // (+a,b) and one (-a,b). The line and full circles stay vertical.
  const tilted=2*n,vertical=2*(2*n+1),degree=2*tilted+vertical
  // Each full circle has one more pair at its far seam.
  assert.equal(counts.parallelBefore,degree*(degree-1)/2+2*n)
  assert.equal(counts.lost,tilted*tilted+2*tilted*vertical)
  function ray(h) {
    const {from,to,uses}=graph.edges[h>>1]
    assert.deepEqual(projection.points[h&1?to:from],[0,0])
    const [x,y]=projection.points[h&1?from:to]
    return {source:uses[0].source,tilt:Math.sign(x*y)}
  }
  for (const kind of ['same','external']) {
    const witness=deflection[kind]
    const [p,q]=witness.pair.map(ray)
    assert.equal(p.source===q.source,kind==='same')
    assert.equal(p.tilt*q.tilt,-1)
    checkAngle(witness,2n*a*b,b*b-a*a)
    // sin(theta) < theta < tan(theta). Both rational endpoints fit
    // inside the reported interval for this tiny double angle.
    const {lo,hi,exponent}=witness.radians
    const scaled=2n*a*b<<BigInt(-exponent)
    assert.ok(BigInt(lo)*(b*b+a*a)<scaled && scaled<BigInt(hi)*(b*b-a*a))
  }
  const copy=structuredClone(proof)
  assert.deepEqual(replayRounding(raw,graph,copy),proof)
  // The numerical angle stays exact even with the wrong support class.
  copy.tangents.deflection.external.pair=deflection.same.pair.slice()
  assert.throws(()=>replayRounding(raw,graph,copy),/rounded evidence mismatch/)
})

// Synthetic directions at one vertex, with singleton twins at the leaves.
// Interleave opposite original senses, visiting supports in reverse order
// on the negative side. Each support has a distinct radius i+1.
function fan(direction) {
  const size=2048,positive=[],negative=[]
  const before=[],original=[],projected=[],carriers=[]
  function append(i,sense) {
    const h=before.length,d=BigInt(i+1)**2n
    const [x,y]=direction(BigInt(i),BigInt(sense))
    const scale=BigInt(sense*(h+1))
    before.push(sense,h+2)
    original.push({k:sense,n:1n,d},{k:-sense,n:1n,d})
    projected.push({x:scale*x,y:scale*y},{x:0n,y:1n})
    carriers.push(i)
    return h
  }
  for (let i=0;i<size;i++) {
    positive[i]=append(i,1)
    negative[size-1-i]=append(size-1-i,-1)
  }
  const proof=maximumDeflection(before,projected,carriers)
  const verify=value=>verifyMaximumDeflection(before,original,projected,value)
  verify(proof)
  return {proof,verify,positive,negative}
}

test('4096 alternating rays align to one direction or two repeated extremes',()=>{
  assert.deepEqual(fan(()=>[4n,3n]).proof,{same:null,external:null})
  const {proof,verify,positive,negative}=fan((i,s)=>[4n,(i%2n?-s:s)*3n])
  // After alignment the only candidates are (4,3) and (4,-3).
  for (const w of [proof.same,proof.external]) checkAngle(w,2n*4n*3n,4n**2n-3n**2n)
  // Either original sense can attain the same external maximum.
  for (const h of [positive[1],negative[2]]) {
    verify({...proof,external:{...proof.external,pair:[positive[0],h]}})
  }
  assert.throws(()=>verify({...proof,external:proof.same}),/wrong deflection class/)
  assert.throws(()=>verify({...proof,external:null}),/missing external deflection/)
})

for (const axis of ['horizontal','vertical']) test('near-antipodal fan along the '+axis+' axis',()=>{
  // P_i=(D,i), Q_j=(-D,j) make angle pi-atan(i/D)-atan(j/D).
  // All P-P and Q-Q angles are acute. Only i=j=0 gives pi, so the
  // external maximum requires {i,j}={0,1}. Rotate to move the order cut.
  const D=1n<<100n
  const {proof,verify,positive:p,negative:q}=fan((i,s)=>axis==='vertical'?[i,-s*D]:[s*D,i])
  checkAngle(proof.same,0n,-1n)
  checkAngle(proof.external,1n,-D)
  assert.deepEqual(proof.same.pair,[p[0],q[0]])
  const [a,b]=proof.external.pair
  assert.ok((a===p[0] && b===q[1]) || (a===p[1] && b===q[0]))

  // A single enclosure works for all four angles, less than one tick
  // apart. Substitute the exact reduced products of real runners-up.
  const radians=proof.same.radians
  verify({...proof,external:{...proof.external,radians}})
  const same={...proof.same,pair:[p[1],q[1]],cross:String(2n*D),dot:String(1n-D*D)}
  const external={...proof.external,pair:[p[0],q[2]],dot:String(-D/2n),radians}
  assert.throws(()=>verify({...proof,same}),/continuation exceeds maximum/)
  assert.throws(()=>verify({...proof,external}),/external deflection exceeds maximum/)
})
