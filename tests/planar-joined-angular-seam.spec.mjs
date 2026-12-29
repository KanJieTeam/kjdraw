import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

for (const c of [0,-1e8,1e8]) for (const reverse of [false,true]) {
  test('a second distant separator preserves near-tip ARC topology '+c+' reverse='+reverse, async()=>{
    const radius=c?2**20:1, t=c?2**-46:2**-94
    const src=[{center:[c,c,0],radius,startAngle:reverse?t:0,endAngle:reverse?0:t,clockwise:reverse}]
    const cuts=[c+radius*t,c+radius/4]
    const policy={axis:'y',cuts}
    const single=await join(src,{...policy,cuts:cuts.slice(0,1)})
    const fixed=await join(src,policy)
    const virtual=await join(src,{...policy,refineCuts:'adaptive',maxExtraCuts:0})
    assert.deepEqual(fixed,virtual)
    assert.equal(fixed.blocks,3)
    for (const {network:g} of [single,fixed]) {
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[2,1,1])
      assert.equal(g.angleBounds.length,1)
      const b=g.angleBounds[0]
      assert.equal(b.source,0)
      assert.equal(b.startExact,!reverse)
      assert.equal(b.endExact,reverse)
      const tip=g.points[reverse?b.start:b.end]
      const x=BigInt(tip.x)-BigInt(c)*BigInt(tip.w),y=BigInt(tip.y)-BigInt(c)*BigInt(tip.w)
      assert.equal(g.exponent,0)
      assert.ok(tip.r==='0'||(tip.u==='0'&&tip.v==='0'))
      assert.ok(x>0n&&y>0n)
      assert.equal(x*x+y*y,(BigInt(radius)*BigInt(tip.w))**2n)
      const graph=JSON.parse(JSON.stringify(g))
      checkNetwork(src,graph)
      auditNetwork(src,graph)
    }
    // A restart must still enforce both limits.
    await assert.rejects(join(src,{...policy,maxAngularBits:96}),e=>e.details?.code==='precision_exhausted')
    await assert.rejects(join(src,{...policy,maxSubdivisions:3}),e=>e.details?.code==='unsupported_geometry')
    assert.deepEqual(await join(src,{...policy,maxSubdivisions:4}),fixed)
  })
}

test('one binary64 angle step changes real and virtual intersections in the same direction',async()=>{
  // For SDK radians the true sweep is t * pi / Math.PI. The two
  // consecutive numbers straddle sin(t * pi / Math.PI) = t.
  const smaller=1.5293472789107204e-8,larger=1.5293472789107208e-8
  assert.equal(larger-smaller,2**-78)
  for (const t of [smaller,larger]) {
    const crosses=t===smaller
    const arc={center:[0,0,0],radius:1,clockwise:false,startAngle:0,endAngle:t}
    const line={start:[0,t,0],end:[2,t,0],bulge:0}
    const opts={axis:'y',cuts:[t,.25]}
    const limit=crosses?4:2
    const {network:isolated}=await join([arc],{...opts,maxSubdivisions:limit})
    assert.equal(isolated.edges.length,1)
    await assert.rejects(join([arc],{...opts,maxSubdivisions:limit-1}),
      e=>e.details?.reason==='subdivision budget')
    const {network:g}=await join([arc,line],opts)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],crosses?[5,4,1]:[4,2,1])
    const raw=[arc,[0,t,0,2,t]]
    checkNetwork(raw,g)
    auditNetwork(raw,g)
  }
})
