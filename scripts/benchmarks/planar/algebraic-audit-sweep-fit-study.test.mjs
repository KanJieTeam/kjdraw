import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {forestImages,pairedImages} from './algebraic-audit-sweep-forest.mjs'
import {sweepPaths} from './algebraic-audit-sweep-paths.mjs'
import {saturate} from './algebraic-audit-recovery.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {fitForest,fitTranslation} from './algebraic-audit-sweep-fit.mjs'

// Formerly unresolved examples. Match by fixture id, not by the outcome
// of any of the current searches. Keep the pre-fit comparison independent
// of the orientation and the choice of an optimal translation.
const ids=new Set([
  1,9,15,19,20,22,26,34,35,37,39,42,51,61,84,86,119,123,124,130,136,146,151,
  152,153,154,161,167,170,172,180,182,184,188,189,192,202,206,209,214,219,220,
  226,236,238,246,249,251,263,264,265,268,269,284,290,297,315,326,337,352,353,
  355,356,374,380,386,418,426,430,436,437,438,439,440,463,468,473,477,478,483,
  489,504,510
].map(i=>'angle/random/'+i))
const units=({mantissa,exponent})=>BigInt(mantissa)<<BigInt(2149+exponent)
const zero={mantissa:'0',exponent:0}

function first(raw,graph,{base,labels}) {
  const turns=saturate(raw,graph,base),paths=sweepPaths(graph,turns,labels)
  for (const candidates of [forestImages(graph,turns,labels,paths[0]),
    pairedImages(graph,turns,labels,paths)]) {
    for (const candidate of candidates) {
      try {
        verifyProjectedLabels(graph,candidate,labels)
        auditRoundedEmbedding(graph,candidate)
        return candidate
      } catch (e) {
        if (!/tangent label mismatch|invalid left turn|rounded non-vertex contact|incorrect face ownership|rounded edge overlap/.test(e.message)) throw e
      }
    }
  }
  assert.fail('missing pre-fit embedding')
}

test('compare each certified adjustment with its first embedded forest',async t=>{
  let count=0,strict=0,large=0,reranked=0
  for (const {id,raw} of mixedAngleCases()) if (ids.has(id)) {
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],end:[a[3],a[4],0],bulge:a[2]}:structuredClone(a)))
    const proof=auditSweep(raw,graph)
    assert.equal(proof.result.status,'constructed',id)
    const old=first(raw,graph,proof)
    // The fixed-layout fitter cannot change any turn. The independent
    // layout search can choose a different phase, but must also beat or
    // tie the fitted first image, not just its unfitted version.
    const fitted=fitForest(graph,proof.base,old)
    assert.deepEqual(old.bulges,fitted.bulges,id)
    verifyProjectedLabels(graph,fitted,proof.labels)
    auditRoundedEmbedding(graph,fitted)
    const before=units(recoveryDrift(graph,proof.base,old,zero).extra)
    const adjusted=units(recoveryDrift(graph,proof.base,fitted,zero).extra)
    const after=units(proof.result.drift.extra)
    assert.ok(after<=adjusted && adjusted<=before,id)
    if (after<adjusted) reranked++
    if (after<before) strict++
    if (1024n*after<before) large++
    assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof,id)
    count++
  }
  assert.equal(count,ids.size)
  assert.ok(strict>0 && large>0)
  assert.ok(reranked>0)
  t.diagnostic(JSON.stringify({count,strict,over1024:large,reranked}))
})

test('restoring an underflowed turn can give a nonconvex translation objective',()=>{
  const graph={points:[{},{}],edges:[{from:0,to:1}]}
  const base={points:[[0,0],[1,0]],bulges:[0]}
  const costs=[0,1,2].map(t=>{
    const candidate={points:[[-2+t,-2-t],[3+t,2-t]],bulges:[Number.MIN_VALUE]}
    assert.equal(fitTranslation(graph,base,candidate,0),null)
    return units(recoveryDrift(graph,base,candidate,zero).extra)
  })
  assert.ok(2n*costs[1]>costs[0]+costs[2])
})
