import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork as plain,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'
// The wall just misses the start of the arc. Moving the center one
// binary64 step left puts the wall between that tip and its ranked proxy.
const R=2**-140,r=2.7559797174539434e-43
const arc={center:[-7.54904114803843e-92,-7.707927181756445e-102,0],radius:R,startAngle:r,endAngle:.5,clockwise:false}
const line={start:[1.1541796038705648e-74,1.9773184746386197e-85,0],end:[5212392.691599602,1.11994953261893e-85,0],bulge:0}

const center=new Float64Array([arc.center[0]])
new BigUint64Array(center.buffer)[0]+=1n
for (const endAngle of [.5,2**-95,2*r]) for (const angularContacts of ['occupied','support']) {
  test(`ranked tip by a close line, end ${endAngle}, ${angularContacts}`, async()=>{
    const ok={...arc,endAngle}
    const blocked={...ok,center:[center[0],...arc.center.slice(1)]}
    const opts={angularWitness:'compact',angularContacts,maxAngularBits:96}
    for (const run of [plain,audit]) for (const flip of [true,false]) {
      const input=a=>flip?[line,a]:[a,line]
      const result=await run(input(ok),opts),g=result.network??result
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[4,2,1])
      assert.equal(g.angleBounds[0].bits,96)
      const raw=input(ok).map(v=>v.start?[v.start[0],v.start[1],v.bulge,v.end[0],v.end[1]]:v)
      checkNetwork(raw,g,opts)
      auditNetwork(raw,g,opts)
      await assert.rejects(run(input(blocked),opts),e=>e.details?.code==='precision_exhausted')
      const retry=await run(input(blocked),{...opts,maxAngularBits:192})
      const wider=retry.network??retry
      assert.deepEqual([wider.points.length,wider.edges.length,wider.faces.length],[5,4,1])
    }
  })
}
