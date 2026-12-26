import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Source order, storage direction and the starting half-edge of the
// generated proof need not agree with the CCW order of our witnesses.
async function fixture() {
  const ends=[0,30,60,69,180,360],order=[3,0,4,1,2]
  const raw=order.map(i=>{
    const clockwise=i%2===1
    const [a,b]=clockwise?[ends[i+1],ends[i]]:[ends[i],ends[i+1]]
    return {center:[0,0,0],radius:3,clockwise,startAngleDegrees:a,endAngleDegrees:b,
      startAngle:a*Math.PI/180,endAngle:b*Math.PI/180}
  })
  const graph=await computeAlgebraicNetwork(structuredClone(raw))
  const replay=proof=>replaySweep(raw,graph,JSON.parse(JSON.stringify(proof)))
  const generated=auditSweep(raw,graph)
  assert.equal(generated.path.length,5)
  assert.deepEqual(replay(generated),generated)
  const {base,labels}=generated,path=[]
  for (const [i,{uses}] of graph.edges.entries()) {
    assert.equal(uses.length,1)
    const [{source,reverse}]=uses
    path[order[source]]=2*i+Number(reverse!==raw[source].clockwise)
  }

  // Supply fresh distance evidence even for an invalid embedding. The
  // topology claim is the known one-component, two-face simple circle.
  const {upper}=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
  function certificate(vertices,numerators) {
    const points=[],bulges=[]
    for (const [i,h] of path.entries()) {
      const {from,to}=graph.edges[h>>1]
      points[h%2?to:from]=vertices[i]
      bulges[h>>1]=(h%2?-1:1)*numerators[i]/32
    }
    const candidate={points,bulges}
    const topology={vertices:5,edges:5,halfEdges:10,walks:2,faces:2,components:1}
    const drift=recoveryDrift(graph,base,candidate,upper)
    const result={status:'constructed',size:5,topology,drift}
    return {base,labels,path,bound:null,candidate,result}
  }
  return {certificate,replay,path}
}

test('five degree arcs accept an independent exact image and bind its replay result',async()=>{
  const {certificate,replay}=await fixture()
  const vertices=[[30525625,0],[26826425,14565600],[2848825,30392400],
    [-25739207,16410576],[-8547175,-29304600]]
  for (const [x,y] of vertices) assert.equal(x*x+y*y,30525625**2)
  const proof=certificate(vertices,[4,8,9,16,16])
  assert.deepEqual(replay(proof),proof)
  const reversed={...proof,path:proof.path.toReversed().map(h=>h^1)}
  assert.deepEqual(replay(reversed),reversed)

  const forged=structuredClone(proof)
  forged.result.topology.faces++
  assert.throws(()=>replay(forged),/sweep evidence mismatch/)
  const bent=certificate(vertices,[4+2**-50,8,9,16,16])
  assert.throws(()=>replay(bent),/tangent label mismatch after/)
})

test('smooth five-arc double turns fail replay at the crossing or overlap',async()=>{
  const {certificate,replay,path}=await fixture()
  // Two semicircles plus the 1/2, 3/4, 1/2 triple give two full turns.
  // Both examples have the same successive outward radii up to scale:
  // (25,0), (-25,0), (7,-24), (-7,24), (-7,-24).
  const turns=[32,16,32,24,16]
  const twice=certificate([[25,0],[-25,0],[7,-24],[-7,24],[-7,-24]],turns)
  assert.throws(()=>replay(twice),/rounded edge overlap/)

  // Change the radii to 18,25,50,50,25. Arcs 1 and 4 now have centers
  // (+/-7,0) and cross at (0,-24), strictly right of both CCW chords.
  const crossing=certificate([[18,0],[-18,0],[14,-24],[-14,72],[-14,-24]],turns)
  assert.throws(()=>replay(crossing),error=>{
    assert.match(error.message,/rounded non-vertex contact/)
    assert.deepEqual(new Set(error.witness.edges),new Set([path[1]>>1,path[4]>>1]))
    return true
  })
})
