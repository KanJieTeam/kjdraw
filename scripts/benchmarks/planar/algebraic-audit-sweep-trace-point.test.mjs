import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {suites} from './algebraic-audit-suites.mjs'
import {auditSweep} from './algebraic-audit-sweep.mjs'
import {supplementSweep,replaySupplement} from './algebraic-audit-sweep-supplement.mjs'
import {traceTrial,verifyTraceCover} from './algebraic-audit-sweep-trace-cover.mjs'
import {verifySeparation,bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'

const dy=(n,e)=>({mantissa:String(n),exponent:e})
const copy=x=>JSON.parse(JSON.stringify(x))
const ticks=d=>BigInt(d.mantissa)<<BigInt(8192+d.exponent)

// [0,10] versus [0,2] U [4,10]. The distance is exactly 1, attained
// only at x=3. This point has parameter -2/5 on [0,10] and cannot be
// the boundary of any dyadic partition, even at maximum depth.
test('a non-dyadic contact has an exact cover even at its sharp radius',()=>{
  const g={edges:[{from:0,to:1},{from:2,to:3}]}
  const lines=(a,b,c,d)=>({points:[a,b,c,d].map(x=>[x,0]),bulges:[0,0]})
  const exact=dy(1,0)
  for (const direction of [1,-1]) for (const side of [0,1]) {
    const full=direction===1?lines(0,10,4,10):lines(10,0,10,4)
    const gap=lines(0,2,4,10)
    const images=side?[gap,full]:[full,gap]
    const trial=r=>traceTrial(g,...images,r)
    const at=trial(exact)
    assert.equal(at.status,'covered')
    verifyTraceCover(g,...images,copy(at.proof))
    verifySeparation(g,...images,{side,edge:0,numerator:-2*direction,denominator:5},exact)
    for (const bits of [6,15,25,29]) {
      const low=dy(2**bits-1,-bits),high=dy(2**bits+1,-bits)
      const {status,witness}=trial(low)
      assert.equal(status,'point')
      assert.equal(witness.side,side)
      assert.equal(witness.edge,0)
      const {numerator:m,denominator:n}=witness
      // |5 (1+direction*m/n) - 3| < 2^-bits, checked with integers.
      assert.ok(BigInt(Math.abs(2*n+5*direction*m))*(1n<<BigInt(bits))<BigInt(n))
      verifySeparation(g,...images,witness,low)
      assert.throws(()=>verifySeparation(g,...images,witness,exact),/unproved separation/)
      const out=trial(high)
      assert.equal(out.status,'covered')
      verifyTraceCover(g,...images,copy(out.proof))
    }
  }
})

test('an exterior control point of a large arc cannot be mistaken for an exterior trace point',()=>{
  const g={edges:[{from:0,to:1}]}
  for (const k of [2,-2,16,-16]) {
    const a={points:[[-2*k,0],[2*k,0]],bulges:[k]}
    const b={points:[[0,1-k*k],[0,1-k*k]],bulges:[0]}
    const r=dy(1+k*k,0)
    const out=traceTrial(g,a,b,r)
    assert.equal(out.status,'covered')
    verifyTraceCover(g,a,b,out.proof)
    const less=dy(2*k*k+1,-1)
    const {witness}=traceTrial(g,a,b,less)
    verifySeparation(g,a,b,witness,less)
  }
})

const difficult=[
  ['analytic','overlaps/five-seams-0.25/1'],
  ...[124,281,438,479,504].map(k=>['mixedAngles','angle/random/'+k]),
]

test('difficult bounds survive replay with a relative width below one ppm',async()=>{
  for (const [suite,id] of difficult) {
    const {raw}=Array.from(suites[suite][0]()).find(f=>f.id===id)
    const graph=await computeAlgebraicNetwork(raw.map(c=>Array.isArray(c)?
      {start:[c[0],c[1],0],bulge:c[2],end:[c[3],c[4],0]}:structuredClone(c)))
    const initial=auditSweep(raw,graph)
    const record=initial.candidate?{proof:initial,interval:bracketHausdorff(raw,graph,initial)}:
      supplementSweep(raw,graph,initial)
    const {proof,interval}=record
    if (record.map) replaySupplement(raw,graph,copy(record))
    else replayHausdorff(raw,graph,copy(proof),copy(interval))
    const {lower,upper,separation:{witness,radius}}=interval
    assert.ok(ticks(lower)>0n && ticks(upper)>=ticks(lower),id)
    assert.ok(1000000n*(ticks(upper)-ticks(lower))<ticks(lower),id)
    verifySeparation(graph,proof.base,proof.candidate,witness,radius)
    if (id==='angle/random/479') {
      // The old best grid point was on the other image. An overstated
      // lower bound cannot be supported by reusing that old point.
      const old={side:1,edge:20,numerator:-4365,denominator:8192}
      assert.throws(()=>verifySeparation(graph,proof.base,proof.candidate,old,radius),
        /unproved separation/)
      const bad=copy(record)
      bad.interval.separation.witness=old
      assert.throws(()=>replaySupplement(raw,graph,bad),/unproved separation/)
    }
  }
})
