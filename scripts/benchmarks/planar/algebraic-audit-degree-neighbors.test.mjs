import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {replayRecord} from './algebraic-audit-replay.mjs'

// Exponents are shifts of a 53-bit significand, not floating angle reductions.
// Neighboring large integers can round to identical finite radians. At r=3,
// x=-3/2 meets the circle at 120 and 240 degrees. Exactly one contact is an
// endpoint here. The other is present only if its ray lies inside the sweep.
const mod=x=>(x%360+360)%360
const phase=x=>Number((x%360n+360n)%360n)
const line=[-1.5,-3,0,-1.5,3]
const copy=x=>JSON.parse(JSON.stringify(x))

test('coincident finite radians retain both degree phases and every vertical cut',async()=>{
  let count=0
  for (const e of [10,100,350,700,950,970]) for (const j of [133n,194n,269n]) {
    for (const sign of [-1n,1n]) for (const clockwise of [false,true]) {
      const values=[j,j+1n].map(k=>sign*((2n**52n+k)<<BigInt(e)))
      const [s,t]=values.map(phase),[a,b]=values.map(Number)
      assert.deepEqual([BigInt(a),BigInt(b)],values)
      const startAngle=a*Math.PI/180,endAngle=b*Math.PI/180
      assert.ok(Number.isFinite(startAngle) && startAngle===endAngle && s!==t)
      const arc={center:[0,0,0],radius:3,clockwise,startAngle,endAngle,
        startAngleDegrees:a,endAngleDegrees:b}
      const raw=[arc,line]
      const graph=await computeAlgebraicNetwork([structuredClone(arc),
        {start:[-1.5,-3,0],bulge:0,end:[-1.5,3,0]}])
      const evidence=auditNetwork(raw,graph)
      const offset=d=>mod(clockwise?s-d:d-s)
      const inside=d=>offset(d)>0 && offset(d)<offset(t)
      const seams=[0,180].filter(inside).length
      const interior=[120,240].filter(inside).length
      const contacts=1+interior
      assert.deepEqual([evidence.vertices,evidence.edges,evidence.contacts,evidence.topology.faces],
        [4+seams+interior,2+seams+interior+contacts,contacts,contacts])
      const [first,last]=evidence.angles.map(row=>row.evidence)
      for (const [angle,d] of [[first,s],[last,t]]) {
        const [n,q]=angle.turn.map(BigInt)
        assert.equal(360n*n,BigInt(d)*q)
        assert.equal(angle.exact,d===120 || d===240)
      }
      const row=copy({id:'degree-neighbors',suite:'mixedAngles',raw,graph,evidence})
      replayRecord(row)
      if (e===970) {
        const swapped=copy(row)
        for (const c of [swapped.raw[0],swapped.graph.sources[0]]) {
          c.startAngleDegrees=b
          c.endAngleDegrees=a
        }
        assert.throws(()=>replayRecord(swapped),/angle id or exactness/)
        // Reassigning both exactness flags still leaves the wrong geometric tips.
        const flags=swapped.graph.angleBounds[0]
        flags.startExact=last.exact
        flags.endExact=first.exact
        assert.throws(()=>replayRecord(swapped),
          /wrong angular half|incorrect twelfth coordinates|irrational angular proxy|angular proxy error/)
        const lost=copy(row)
        for (const c of [lost.raw[0],lost.graph.sources[0]]) {
          delete c.startAngleDegrees
          delete c.endAngleDegrees
        }
        assert.throws(()=>replayRecord(lost),/zero angular span/)
      }
      count++
    }
  }
  assert.equal(count,72)
})
