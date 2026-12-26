import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork,computeAlgebraicNetworkRegion} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditRegion} from './algebraic-audit-region.mjs'

function request(first,second,clockwise) {
  const circle={center:[0,0,0],radius:3,clockwise}
  const a={...circle,startAngle:Math.PI,endAngle:first*Math.PI/180,endAngleDegrees:first}
  const b={...circle,startAngle:a.endAngle,endAngle:Math.PI}
  if (second!==undefined) {
    b.startAngle=second*Math.PI/180
    b.startAngleDegrees=second
  }
  return {operation:'union',operands:[
    {fillRule:'nonzero',curves:[a,b]},{fillRule:'evenodd',curves:[]},
  ]}
}

// Equality of the normalized degree and unannotated radian turns in
// [30,90] is d*(2*pi_binary64) == (d*pi_binary64/180)_binary64 * 360.
// The two operands of this comparison are scaled to integers exactly.
function samePhase(d) {
  const integer=x=>BigInt(x*2**53)
  return BigInt(d)*integer(2*Math.PI)===integer(d*Math.PI/180)*360n
}

test('identical and wrapped degree phases join even with different radian encodings',async()=>{
  assert.ok(samePhase(45) && samePhase(72))
  for (const [a,b,count] of [[30,390,0],[60,-300,0],[69,429,1],[45,undefined,0],[72,undefined,1]]) {
    for (const clockwise of [false,true]) {
      const input=request(a,b,clockwise)
      const result=await computeAlgebraicNetworkRegion(structuredClone(input))
      const proof=auditRegion(input,result)
      const [,p,q]=proof.network.angles
      assert.deepEqual(p.evidence.turn,q.evidence.turn)
      assert.equal(p.id,q.id)
      assert.equal(proof.joins.length,count)
      assert.deepEqual(proof.windings,[[0,0],[clockwise?-1:1,0]])
      assert.deepEqual(proof.boundaryUpper,{mantissa:'0',exponent:0})
    }
  }
})

test('expected refusals / equal radians with unequal phases leave an open operand',async()=>{
  for (const d of [30,60,69]) assert.ok(!samePhase(d))
  for (const [a,b] of [[30],[60],[69],[47,47.00000000000001],[30,30-2**-48],[Number.MIN_VALUE]]) {
    for (const clockwise of [false,true]) {
      const input=request(a,b,clockwise),raw=input.operands[0].curves
      assert.equal(raw[0].endAngle,raw[1].startAngle)
      // Generate an ordinary network and verify that it is valid, then
      // submit it as a forged closed region. Some drawings have an actual
      // bounded cell but the two source chains still fail to close.
      const network=await computeAlgebraicNetwork(structuredClone(raw))
      const [,p,q]=auditNetwork(raw,network).angles
      assert.notDeepEqual(p.evidence.turn,q.evidence.turn)
      assert.notEqual(p.id,q.id)
      const forged={schema:'kjdraw.algebraic-network-region.v1',operation:'union',network,
        operands:[{fillRule:'nonzero',count:2},{fillRule:'evenodd',count:0}],filledFaces:[],loops:[]}
      assert.throws(()=>auditRegion(input,forged),/open directed operand/)
      await assert.rejects(computeAlgebraicNetworkRegion(structuredClone(input)),error=>
        error.details?.status==='refused' && error.details.code==='invalid_input' &&
        /open directed chain/.test(error.details.reason))
    }
  }
})
