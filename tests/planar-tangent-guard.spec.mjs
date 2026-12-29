import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

// Exercise two legitimate rounding boxes for an abstract t a distance
// 1/(3*2^393216) from 1/4. This tests the interval contract, not a claim
// that a binary64 source angle realizes that value.
const base=new URL('../packages/kjdraw-sdk/src/geometry/',import.meta.url)
const intervals=new URL('angular-interval.js',base).href
const audit=new URL('network-tangent.js',base).href
let sign=1n,midpoint=false,corrupt=false
const depths=[],auditWork=[]
const hook=registerHooks({load(url,ctx,next){
  if (url!==intervals && url!==audit) return next(url,ctx)
  const source=url===audit
    ? 'export const auditTangent=(n,d,b)=>globalThis.kjGuard(b,true)'
    : ['adaptive','witness','contact'].map(f=>
        'export const '+f+'HalfAngleInterval=(n,d,b)=>globalThis.kjGuard(b,false)').join('\n')
  return {format:'module',shortCircuit:true,source}
}})
const {AngularCuts,RefineAngle,normalizedArcPhase}=await import(new URL('angular-cuts.js',base))
const {checkSourceMotion}=await import(new URL('network-motion.js',base))
const {compare}=await import(new URL('arc-certificate.js',base))
hook.deregister()

function wall(q,offset,work) {
  const s=1n<<BigInt(work),t=(s>>2n)+offset
  const c=s*s-t*t,h=2n*t*s
  return {a:[c,-h,-c,h][q],b:0n,r:0n,w:s*s+t*t}
}

function run(q,bits,fixed) {
  const angle=q*90+31,start=angle*Math.PI/180,stop=(q+1)*Math.PI/2
  const key=normalizedArcPhase(start,angle).toString(16)
  const barriers=fixed && new Map([[key,fixed]])
  const owner=new AngularCuts(0,bits,0n,0n,1n,undefined,24576,true,undefined,barriers)
  const rows=owner.split(0,start,stop,false,angle,(q+1)*90).map(trim=>({trim,ring:0}))
  const arc={startAngle:start,endAngle:stop,center:[0,0,0],radius:1,clockwise:false,
    startAngleDegrees:angle,endAngleDegrees:(q+1)*90}
  const tip=rows[0].trim.start
  const b=owner.motionBounds(tip)
  assert.equal(b.bits,bits)
  if (fixed) {
    assert.equal(compare(b.low,fixed),q<2?Number(sign):-Number(sign))
    assert.equal(compare(b.high,fixed),q<2?Number(sign):-Number(sign))
  }
  return {b,check:()=>checkSourceMotion([arc],0,rows)}
}

test('independent rounding may straddle a dyadic cut on either side of the true direction',t=>{
  t.after(()=>{delete globalThis.kjGuard})
  globalThis.kjGuard=(work,independent)=>{
    const m=1n<<BigInt(work-2)
    if (!independent) depths.push(work)
    if (independent) auditWork.push(work)
    if (independent && work>393216 && !corrupt) {
      const n=(1n<<BigInt(work-393216))/3n
      return sign>0n ? {lo:m+n,hi:m+n+1n} : {lo:m-n-1n,hi:m-n}
    }
    if (independent || (midpoint && work===192))
      return {lo:m-1n,hi:m+1n}
    return sign>0n ? {lo:m,hi:m+1n} : {lo:m-1n,hi:m}
  }
  for (const q of [0,1,2,3]) for (sign of [-1n,1n]) {
    for (midpoint of [false,true]) {
      const {b,check}=run(q,96)
      const cut=wall(q,0n,96)
      assert.ok(compare(b.low,cut)<0 && compare(b.high,cut)>0)
      check()
    }
    midpoint=false
    // A bound on the remote side of the proxy must survive redirection.
    run(q,24576,wall(q,sign,24576)).check()
  }
  sign=1n
  depths.length=0
  run(0,24576,wall(0,2n,49152)).check()
  assert.ok(depths.includes(98304))
  // No passing a contact inside the true-direction interval.
  depths.length=0
  assert.throws(()=>run(0,24576,wall(0,1n,393216)),RefineAngle)
  assert.equal(depths.at(-1),393216)
  // At the ceiling only a strictly separated raw interval may survive.
  // Keep the independent decision mandatory in this fallback.
  const near=wall(0,2n,393216)
  const {check}=run(0,24576,near)
  auditWork.length=0
  check()
  assert.deepEqual(auditWork.slice(-2),[393216,397312])
  assert.equal(Math.max(...depths),393216)
  // Deliberately keep returning a box around the wrong grid boundary.
  // A malformed provider must never cause an unchecked success.
  corrupt=true
  assert.throws(check,e=>e.details?.code==='precision_exhausted' &&
    e.details.reason==='independent angular isolation budget')
})
