import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicNetwork, computeAuditedAlgebraicNetwork } from '../packages/kjdraw-sdk/src/index.js'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

// Same occupied-contact chain as algebraic-coupled-chain.mjs. The degree and
// radian tips round to the same binary64 radian but have distinct exact phases.
const R = 2**28, H = 1.3328245969406797e-78, Y = 6.257685455511072e-37
const r = 5334481812020185*2**-147, deg = 4775676464344631*2**-141
const options = {maxAngularBits:96, angularWitness:'compact', angularContacts:'occupied', maxContactBranches:1}

function chain(n, order) {
  const sources = []
  for (let i=0; i<n; i++) {
    const top = {center:[(2*i+1)*H,-2*R*r,0], radius:R, startAngle:r, endAngle:r,
      endAngleDegrees:deg, clockwise:false}
    const bottom = {center:[2*i*H,Y,0], radius:R, startAngle:-r, endAngle:-r,
      endAngleDegrees:-deg, clockwise:true}
    if (order==='swap') sources.push(bottom,top)
    else sources.push(top,bottom)
  }
  const y = Y + 1.4e-49
  sources.push(
    {center:[0,y,0], radius:R, startAngle:-Math.PI/2, endAngle:0, clockwise:false},
    {center:[-2.5*H,-2*R*r,0], radius:R, startAngle:r, endAngle:Math.PI/2, clockwise:false},
  )
  for (const h of [-4,0,4]) sources.push({start:[R,y,0], end:[R+8,h,0], bulge:0})
  if (order==='reverse') return sources.reverse()
  if (order!=='flipped') return sources
  return sources.reverse().map(s=>{
    if ('bulge' in s) return {start:s.end,end:s.start,bulge:0}
    const arc = {center:s.center,radius:R,startAngle:s.endAngle,endAngle:s.startAngle,clockwise:!s.clockwise}
    if ('endAngleDegrees' in s) arc.startAngleDegrees = s.endAngleDegrees
    return arc
  })
}

// Forward and swapped pairs formerly truncated at both one and four leaves
// for each length. Require both public paths to finish at the lower budget.
for (const n of [3,6]) for (const order of ['forward','swap','reverse','flipped']) {
  test(`occupied chain of ${n} pairs fits one search leaf in ${order} order`, async()=>{
    const input = chain(n,order)
    const {network:g,audit,embedding} = await computeAuditedAlgebraicNetwork(input,options)
    assert.deepEqual(await computeAlgebraicNetwork(input,options),g)
    assert.equal(g.angularContacts,'occupied')
    assert.deepEqual(g.sources,input)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components],
      [4*n+8,2*n+7,1,2*n+1])
    assert.equal(g.angleBounds.length,2*n+2)
    const counts = input.map(()=>0)
    for (const edge of g.edges) {
      assert.equal(edge.uses.length,1)
      counts[edge.uses[0].source]++
    }
    for (const {source,bits,start,end} of g.angleBounds) {
      assert.equal(bits,96)
      assert.notEqual(start,end)
      const s = input[source]
      const long = Math.abs(s.startAngle)===Math.PI/2 || Math.abs(s.endAngle)===Math.PI/2
      assert.equal(counts[source],long ? 2 : 1)
    }
    const raw = input.map(s=>'bulge' in s ? [s.start[0],s.start[1],s.bulge,s.end[0],s.end[1]] : s)
    const graph = JSON.parse(JSON.stringify(g))
    checkNetwork(raw,graph,options)
    assert.equal(auditNetwork(raw,graph,options).uses,audit.uses)
  })
}