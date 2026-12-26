import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {suites} from './algebraic-audit-suites.mjs'
import {auditSweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {refineOriginal,replayOriginal} from './algebraic-audit-sweep-original.mjs'

const copy=x=>JSON.parse(JSON.stringify(x))
const ticks=d=>BigInt(d.mantissa)<<BigInt(8192+d.exponent)
const width=band=>ticks(band.upper)-ticks(band.lower)

async function example(suite,id) {
  const {raw}=Array.from(suites[suite][0]()).find(f=>f.id===id)
  const graph=await computeAlgebraicNetwork(raw.map(c=>Array.isArray(c)?
    {start:[c[0],c[1],0],bulge:c[2],end:[c[3],c[4],0]}:structuredClone(c)))
  const proof=auditSweep(raw,graph),interval=bracketHausdorff(raw,graph,proof)
  const args=[raw,graph,proof,interval]
  const record=refineOriginal(...args)
  const read=r=>replayOriginal(...args,copy(r))
  if (record) {
    assert.deepEqual(read(record),record)
    assert.ok(ticks(record.lower)>=ticks(interval.lower))
    assert.ok(ticks(record.upper)<=ticks(interval.upper))
  }
  return {record,read,interval,proof,graph}
}

for (const reverse of [false,true]) test('two touching sub-ULP circles have exact distance 49 radii, reverse '+reverse,async()=>{
  const {record,interval,read,proof}=await example('circles','outer-y-touch'+(reverse?'/reverse':''))
  // In units h=2^-27 about (99000000,99000000), both original
  // circles have radius 1, with centers at y=0 and 2. The two image
  // circles have radius 25 and centers at y=±25. Matching same-side
  // circles gives at most max(25+24,23+24). The south pole y=-50
  // is 49 away from the nearest point of the original drawing.
  assert.ok(new Set(proof.base.points.map(p=>p.join())).size<proof.base.points.length)
  const exact={mantissa:'49',exponent:-27}
  assert.deepEqual(record.lower,exact)
  assert.deepEqual(record.upper,exact)
  assert.ok(width(record)*1000000n<width(interval))
  const sharp=copy(record)
  sharp.lower=sharp.separation.radius=exact
  read(sharp)
  const high={mantissa:String(49n*2n**50n+1n),exponent:-77}
  sharp.lower=sharp.separation.radius=high
  assert.throws(()=>read(sharp),/unproved separation/)
  const low={mantissa:String(49n*2n**50n-1n),exponent:-77}
  const bad=copy(record)
  bad.upper=bad.cover.radius=low
  assert.throws(()=>read(bad),/unproved trace interval/)
  const dropped=copy(record)
  dropped.cover.sides[0].pop()
  assert.throws(()=>read(dropped),/missing trace atom/)
})

test('semicircle tips survive cancellation at a large center',async()=>{
  const {record,interval}=await example('angles','angle/contact/subulp/y/out/0/disk/reverse')
  // h=2^-24. The image north pole (0,50) sees the two tips
  // (±1,2) of the original lower half circle at sqrt(2305) h.
  const h=1n<<(8192n-24n),square=2305n*h*h
  assert.ok(ticks(record.lower)**2n<=square && square<=ticks(record.upper)**2n)
  assert.ok(width(record)*1000000n<width(interval))
  const forward=await example('angles','angle/contact/subulp/y/out/0/disk')
  // The forward image reaches the south pole at y=-50h. Its nearest
  // original point has y=-h. A new point on the candidate attains the
  // exact distance, even though the old projection witness missed it.
  assert.deepEqual(forward.record.lower,{mantissa:'49',exponent:-24})
  assert.deepEqual(forward.record.upper,forward.record.lower)
})

test('a general angular trim cannot be promoted to a semicircle',async()=>{
  const {record}=await example('mixedAngles','angle/random/480')
  assert.equal(record,null)
})
