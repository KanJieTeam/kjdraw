import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'
import {verifyRotation} from './algebraic-audit-rotation-proof.mjs'

// At r=3 the 30 degree tip is on the horizontal cut y=3/2.
// The vertical cut either passes through the 60 degree tip or
// crosses the open arc strictly before 69 degrees. The latter x
// coordinate is bracketed in algebraic-audit-degree-contacts.test.
// Both intersections survive reflections and arbitrary full turns.
const x69=2420918646050615*2**-51
const signs=[1,-1],bits=[false,true]
function* cases(last) {
  const exact=last===60
  // 2^43 turns still leave whole-degree offsets representable.
  // Keep x69 near zero to avoid rounding away the intended gap.
  const far=2**43
  for (const sx of signs) for (const sy of signs)
  for (const shift of exact?[0,2**28,-(2**28)]:[0])
  for (const i of exact?[-3,0,5]:[-far,0,far])
  for (const j of exact?[-4,0,2]:[-far,0,far])
  for (const reverse of bits) for (const repeated of bits) {
    const phase=d=>(sx<0?180:0)+sx*sy*d
    const s=phase(reverse?last:30)+360*i,t=phase(reverse?30:last)+360*j
    const arc={center:[shift,-shift,0],radius:3,clockwise:reverse!==(sx!==sy),
      startAngle:s*Math.PI/180,endAngle:t*Math.PI/180,startAngleDegrees:s,endAngleDegrees:t}
    const point=(x,y)=>[shift+sx*x,sy*y-shift]
    const x=exact?1.5:x69
    const h=[...point(2,1.5),0,...point(3,1.5)],v=[...point(x,2),0,...point(x,3)]
    const flip=([a,b,k,c,d])=>[c,d,k,a,b]
    const raw=[h,arc,v]
    if (repeated) raw.push(flip(h),flip(v))
    if (reverse) raw.reverse()
    yield {raw,repeated,exact,s,t,reverse}
  }
}

for (const last of [60,69]) test('r=3 independent endpoint rotations with final angle '+last,async()=>{
  let count=0
  for (const {raw,exact,repeated,s,t,reverse} of cases(last)) {
    const request=raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],end:[a[3],a[4],0],bulge:a[2]}:structuredClone(a))
    const graph=await computeAlgebraicNetwork(request)
    const ev=auditNetwork(raw,graph)
    const {vertices,edges,uses,contacts,topology,angles,displacement}=ev
    // The endpoints split both lines into two spans. With a 69 degree
    // tip there is one additional arc span after the second contact.
    const n=exact?5:6
    assert.deepEqual([vertices,edges,uses,contacts,topology.components,topology.faces],
      [n+1,n,n+(repeated?4:0),2,1,1])
    assert.deepEqual(angles.map(a=>a.evidence.degrees),[s,t])
    assert.deepEqual(angles.map(a=>a.evidence.exact),[exact || !reverse,exact || reverse])
    assert.equal(displacement.unionUpper.mantissa==='0',exact)
    verifyDisks(angles)
    verifyDisplacement(raw,graph,ev)
    verifyOrder(raw,graph,ev)
    verifyRotation(raw,graph,ev)
    count++
  }
  assert.equal(count,last===60?432:144)
})
