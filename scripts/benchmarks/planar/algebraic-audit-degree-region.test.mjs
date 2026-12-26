import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork,computeAlgebraicNetworkRegion} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditRegion} from './algebraic-audit-region.mjs'
import {verifyRegionSelection} from './algebraic-audit-region-proof.mjs'
import {auditRounding,replayRounding,auditRoundingRefusal,verifyRoundingRefusal} from './algebraic-audit-round.mjs'

const options={degreeMode:'sdk'}
const huge=2**1023
// 2^1023 mod 360 = 8. Use exact integer reduction for these overflow
// witnesses, and keep the ordinary conversion for small degree tags.
const rad=d=>(Math.abs(d)===huge ? Number(BigInt(d)%360n) : d)*Math.PI/180
const arc=(a,b,r=1)=>({center:[0,0,0],radius:r,clockwise:false,
  startAngleDegrees:a,endAngleDegrees:b,startAngle:rad(a),endAngle:rad(b)})
const wire=value=>JSON.parse(JSON.stringify(value))
const mismatch=/degree\/radian mismatch/

test('rounding and proof replay preserve the requested SDK degree range',async()=>{
  for (const [a,b] of [[huge,90],[-huge,huge]]) {
    const raw=[arc(a,b)]
    const graph=wire(await computeAlgebraicNetwork(raw))
    const proof=auditRounding(raw,graph,options)
    assert.deepEqual(replayRounding(raw,graph,proof,options),proof)
    const extra={...proof,projection:{...proof.projection,certified:false}}
    assert.throws(()=>replayRounding(raw,graph,extra,options),/rounded evidence mismatch/)
    assert.throws(()=>auditRounding(raw,graph),mismatch)
    assert.throws(()=>replayRounding(raw,graph,proof),mismatch)
    const reduced=[arc(a<0?-8:8,b===huge?8:b)]
    const reference=wire(await computeAlgebraicNetwork(reduced))
    assert.deepEqual(proof,auditRounding(reduced,reference))
    const invalid=[{...raw[0],startAngle:0}]
    assert.throws(()=>auditRounding(invalid,{...graph,sources:invalid},options),mismatch)
  }
})

test('a subnormal cross-seam trim retains the actual projection failure',async()=>{
  // The final fragment runs from 0 degrees to the least positive degree.
  // Its quarter-sweep tangent is less than half the smallest subnormal.
  const raw=[arc(huge,Number.MIN_VALUE)]
  const graph=wire(await computeAlgebraicNetwork(raw))
  const witness=auditRoundingRefusal(raw,graph,options)
  assert.equal(witness.reason,'bulge underflow')
  assert.deepEqual(verifyRoundingRefusal(raw,graph,witness,options),witness)
  assert.throws(()=>auditRoundingRefusal(raw,graph),mismatch)
  assert.throws(()=>verifyRoundingRefusal(raw,graph,witness),mismatch)
  assert.throws(()=>verifyRoundingRefusal(raw,graph,{...witness,reason:'bulge overflow'},options))
})

test('closed-region audit preserves signed degree turns for externally tangent disks',async()=>{
  for (const d of [huge,-huge]) {
    const request={operation:'union',operands:[
      {fillRule:'nonzero',curves:[arc(d,90),arc(90,d)]},
      {fillRule:'nonzero',curves:[{center:[2,0,0],radius:1,clockwise:false}]},
    ]}
    const result=wire(await computeAlgebraicNetworkRegion(request))
    const proof=auditRegion(request,result,options)
    verifyRegionSelection(request,result,proof)
    // The two additional angular endpoints split the first disk. Both
    // disks share one seam, but the two filled faces touch only there.
    const g=result.network
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length,result.loops.length],[5,6,3,2])
    assert.deepEqual(proof.network.angles.map(t=>t.evidence.degrees),[d,90,90,d])
    assert.throws(()=>auditRegion(request,result),mismatch)
    assert.throws(()=>auditRegion(request,{...result,filledFaces:[]},options),/incorrect face selection/)
  }
})
