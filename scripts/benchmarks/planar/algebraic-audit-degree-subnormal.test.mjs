import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {replayRecord} from './algebraic-audit-replay.mjs'

// Both the nominal radian conversion and binary64 division by 360
// underflow. Integer turn fractions still distinguish all of these tips.
const tick=Number.MIN_VALUE,denominator=360n<<1074n
function fraction(i) {
  if (!i) return ['0','1']
  const d=denominator/BigInt(Math.abs(i))
  return [String(i<0?d-1n:1n),String(d)]
}
const copy=x=>JSON.parse(JSON.stringify(x))

for (const reverse of [false,true]) test('subnormal degree phases survive zero radians, reversed '+reverse,async()=>{
  for (const [left,right,edges] of [[1,2,1],[-1,1,2],[0,1,1],[1,0,2]]) {
    const [a,b]=reverse?[right,left]:[left,right]
    const startAngleDegrees=a*tick,endAngleDegrees=b*tick
    const startAngle=startAngleDegrees*Math.PI/180,endAngle=endAngleDegrees*Math.PI/180
    assert.ok(startAngle===0 && endAngle===0 && startAngleDegrees/360===0 && endAngleDegrees/360===0)
    const raw=[{center:[0,0,0],radius:3,clockwise:reverse,
      startAngle,endAngle,startAngleDegrees,endAngleDegrees}]
    const graph=await computeAlgebraicNetwork(structuredClone(raw))
    const evidence=auditNetwork(raw,graph)
    assert.deepEqual([evidence.vertices,evidence.edges],[edges+1,edges])
    assert.deepEqual(evidence.angles.map(t=>t.evidence.turn),[fraction(a),fraction(b)])
    assert.deepEqual(evidence.angles.map(t=>t.evidence.exact),[a===0,b===0])
    const record=copy({id:'subnormal',suite:'mixedAngles',raw,graph,evidence})
    replayRecord(record)

    if (left!==1 || right!==2) continue
    const field=reverse?'startAngleDegrees':'endAngleDegrees'
    const bad=copy(record)
    // The next representable degree has exactly the same rounded
    // radians. Updating both copies evades a source-only comparison.
    bad.graph.sources[0][field]=3*tick
    assert.throws(()=>replayRecord(bad),/degree source mismatch/)
    bad.raw[0][field]=3*tick
    assert.throws(()=>replayRecord(bad),/angular proxy error/)

    const lost=copy(record)
    for (const row of [lost.raw[0],lost.graph.sources[0]]) {
      delete row.startAngleDegrees
      delete row.endAngleDegrees
    }
    assert.throws(()=>replayRecord(lost),/zero angular span/)
    const falsePhase=copy(record)
    falsePhase.evidence.angles[0].evidence.turn=['0','1']
    assert.throws(()=>replayRecord(falsePhase),/evidence mismatch/)
  }
})
