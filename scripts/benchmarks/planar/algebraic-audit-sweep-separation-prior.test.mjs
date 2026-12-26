import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditSweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'

const rim=[[0,-25,0.5,24,7],[24,7,0.75,-24,7],[-24,7,0.5,0,-25]]
const one={mantissa:'1',exponent:0}
const ticks=d=>BigInt(d.mantissa)<<BigInt(7216+d.exponent)
const delta=ticks({mantissa:'1',exponent:-70})
const json=x=>JSON.parse(JSON.stringify(x))

async function sample(sign,degrees) {
  const arc={center:[sign*2**-70,100,0],radius:2,clockwise:false,
    startAngle:0,startAngleDegrees:0,endAngle:degrees*Math.PI/180,endAngleDegrees:degrees}
  const raw=[...rim,arc]
  const graph=await computeAlgebraicNetwork(raw.map(c=>Array.isArray(c)?
    {start:[c[0],c[1],0],bulge:c[2],end:[c[3],c[4],0]}:structuredClone(c)))
  const network=auditNetwork(raw,graph)
  assert.deepEqual(network.angles[1].evidence.turn,degrees===180?['1','2']:['23','120'])
  assert.equal(network.angles[1].evidence.exact,degrees===180)
  const original=auditSweep(raw,graph)
  assert.equal(original.result.status,'preserved')
  const {base}=original
  const prior=verifyRecoveryBase(raw,graph,network,base)
  const candidate={points:base.points.map(([x,y])=>[y>50?x+1:x,y]),bulges:base.bulges}
  const drift=recoveryDrift(graph,base,candidate,prior.upper)
  const proof={...original,candidate,result:{...original.result,status:'constructed',drift}}
  const band=bracketHausdorff(raw,graph,proof)
  const read=b=>replayHausdorff(raw,graph,json(proof),json(b))
  assert.deepEqual(read(band),band)
  assert.deepEqual(band.separation.radius,one)
  assert.deepEqual(band.paired.upper,one)
  assert.equal(ticks(band.lower),ticks(one)-ticks(prior.upper))
  assert.equal(ticks(band.upper),ticks(one)+ticks(prior.upper))
  assert.throws(()=>read({...band,lower:one}),{code:'ERR_ASSERTION'})
  assert.throws(()=>read({...band,upper:one}),{code:'ERR_ASSERTION'})
  return {base,candidate,band}
}

test('coincident binary64 projections straddle the unit distance in the original drawings',async()=>{
  const minus=await sample(-1,180),plus=await sample(1,180)
  assert.deepEqual(minus.base,plus.base)
  assert.deepEqual(minus.candidate,plus.candidate)
  // The exact upper semicircles differ by a horizontal translation.
  // Their rightmost tips attain the translation length. The unchanged
  // rim below y=26 cannot be nearer to either tip at y=100.
  for (const [sign,{base,band}] of [[-1n,minus],[1n,plus]]) {
    assert.deepEqual(base.points.filter(([,y])=>y===100),[[-2,100],[2,100]])
    assert.equal(base.bulges[3],1)
    const truth=ticks(one)-sign*delta
    assert.ok(ticks(band.lower)<=truth && truth<=ticks(band.upper))
    assert.equal(truth>ticks(one),sign<0n)
  }
})

test('a moving 69-degree tip retains its projection allowance in both directions',async()=>{
  const {candidate,band}=await sample(-1,69)
  // The candidate contains (3,100). Every point of the original arc
  // has x <= 2-2^-70. The distant rim cannot decrease this lower bound.
  assert.ok(candidate.points.some(([x,y])=>x===3 && y===100))
  assert.ok(ticks(band.upper)>=ticks(one)+delta)
})
