import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork as plain,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'
// A real binary64 input on which three fixed events leave an
// unnecessarily wide enclosure. Only the second line meets the arc.
const arc={center:[0,-9.9315349917503e-87,0],radius:2**-140,
  startAngle:3.551033676762207e-28,endAngle:0.5,clockwise:false}
const y=2.5477417154624458e-70
const walls=[
  [-1.3148812438462978e-27,3758.844088982463,y/2],
  [-1.2094235073691484e-25,7517.688177964926,2*y],
  [-2.0056074824841817e-28,15035.376355929851,y/2],
  [5.5786544504321615e-75,30070.752711859703,3.190393280457299e-70]
].map(([x,u,v])=>({start:[x,y,0],end:[u,v,0],bulge:0}))

for (const angularContacts of ['support','occupied']) for (const reverse of [false,true]) {
  test(`four close events keep exactly one true crossing, ${angularContacts}, reverse=${reverse}`,async()=>{
    const curves=[arc,...walls]
    if (reverse) curves.reverse()
    const raw=curves.map(v=>v.start?[v.start[0],v.start[1],v.bulge,v.end[0],v.end[1]]:v)
    const opts={angularContacts,maxAngularBits:96,angularWitness:'compact'}
    for (const run of [plain,audit]) {
      const out=await run(curves,opts), net=out.network??out
      assert.deepEqual([net.points.length,net.edges.length,net.faces.length],[11,7,1])
      assert.deepEqual(net.angleBounds.map(b=>b.bits),[96])
      const at=net.points.map(()=>[])
      for (const e of net.edges) {
        assert.equal(e.uses.length,1)
        for (const i of [e.from,e.to]) at[i].push(e.uses[0].source)
      }
      const junctions=at.filter(v=>v.length!==1)
      const ids=[curves.indexOf(arc),curves.indexOf(walls[1])]
      assert.equal(junctions.length,1)
      assert.deepEqual(junctions[0].sort(),[...ids,...ids].sort())
      checkNetwork(raw,net,opts)
      auditNetwork(raw,net,opts)
    }
  })
}
