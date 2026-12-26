import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {suites} from './algebraic-audit-suites.mjs'
import {auditRecovery,replayRecovery} from './algebraic-audit-recovery.mjs'
import {verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'
import {projectedLabels} from './algebraic-audit-tangent-labels.mjs'
import {exactFrame,reframeRecovery} from './algebraic-span-frame.mjs'

const tiny=Number.MIN_VALUE,limit=1e9
// Decode the unnormalized significand and exponent directly from the
// binary64 word. A floating round trip alone can conceal a lost bit.
function units(x) {
  const word=new BigUint64Array(new Float64Array([Math.abs(x)]).buffer)[0]
  const exp=word>>52n,frac=word&((1n<<52n)-1n)
  const n=exp?((1n<<52n)+frac)<<(exp-1n):frac
  return x<0?-n:n
}

function check(points,expected) {
  const original=structuredClone(points)
  const frame=exactFrame(points)
  assert.deepEqual(points,original)
  assert.equal(frame.divisor,expected)
  assert.equal(frame.points.length,points.length)
  for (const [i,p] of points.entries()) for (const j of [0,1]) {
    const o=frame.origin[j],v=frame.points[i][j]
    assert.ok(Math.abs(v)<=limit && Number.isFinite(o))
    assert.equal(units(v)*BigInt(frame.divisor)+units(o),units(p[j]))
    assert.ok(v*frame.divisor+o===p[j])
  }
  return frame
}

test('prefer the original frame, then translate only the overflowing axis',()=>{
  const points=[[limit,-limit],[tiny,-0],[0,tiny]]
  assert.deepEqual(check(points,1),{origin:[0,0],divisor:1,points})
  const vertical=check([[-tiny,limit+2**-23],[0,limit]],1)
  assert.equal(vertical.origin[0],0)
  assert.deepEqual(vertical.points.map(p=>p[0]),[-tiny,0])
  const horizontal=check([[2*limit,-tiny],[0,0]],1)
  assert.equal(horizontal.origin[1],0)
  for (const invalid of [[NaN,0],[0,Infinity],[1],[0,1,2],null])
    assert.throws(()=>exactFrame([invalid]),/invalid frame coordinate/)
})

test('the two turns endpoints admit an exact translation away from the obvious offsets',()=>{
  const points=[[-2e9,1e9],[-292893218.8134531,292893218.8134518],
    [-292893218.8134506,1707106781.1865456]]
  for (const sign of [1,-1]) for (const order of [points,points.toReversed()]) {
    const frame=check(order.map(([x,y])=>[sign*x,sign*y]),1)
    assert.equal(frame.origin[0],-sign*limit)
    assert.notEqual(Math.abs(frame.origin[1]),limit)
  }
})

test('halving is uniform and refuses odd subnormal ticks and excessive spans',()=>{
  const points=[[-2e9,2*tiny],[2e9,-2*tiny]]
  const frame=check(points,2)
  assert.deepEqual(frame.points,[[-limit,tiny],[limit,-tiny]])
  assert.equal(exactFrame([[-2e9,0],[2e9+2**-22,0]]),null)
  assert.equal(exactFrame([[-2e9,0],[2e9,tiny]]),null)
  // An origin inside the allowed window would place the two values
  // close to opposite limits. Their exact difference is an odd number
  // of minimum ticks, impossible there or after division by two.
  for (const sign of [-1,1])
    assert.equal(exactFrame([[sign*2e9,1],[sign*tiny,1]]),null)
})

test('the original six frames and eight new one-step proofs stay distinct',async()=>{
  let original=0,replaced=0
  for (const suite of ['circles','angles']) for (const {id,raw} of suites[suite][0]()) {
    const name=id.replace(/\/reverse$/,'')
    if (name!=='center-limit' && !/^angle\/support\/large\/(half-min|micro-cross|near-turn|micro-gap|invisible-gap|invisible-closure)$/.test(name))
      continue
    const graph=await computeAlgebraicNetwork(structuredClone(raw))
    const network=auditNetwork(raw,graph)
    const proof=auditRecovery(raw,graph,{preferTangents:false}),copy=structuredClone(proof)
    const updated=reframeRecovery(raw,graph,network,proof)
    assert.deepEqual(proof,copy)
    if (exactFrame(proof.assignment.points)) {
      original++
      assert.equal(updated,null)
      continue
    }
    replaced++
    assert.equal(updated.result.status,'certified')
    assert.deepEqual(updated.bulges,proof.bulges)
    assert.deepEqual(updated.base,proof.base)
    assert.notDeepEqual(updated.assignment.points,proof.assignment.points)
    assert.deepEqual(replayRecovery(raw,graph,JSON.parse(JSON.stringify(updated))),updated)
    const frame=check(updated.assignment.points,1)
    const {bulges}=updated
    const image={points:updated.assignment.points,bulges}
    const labels=projectedLabels(graph,image)
    const before=verifyProjectedLabels(graph,image,labels)
    const after=verifyProjectedLabels(graph,{points:frame.points,bulges},labels)
    for (const [i,{x,y}] of before.entries()) {
      const {x:u,y:v}=after[i]
      assert.equal(x*v-y*u,0n)
      assert.ok(x*u+y*v>0n)
    }
    const altered=structuredClone(proof)
    altered.result.drift.upper.mantissa='0'
    assert.throws(()=>reframeRecovery(raw,graph,network,altered),/recovery evidence mismatch/)
  }
  assert.deepEqual([original,replaced],[6,8])
})
