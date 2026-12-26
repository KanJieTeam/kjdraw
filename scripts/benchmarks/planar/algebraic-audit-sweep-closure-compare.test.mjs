import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {closureImages} from './algebraic-audit-sweep-forest.mjs'
import {fitForest} from './algebraic-audit-sweep-fit.mjs'
import {sweepPaths} from './algebraic-audit-sweep-paths.mjs'
import {saturate} from './algebraic-audit-recovery.mjs'
import {projectedLabels} from './algebraic-audit-tangent-labels.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {refineDrift,replayDrift} from './algebraic-audit-sweep-refine.mjs'

// Earlier admissible extra-displacement bounds, in the original units.
// An angular search may find a feasible witness earlier but with greater
// drift. Continue an independent, deeper comparison on these five inputs.
// Never apply these budgets to the original-to-nearest part of the proof.
const ceilings=[
  [186,1600489476304663876053134207692675457n,-105],
  [281,108732727082419876675545717101n,-94],
  [336,686197437171013n,-28],
  [408,19277361175062559956187379984993453n,-102],
  [508,2161116937283923n,-48]
]
const fixtures=Array.from(mixedAngleCases(509))
const ticks=d=>BigInt(d.mantissa)<<BigInt(4096+d.exponent)
const copy=x=>JSON.parse(JSON.stringify(x))

function search(raw,graph,proof,limit) {
  if (ticks(proof.result.drift.extra)<=limit) return proof
  const {base,labels}=proof
  const prior=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
  const turns=saturate(raw,graph,base)
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  const paths=sweepPaths(graph,turns,labels).map(path=>{
    const vertices=path.map(at),j=vertices.indexOf(Math.min(...vertices))
    return path.slice(j).concat(path.slice(0,j))
  }).sort((a,b)=>a.length-b.length || at(a[0])-at(b[0]))
  const seen=new Set()
  for (const image of closureImages(graph,base,turns,labels,paths)) {
    const key=JSON.stringify(image)
    if (seen.has(key)) continue
    seen.add(key)
    if (seen.size>256) break
    if (projectedLabels(graph,image).some((l,i)=>l!==labels[i])) continue
    try {
      auditRoundedEmbedding(graph,image)
    } catch (error) {
      if (error.witness || error.message==='invalid left turn') continue
      throw error
    }
    const candidate=fitForest(graph,base,image,true)
    const drift=recoveryDrift(graph,base,candidate,prior.upper)
    if (ticks(drift.extra)>limit) continue
    // Keep every original source, tangent label, face and walk. The
    // independent consumer must validate the entire replacement image.
    return {...proof,candidate,result:{...proof.result,drift}}
  }
  assert.fail('no closure within the previous displacement ceiling')
}

for (const [id,m,e] of ceilings) test('recover the earlier dyadic drift ceiling for '+id,async()=>{
  const {id:name,raw}=fixtures[id]
  assert.equal(name,'angle/random/'+id)
  const graph=await computeAlgebraicNetwork(raw.map(c=>Array.isArray(c)?
    {start:[c[0],c[1],0],bulge:c[2],end:[c[3],c[4],0]}:structuredClone(c)))
  const proof=auditSweep(raw,graph)
  assert.equal(proof.result.status,'constructed')
  const limit=m<<BigInt(4096+e)
  const alternate=search(raw,graph,proof,limit)
  assert.deepEqual(replaySweep(raw,graph,copy(alternate)),alternate)
  const {base,candidate,result:{drift}}=alternate
  assert.ok(ticks(drift.extra)<=limit && ticks(drift.upper)<=ticks(proof.result.drift.upper))
  const interval=refineDrift(graph,base,candidate,drift.extra,10)
  assert.deepEqual(replayDrift(graph,base,candidate,copy(interval)),interval)
  assert.ok(ticks(interval.upper)<=limit && ticks(interval.lower)>0n)
  if (ticks(drift.extra)<ticks(proof.result.drift.extra)) {
    const stale={...alternate,result:proof.result}
    assert.throws(()=>replaySweep(raw,graph,copy(stale)),/sweep evidence mismatch/)
  }
})
