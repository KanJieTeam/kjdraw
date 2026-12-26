// Conditional on a verified one-step Hall obstruction. Minimize the
// largest componentwise binary64 rank displacement from the nearest
// projection. Both signs of zero denote one site. Keep the same bulge
// domain as in recovery. This does not minimize physical distance.
import {isDeepStrictEqual as same} from 'node:util'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {ensure} from './algebraic-audit-geometry.mjs'
import {auditRecovery,replayRecovery,saturate} from './algebraic-audit-recovery.mjs'
import {placeChain} from './algebraic-audit-recovery-chain.mjs'
import {placeShells} from './algebraic-audit-recovery-shells.mjs'
import {verifyRadius} from './algebraic-audit-recovery-radius.mjs'
import {shellExclusion} from './algebraic-audit-recovery-shell-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {adjacentBulge} from './algebraic-audit-recovery-contact.mjs'
import {failure} from './algebraic-audit-recovery-search.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {tangentLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyTangentLabels} from './algebraic-audit-tangent-proof.mjs'

function inspect(raw,graph,network,oneStep,candidate) {
  const {base,assignment}=oneStep
  ensure(oneStep.result.status==='crowded','expected a crowded projection')
  const {points,bulges}=candidate
  const {lower:capacity,upper}=verifyRadius(base.points,points,assignment.vertices)
  ensure(capacity>1,'invalid one-step lower bound')
  const shells=shellExclusion(raw,graph,base)
  const lower=Math.max(capacity,shells?.lower??0)
  const initial=saturate(raw,graph,base)
  ensure(Array.isArray(bulges) && bulges.length===initial.length,'invalid expanded bulges')
  for (const [i,k] of initial.entries()) {
    if (base.bulges[i]) adjacentBulge(k,bulges[i])
    else ensure(k===bulges[i],'invalid expanded line or underflow')
  }
  const {topology}=auditRoundedEmbedding(graph,candidate)
  ensure(upper>=lower,'inconsistent radius bounds')
  const labels=tangentLabels(raw,graph,network,candidate)
  verifyTangentLabels(raw,graph,network,candidate,labels)
  const tangents=same(labels.before,labels.after)?'preserved':'changed'
  const prior=verifyRecoveryBase(raw,graph,network,base)
  const drift=recoveryDrift(graph,base,candidate,prior.upper)
  return {capacity,shells,lower,upper,tangents,drift,topology}
}

// Called after recoverVerified. A missing construction leaves open
// whether a wider solution exists. Arithmetic failures propagate.
export function expandVerified(raw,graph,network,oneStep) {
  ensure(oneStep.result.status==='crowded','expected a crowded projection')
  const {base}=oneStep
  const points=placeChain(graph,base)??placeShells(raw,graph,base)
  if (!points) return null
  const candidate={points,bulges:saturate(raw,graph,base)}
  try {
    const result=inspect(raw,graph,network,oneStep,candidate)
    return {candidate,result}
  } catch (error) {
    failure(error)
    return null
  }
}

export function auditExpansion(raw,graph,options) {
  const oneStep=auditRecovery(raw,graph,options)
  const wider=expandVerified(raw,graph,auditNetwork(raw,graph,options),oneStep)
  return wider?{oneStep,...wider}:null
}

// Replay uses the submitted coordinates, including alternative placements.
// No matching, chain layout or circle layout is run here.
export function replayExpansion(raw,graph,proof,options) {
  const {oneStep,candidate}=proof
  replayRecovery(raw,graph,oneStep,options)
  const result=inspect(raw,graph,auditNetwork(raw,graph,options),oneStep,candidate)
  ensure(same(proof,{oneStep,candidate,result}),'expanded recovery evidence mismatch')
  return {oneStep,candidate,result}
}
