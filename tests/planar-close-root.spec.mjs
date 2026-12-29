import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork as plain,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'
const S=2**-140,r=4.4387920959527586e-29
const arc={center:[0,-1.7303174318852685e-45*S,0],radius:S,startAngle:r,endAngle:0.5,clockwise:false}
const line={start:[4.3094274870546945e-32*S,r*S,0],end:[2.644220313871452e+46*S,5.14517295421768e-29*S,0],bulge:0}
// The segment meets the support just outside the angular span. Its root lies
// inside the 384-bit enclosure, even though a 96-bit representative exists.
const wall={start:[0,r*1.04*S,0],end:[10*S,r*1.04*S,0],bulge:0}
for (const [name,curves,counts] of [
  ['isolated',[arc,line],[4,2,1]],
  ['bracketed',[arc,line,wall],[7,5,1]],
  ['synchronized',[arc,line,{...arc,startAngle:1.05*r}],[5,3,1]]
]) for (const angularContacts of ['support','occupied']) {
  test(`close support root, ${name}, ${angularContacts}`,async()=>{
    for (const input of [curves,[...curves].reverse()]) {
      const raw=input.map(v=>v.start?[v.start[0],v.start[1],v.bulge,v.end[0],v.end[1]]:v)
      for (const maxAngularBits of [96,192]) for (const run of [plain,audit]) {
        const opts={angularContacts,maxAngularBits,angularWitness:'compact',maxContactBranches:'all'}
        const g=await run(input,opts), net=g.network??g
        assert.deepEqual([net.points.length,net.edges.length,net.faces.length],counts)
        assert.deepEqual(net.angleBounds.map(x=>x.bits),name==='synchronized'?[96,96]:[96])
        checkNetwork(raw,net,opts)
        auditNetwork(raw,net,opts)
      }
    }
  })
}
