import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditRounding,replayRounding} from './algebraic-audit-round.mjs'

const circle={center:[0,0,0],radius:1,clockwise:false}
async function sample(raw) {
  const request=raw.map(r=>Array.isArray(r)?
    {start:[r[0],r[1],0],end:[r[3],r[4],0],bulge:r[2]}:structuredClone(r))
  const graph=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(request)))
  const network=auditNetwork(raw,graph),proof=auditRounding(raw,graph)
  assert.deepEqual(proof.topology,network.topology)
  assert.deepEqual(replayRounding(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  for (const change of [t=>t.counts.lost++,t=>t.labels.before[0]*=-1,t=>t.labels.after.pop()]) {
    const bad=structuredClone(proof)
    change(bad.tangents)
    assert.throws(()=>replayRounding(raw,graph,bad),/rounded evidence/)
  }
  return proof
}

test('a tangency and three smooth circle joins can be lost with all faces intact',async()=>{
  // The horizontal at y=1 produces two quarter arcs and a semicircle.
  // No dyadic k can satisfy k²+2k=1 for the quarters. Their outer
  // tangents tilt at all three vertices. At the top only the two
  // straight half-edges remain parallel. The duplicated reversed
  // circle changes traversal counts but contributes no extra rays.
  for (const copies of [1,2]) {
    const raw=[circle,[-2,1,0,2,1]]
    if (copies===2) raw.push({...circle,clockwise:true})
    const {tangents,projection,topology}=await sample(raw)
    assert.equal(topology.faces,2)
    assert.deepEqual(projection.bulges.map(Math.abs).sort((a,b)=>a-b),
      [0,0,0.41421356237309503,0.41421356237309503,1])
    assert.deepEqual(tangents.counts,{incidentPairs:8,parallelBefore:8,parallelAfter:1,
      lost:7,gained:0,flipped:0,sameSupport:4,sameSupportLost:3,sameSupportFlipped:0,
      joins:1+3*copies,brokenJoins:3*copies,changedVertices:3})
  }
})

test('exact semicircles retain a vertical tangent at the right seam',async()=>{
  const {tangents}=await sample([circle,[1,-2,0,1,2]])
  assert.deepEqual(tangents.counts,{incidentPairs:7,parallelBefore:7,parallelAfter:7,
    lost:0,gained:0,flipped:0,sameSupport:3,sameSupportLost:0,sameSupportFlipped:0,
    joins:3,brokenJoins:0,changedVertices:0})
})

test('equal tangent totals hide a lost continuation and a new alignment',async()=>{
  // The first line is cut at (1,1/3). No binary64 dyadic is 1/3.
  // After rounding, the initial subsegment aligns exactly with the
  // negative spur but no longer aligns with the remaining subsegment.
  const {tangents}=await sample([[0,0,0,3,1],[1,0,0,1,1],[0,0,0,-1,-1/3]])
  assert.deepEqual(tangents.counts,{incidentPairs:7,parallelBefore:2,parallelAfter:2,
    lost:1,gained:1,flipped:0,sameSupport:2,sameSupportLost:1,sameSupportFlipped:0,
    joins:2,brokenJoins:1,changedVertices:2})
})
