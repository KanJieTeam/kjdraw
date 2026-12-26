// A separate study on refused nearest projections. A coordinate may
// move one rank, or as far as the selected expansion if a Hall witness
// excluded radius one. Bulges remain in the original one-step domain,
// including the mandatory signed minimum for a rounded-to-zero arc.
// The question is preservation of ALL original signed tangent classes,
// no new parallel pairs, and a certified embedding. It does not require
// absolute tangent directions, curvature or exact source supports.
import {isDeepStrictEqual as same} from 'node:util'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {ensure} from './algebraic-audit-geometry.mjs'
import {auditRecovery,replayRecovery,saturate} from './algebraic-audit-recovery.mjs'
import {expandVerified,replayExpansion} from './algebraic-audit-recovery-expand.mjs'
import {verifyRadius} from './algebraic-audit-recovery-radius.mjs'
import {adjacentBulge} from './algebraic-audit-recovery-contact.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {tangentLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyTangentLabels,verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'
import {localDomains,blockedPair} from './algebraic-audit-layout-pair.mjs'
import {blockedCircuit} from './algebraic-audit-layout-cycle.mjs'
import {blockedGrid,scaleBound} from './algebraic-audit-layout-grid.mjs'
import {joinLayout,straighten,straightLower} from './algebraic-audit-layout-placements.mjs'
import {verifyBlockedCircuit,verifyBlockedGrid,verifyBlockedPair,verifyScaleBound}
  from './algebraic-audit-layout-pair-proof.mjs'

function context(raw,graph,network,oneStep,expanded) {
  const {base,result,assignment,bulges}=oneStep
  ensure(expanded?result.status==='crowded':result.status==='certified','missing layout basis')
  const image=expanded?.candidate??{points:assignment.points,bulges}
  const radius=expanded?.result.upper??1
  const labels=tangentLabels(raw,graph,network,image)
  verifyTangentLabels(raw,graph,network,image,labels)
  return {raw,graph,network,base,radius,initial:saturate(raw,graph,base),before:labels.before,
    retained:same(labels.before,labels.after)}
}

function propose({graph,base,initial,before,radius,retained}) {
  if (retained) return {kind:'selected'}
  const path=blockedCircuit(base,initial,before)
  if (path) return {kind:'cycle',path}
  const domains=localDomains(graph,base,initial,before)
  let best=null
  for (const pair of domains.constraints()) {
    const bound=blockedGrid(graph,base,initial,pair)
    if (bound && (!best || bound.radius>best.radius)) best=bound
    if (best?.radius===2**52) break
  }
  if (best && best.radius>=radius) return {kind:'grid',...best}
  const straight=straighten(graph,base,initial,before,radius)
  if (straight) return {kind:'straight',...straight}
  if (radius===1) {
    const pair=blockedPair(domains)
    if (pair) return {kind:'pair',pair,through:scaleBound(graph,base,initial,pair)??radius}
    const candidate=joinLayout(graph,domains,before)
    if (candidate) return {kind:'joined',candidate}
  }
  return {kind:'unknown'}
}

function placement({raw,graph,network,base,initial,before},candidate) {
  const {points,bulges}=candidate
  const {upper}=verifyRadius(base.points,points,[0])
  ensure(same(candidate,{points,bulges}) && Array.isArray(bulges) &&
    bulges.length===initial.length,'invalid layout atoms')
  for (const [i,k] of base.bulges.entries()) {
    if (k) adjacentBulge(k,bulges[i])
    else ensure(initial[i]===bulges[i],'changed layout line or underflow')
  }
  verifyProjectedLabels(graph,candidate,before)
  const {topology}=auditRoundedEmbedding(graph,candidate)
  const prior=verifyRecoveryBase(raw,graph,network,base)
  const drift=recoveryDrift(graph,base,candidate,prior.upper)
  return {upper,topology,drift}
}

function inspect(ctx,witness) {
  const {graph,base,initial,before,radius,retained}=ctx
  const {kind,path,candidate,pair}=witness
  function record(fields,result) {
    ensure(same(witness,{kind,...fields}),'unexpected layout witness data')
    return {witness,result:{radius,...result}}
  }
  if (retained) {
    ensure(kind==='selected','contradictory layout proof')
    return record({},{status:'preserved'})
  }
  const args=[graph,base,initial,before]
  if (kind==='cycle') {
    const tuples=verifyBlockedCircuit(...args,path)
    return record({path},{status:'excluded',coordinates:'unrestricted',tuples})
  }
  if (kind==='grid') {
    verifyBlockedGrid(...args,pair,witness.radius)
    ensure(witness.radius>=radius,'layout grid bound too small')
    return record({pair,radius:witness.radius},{status:'excluded',through:witness.radius})
  }
  if (kind==='pair') {
    verifyBlockedPair(...args,pair,radius)
    const {through}=witness
    if (through!==radius) {
      ensure(through>radius,'layout pair radius too small')
      verifyScaleBound(...args,pair,through)
    }
    return record({pair,through},{status:'excluded',through})
  }
  if (kind==='straight') {
    const lower=straightLower(...args,path)
    const image=placement(ctx,candidate)
    ensure(radius<lower && lower===image.upper,'unproved straight layout optimum')
    return record({path,candidate},{status:'wider',lower,...image})
  }
  if (kind==='joined') {
    const image=placement(ctx,candidate)
    ensure(image.upper<=radius,'layout exceeds tested radius')
    return record({candidate},{status:'alternative',...image})
  }
  ensure(kind==='unknown','invalid layout witness')
  return record({},{status:'unresolved'})
}

// Called on a verified baseline and (when needed) verified expansion.
export function layoutVerified(raw,graph,network,oneStep,expanded) {
  const ctx=context(raw,graph,network,oneStep,expanded)
  return inspect(ctx,propose(ctx))
}

export function auditLayout(raw,graph,options) {
  const network=auditNetwork(raw,graph,options)
  const oneStep=auditRecovery(raw,graph,options)
  const expanded=oneStep.result.status==='crowded'?expandVerified(raw,graph,network,oneStep):null
  return {oneStep,expanded,...layoutVerified(raw,graph,network,oneStep,expanded)}
}

// Replay verifies the submitted placement or obstruction directly.
// Neither the candidate search nor the obstruction finder runs here.
export function replayLayout(raw,graph,proof,options) {
  const {oneStep,expanded,witness}=proof
  if (expanded!==null) {
    ensure(!Object.hasOwn(expanded,'oneStep'),'duplicate layout basis')
    replayExpansion(raw,graph,{oneStep,...expanded},options)
  } else replayRecovery(raw,graph,oneStep,options)
  const ctx=context(raw,graph,auditNetwork(raw,graph,options),oneStep,expanded)
  const checked={oneStep,expanded,...inspect(ctx,witness)}
  ensure(same(checked,proof),'layout evidence mismatch')
  return checked
}
