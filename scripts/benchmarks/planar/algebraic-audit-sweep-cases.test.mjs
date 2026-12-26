import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {angleNetworkCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditLayout} from './algebraic-audit-layout.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {tangentLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyProjectedLabels,verifyTangentLabels} from './algebraic-audit-tangent-proof.mjs'

const id='angle/contact/subulp/y/out/0/disk'
const quarter=0.41421356237309503

test('two bulges within one step force a non-dyadic third bulge on the disk',()=>{
  // A smooth simple loop turns once. For positive magnitudes a,b,c the
  // real part of (1+ia)(1+ib)(1+ic) vanishes, so c=(1-ab)/(a+b).
  // Of the two constrained atoms at least one was a quarter. In units
  // of 2^-54 the steps immediately below and above 1 are 2 and 4.
  // The odd part of the denominator must divide the numerator exactly.
  const q=1n<<54n,p=BigInt(quarter*2**54)
  const short=[p-1n,p,p+1n],long=[q-2n,q,q+4n]
  for (const a of short) for (const b of [...short,...long]) {
    let odd=a+b
    while (!(odd&1n)) odd>>=1n
    assert.notEqual((q*q-a*b)%odd,0n)
  }
})

// Coordinates are unrestricted here. Keep both open arcs at their
// nearest bulges. At the joint P=(d,-d) their chords are (d,w+d) and
// (-w-d,-d), with d=1-k²-2k and w=4k. These are (1-k²,2k) and
// (k²-1,2k) rotated by 45 degrees and scaled by sqrt(2). Both tangent
// lines are y=x in local coordinates. Compute the small residual exactly
// and translate by P before storing endpoints so w+d never rounds.
function placement(raw,graph) {
  const q=1n<<53n,p=BigInt(quarter*2**53)
  const residual=q*q-p*p-2n*p*q
  assert.ok(residual>0n && residual<q)
  const d=Number(residual)*2**-106,w=4*quarter
  const points=graph.points.map(()=>[d,-d])
  // In units of d the closed arcs lie on the circle with center
  // (33,-33)/8 and squared radius 1250/64. Its two chords from P
  // are (1,-7) and (7,-1). The open arcs touch it from the other side.
  for (const {source,start,end} of graph.angleBounds) {
    const arc=raw[source],disk=arc.center[1]===raw[1].center[1]
    const [left,right]=disk?[[2*d,-8*d],[8*d,-2*d]]:[[-w,-2*d],[2*d,w]]
    points[start]=arc.startAngle===0?right:left
    points[end]=arc.startAngle===0?left:right
  }
  return points
}

for (const suffix of ['','/reverse']) test(id+suffix+' closes by changing only the disk bulges',async()=>{
  const {raw}=[...angleNetworkCases()].find(row=>row.id===id+suffix)
  const graph=await computeAlgebraicNetwork(structuredClone(raw))
  const network=auditNetwork(raw,graph)
  const {oneStep,witness,result}=auditLayout(raw,graph)
  assert.equal(result.status,'excluded')
  assert.equal(witness.kind,'cycle')
  assert.equal(result.coordinates,'unrestricted')
  assert.equal(result.tuples,27)
  const recovered={points:oneStep.assignment.points,bulges:oneStep.bulges}
  const labels=tangentLabels(raw,graph,network,recovered)
  verifyTangentLabels(raw,graph,network,recovered,labels)
  assert.notDeepEqual(labels.after,labels.before)

  const {base}=oneStep
  const disk=witness.path.map(h=>h>>1)
  assert.deepEqual(disk.map(i=>Math.abs(base.bulges[i])).sort((a,b)=>a-b),[quarter,quarter,1])
  const bulges=base.bulges.map((k,i)=>{
    assert.equal(disk.includes(i),graph.edges[i].uses.some(u=>u.source===1))
    if (disk.includes(i)) return Math.sign(k)*(Math.abs(k)===1?3/4:1/2)
    assert.equal(Math.abs(k),quarter)
    return k
  })
  const points=placement(raw,graph),candidate={points,bulges}
  verifyProjectedLabels(graph,candidate,labels.before)
  assert.deepEqual(auditRoundedEmbedding(graph,candidate).topology,network.topology)

  // Reverting any one edit leaves the walks valid but loses smoothness.
  for (const i of disk) {
    const partial={points,bulges:bulges.with(i,base.bulges[i])}
    auditRoundedEmbedding(graph,partial)
    assert.throws(()=>verifyProjectedLabels(graph,partial,labels.before),/tangent label mismatch/)
  }
})
