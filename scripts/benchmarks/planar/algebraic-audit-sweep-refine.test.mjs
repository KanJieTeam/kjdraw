import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {checkSweepDrift} from './algebraic-audit-sweep-envelope.mjs'
import {refineDrift,replayDrift} from './algebraic-audit-sweep-refine.mjs'

const inputs=new Map(Array.from(mixedAngleCases(),({id,raw})=>[id,raw]))
const json=x=>JSON.parse(JSON.stringify(x))

test('an exact interior maximum and a narrower violating interval replay without sampling',()=>{
  const graph={edges:[{from:0,to:1}],points:[0,1]}
  const a={points:[[-1,0],[1,0]],bulges:[1]}
  const b={points:[[-3,-4],[9,-4]],bulges:[1]}
  // The gap is the length of (3,-4) plus five times a unit direction.
  // Its maximum 10 occurs at the unit direction (3/5,-4/5), at u=2/3.
  const upper={mantissa:'5',exponent:1}
  const proof=refineDrift(graph,a,b,upper,32)
  assert.deepEqual(proof.upper,upper)
  assert.deepEqual(proof.lower,{mantissa:'21474836475',exponent:-31})
  assert.deepEqual(replayDrift(graph,a,b,json(proof)),proof)
  assert.equal(proof.witness.signs[0].odd,2)
  const fake=json(proof)
  fake.witness.signs[0].counts[0]=0
  assert.throws(()=>replayDrift(graph,a,b,fake),/invalid lower witness/)
  const direct={...proof,witness:{edge:0,numerator:2,denominator:3}}
  assert.deepEqual(replayDrift(graph,a,b,json(direct)),direct)
  direct.witness.numerator=1
  assert.throws(()=>replayDrift(graph,a,b,direct),/invalid lower witness/)
  assert.throws(()=>refineDrift(graph,a,b,proof.lower),/unverified initial upper/)
})

test('a zero interval has no strict lower witness',()=>{
  const graph={edges:[{from:0,to:1}],points:[0,1]}
  const a={points:[[0,0],[Number.MIN_VALUE,1]],bulges:[Number.MAX_VALUE]}
  const zero={mantissa:'0',exponent:0}
  const proof=refineDrift(graph,a,a,zero)
  assert.deepEqual(proof,{lower:zero,upper:zero,witness:null})
  assert.deepEqual(replayDrift(graph,a,a,json(proof)),proof)
  assert.throws(()=>replayDrift(graph,a,a,{...proof,lower:{mantissa:'1',exponent:-1074}}),
    /missing lower witness/)
  assert.throws(()=>refineDrift(graph,a,a,{mantissa:'2',exponent:-1}),/noncanonical drift/)
})

function flip(row) {
  if (Array.isArray(row)) return [row[3],row[4],-row[2],row[0],row[1]]
  const copy={...row,clockwise:!row.clockwise}
  for (const suffix of ['Angle','AngleDegrees']) for (const [a,b] of [['start','end'],['end','start']]) {
    if (b+suffix in row) copy[a+suffix]=row[b+suffix]
    else delete copy[a+suffix]
  }
  return copy
}

// Corner chains with two prescribed rays, a crossing at a pivot and
// longer smooth tails. Exercise both traversal directions. Preserve the
// Euler counts independently of the candidate generator and fitter.
for (const [id,size,V,E,C] of [
  [145,5,16,16,2],[148,7,16,20,1],[307,5,18,20,1],[433,9,18,20,1],[495,11,27,30,2]
]) for (const reverse of [false,true]) {
  test(`angle ${id} exact displacement interval${reverse?' in reverse':''}`,async()=>{
    const rows=inputs.get('angle/random/'+id),raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const proof=auditSweep(raw,graph)
    const {candidate,base,result}=proof
    assert.equal(result.status,'constructed')
    assert.equal(result.size,size)
    assert.deepEqual(result.topology,{vertices:V,edges:E,halfEdges:2*E,components:C,
      walks:2*C+E-V,faces:C+E-V+1})
    assert.deepEqual(replaySweep(raw,graph,json(proof)),proof)
    const {extra}=result.drift
    assert.equal(checkSweepDrift(graph,base,candidate,extra).status,'certified')
    const interval=refineDrift(graph,base,candidate,extra)
    assert.deepEqual(replayDrift(graph,base,candidate,json(interval)),interval)
    assert.ok(interval.witness)
    const units=d=>BigInt(d.mantissa)<<BigInt(d.exponent+2300)
    const width=units(interval.upper)-units(interval.lower)
    assert.ok(width>0n && width*256n<=units(extra))
    assert.ok(units(interval.upper)<=units(extra))
    const bad=json(interval)
    bad.upper=interval.lower
    assert.throws(()=>replayDrift(graph,base,candidate,bad),/unverified upper/)
    const enlarged=json(interval)
    enlarged.lower=interval.upper
    assert.throws(()=>replayDrift(graph,base,candidate,enlarged),/invalid lower witness/)
    const missing=json(interval)
    missing.witness.edge=E
    assert.throws(()=>replayDrift(graph,base,candidate,missing),/invalid lower witness/)
    const stale=json(proof)
    stale.result.drift.extra.mantissa='0'
    assert.throws(()=>replaySweep(raw,graph,stale),/sweep evidence mismatch/)
  })
}
