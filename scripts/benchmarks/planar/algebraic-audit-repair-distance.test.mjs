import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditRounding,auditRoundedEmbedding} from './algebraic-audit-round.mjs'
import {auditRepair,replayRepair} from './algebraic-audit-repair.mjs'
import {suites} from './algebraic-audit-suites.mjs'
import {projectedLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'
import {adjacentPossible} from './algebraic-audit-repair-discrete.mjs'

async function subject(suite,id) {
  const {raw}=[...suites[suite][0]()].find(row=>row.id===id)
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const proof=auditRepair(raw,graph)
  assert.deepEqual(replayRepair(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  const baseline=auditRounding(raw,graph)
  assert.equal(adjacentPossible(graph,baseline.projection,baseline.tangents.labels.before),false)
  const reject=edit=>{
    const bad=structuredClone(proof)
    edit(bad.records[0])
    assert.throws(()=>replayRepair(raw,graph,bad))
  }
  return {raw,graph,proof,baseline,reject}
}

test('the four-arc cycle proof binds to the projected graph in either storage direction',async()=>{
  for (const suffix of ['','/reverse']) {
    const {proof,reject}=await subject('circles','vertical-1.0000000037252903'+suffix)
    assert.equal(proof.result.status,'impossible')
    assert.deepEqual(proof.result.reasons,{'cycle rotation':1})
    reject(r=>r.cycle.steps.pop())
    reject(r=>r.cycle.steps[0]*=-1)
  }
})

test('any same-turn binary64 repair of the large gap must leave the source by over 15258 units',async()=>{
  for (const suffix of ['','/reverse']) {
    const {raw,graph,proof,baseline,reject}=await subject('angles','angle/support/large/left-gap'+suffix)
    const R=1e9,dy=2**-21
    assert.equal(raw.length,1)
    assert.deepEqual(raw[0].center,[-R,R,0])
    assert.equal(raw[0].radius,R)
    const {projection,distance}=baseline
    assert.deepEqual(projection.points,[[-2*R,R-dy],[-2*R,R+dy],[0,R]])
    assert.deepEqual(graph.edges.map(e=>[e.from,e.to]),suffix?[[1,2],[2,0]]:[[0,2],[2,1]])
    assert.deepEqual(projection.bulges,Array(2).fill((suffix?-1:1)*(1-2**-52)))
    // Without a tangency requirement the nearest projection is within
    // 2^-22 of the true curve, including the proxy displacement.
    const {mantissa,exponent}=distance.upper
    assert.ok(exponent<=-22 && BigInt(mantissa)<1n<<BigInt(-22-exponent))

    assert.equal(proof.result.status,'unresolved')
    const [{gap}]=proof.records
    assert.deepEqual(gap,{u:String(2*R/dy),v:'1',bits:16})
    // The certified gap forces |b| > 1 + 1/65536 for one arc. Its
    // midpoint has y = (A.y+B.y)/2 - b*(B.x-A.x)/2. In either storage
    // direction |y-R| exceeds R*(1+1/65536) - dy/2. Every point of
    // the original arc lies in the strip |y-R|<=R. This is a lower
    // bound on Hausdorff distance, independent of any parametrization.
    assert.ok((BigInt(R)-15258n*65536n)*64n>1n)
    reject(r=>r.gap.bits--)
    reject(r=>r.gap.u=String(2n*BigInt(r.gap.u)))
  }
})

test('all sixteen tangent repairs of combination 72 are accounted for on the projected grid',async()=>{
  const {graph,proof,baseline,reject}=await subject('mixtures','combination/72')
  assert.equal(proof.result.status,'wider')
  assert.equal(proof.embedding.status,'certified')
  const choices=[[1/8,3/2],[1/2,3/4],[3/4,1/2],[3/2,1/8]]
  assert.deepEqual(proof.records.map(r=>r.seed),[3,5])
  for (const {grid,trials} of proof.records) {
    assert.deepEqual(grid,{u:'2',v:'1',values:choices.map(([k])=>k)})
    assert.deepEqual(trials.map(t=>t.values.map(Math.abs)),choices)
  }
  const {projection,tangents}=baseline
  const fixed=projection.bulges.slice(0,3)
  const selected=projection.bulges.slice()
  for (const {edge,bulge} of proof.result.changes) selected[edge]=bulge
  assert.deepEqual(selected,[...fixed,-0.5,-0.75,0.5,0.75])

  // All coordinates are multiples of 1/4. For a fixed chord the
  // maximum movement under the rational parametrization is attained
  // at its midpoint. Compare squared movements in units 2^-114.
  const step=(k,i)=>BigInt(k*2**54)-BigInt(projection.bulges[i]*2**54)
  function peak(bulges) {
    let value=0n
    for (const [i,{from,to}] of graph.edges.entries()) {
      const [x,y]=projection.points[from],[u,v]=projection.points[to]
      const length=BigInt(4*(x-u))**2n+BigInt(4*(y-v))**2n
      const d=length*step(bulges[i],i)**2n
      if (d>value) value=d
    }
    return value
  }
  const best=peak(selected)
  const counts={certified:0,'rounded non-vertex contact':0,'rounded edge overlap':0}
  for (const [a,b] of choices) for (const [c,d] of choices) {
    const candidate={points:projection.points,bulges:[...fixed,-a,-b,c,d]}
    const labels=projectedLabels(graph,candidate)
    verifyProjectedLabels(graph,candidate,labels)
    for (const [h,id] of tangents.labels.before.entries())
      assert.equal(labels[h],Math.sign(id)*labels[Math.abs(id)-1])
    assert.ok(peak(candidate.bulges)>=best)
    try {
      auditRoundedEmbedding(graph,candidate)
      assert.deepEqual(labels,tangents.labels.before)
      counts.certified++
    } catch (error) {
      assert.ok(['rounded non-vertex contact','rounded edge overlap'].includes(error.message))
      counts[error.message]++
    }
  }
  assert.deepEqual(counts,{certified:6,'rounded non-vertex contact':6,'rounded edge overlap':4})
  reject(r=>r.trials.splice(1,1))
  reject(r=>r.grid.values[1]=0.5+2**-53)
})
