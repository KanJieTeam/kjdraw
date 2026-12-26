import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditRounding} from './algebraic-audit-round.mjs'
import {auditRepair,replayRepair} from './algebraic-audit-repair.mjs'

// In the local frame one x step at and above the origin is four units.
// The pair from repair-contact allows k=1/2 for the projected quarter
// while retaining the semicircle. Test what that does to a third source.
const X=2**28,unit=2**-26
async function sample(a,b,c,d) {
  const raw=[
    {center:[X,0,0],radius:3*unit,clockwise:false,startAngle:0,endAngle:Math.PI/2},
    {center:[X+8*unit,0,0],radius:5*unit,clockwise:false,startAngle:Math.PI,endAngle:0},
    [X+a*unit,b*unit,0,X+c*unit,d*unit],
  ]
  const [x,y,bulge,u,v]=raw[2]
  const graph=await computeAlgebraicNetwork([structuredClone(raw[0]),structuredClone(raw[1]),
    {start:[x,y,0],bulge,end:[u,v,0]}])
  const baseline=auditRounding(raw,graph)
  const evidence=auditRepair(raw,graph)
  assert.deepEqual(evidence.result.changes,[{edge:0,bulge:0.5}])
  assert.equal(evidence.result.status,'wider')
  assert.deepEqual(replayRepair(raw,graph,JSON.parse(JSON.stringify(evidence))),evidence)
  const damaged=structuredClone(evidence)
  damaged.embedding.status=evidence.embedding.status==='certified'?'refused':'certified'
  assert.throws(()=>replayRepair(raw,graph,damaged),/repair evidence/)
  return {baseline,evidence}
}

test('restoring a tangent can introduce a new interior contact one step below a safe line',async()=>{
  // The adjusted circle through (4,0),(0,3) has center (7/8,0),
  // radius 25/8. The original top was 3, and the nearest-even
  // quarter's top is below 3.04. At y=25/8 the horizontal touches
  // the candidate at x=7/8, interior to both arcs and line spans.
  const top=25/8,step=2**-51
  for (const y of [top-step,top]) {
    const {evidence}=await sample(-2,y,4,y)
    assert.deepEqual(evidence.embedding,{status:'refused',reason:'rounded non-vertex contact'})
  }
  const {baseline,evidence}=await sample(-2,top+step,4,top+step)
  assert.equal(evidence.embedding.status,'certified')
  const {extra,upper}=evidence.embedding
  const n=3730904090310553n,d=1n<<53n
  // L1 chord length is 7 local units. |delta k|=(d/2-n)/d.
  assert.deepEqual(extra,{mantissa:String(7n*(d/2n-n)),exponent:-80})
  const e=Math.min(-80,baseline.distance.upper.exponent,upper.exponent)
  const ticks=p=>BigInt(p.mantissa)<<BigInt(p.exponent-e)
  assert.equal(ticks(upper),ticks(extra)+ticks(baseline.distance.upper))
})

test('the candidate may preserve the embedding but create an extra tangent',async()=>{
  // At (0,3), the adjusted radius (-7/8,3) is perpendicular to
  // (-24,-7). The original radius was vertical. The line only
  // touches the common endpoint and extends away from the arc.
  const {evidence}=await sample(0,3,-24,-4)
  assert.deepEqual(evidence.embedding,{status:'refused',reason:'additional parallel pair'})
})
