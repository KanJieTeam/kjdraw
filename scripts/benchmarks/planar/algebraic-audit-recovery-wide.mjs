// Separate experiment after a proved one-step Hall deficit. Only the
// coordinate budget grows. Keep the original one-step rules for bulges.
import {isDeepStrictEqual as same} from 'node:util'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {ensure} from './algebraic-audit-geometry.mjs'
import {auditRecovery,replayRecovery,inspectRecoveryImage,restoreBulges}
  from './algebraic-audit-recovery.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {verifyRadius} from './algebraic-audit-recovery-radius.mjs'
import {placeChain} from './algebraic-audit-recovery-chain.mjs'
import {placeShells} from './algebraic-audit-recovery-shells.mjs'
import {shellExclusion} from './algebraic-audit-recovery-shell-proof.mjs'

function requireCrowded(recovery) {
  ensure(recovery.result.status==='crowded' && recovery.assignment.kind==='crowded',
    'missing one-step obstruction')
}

// The caller checked the exact network, the local refusal and the
// submitted Hall subset. Do not derive any conclusion from the layout
// generator, the fixture name or the claimed step count.
function measure(raw,graph,network,recovery,image) {
  const {base,assignment}=recovery
  const {lower:capacity,upper}=verifyRadius(base.points,image.points,assignment.vertices)
  const distance=verifyRecoveryBase(raw,graph,network,base)
  const result=inspectRecoveryImage(raw,graph,network,base,image,distance,restoreBulges(raw,graph,base))
  if (result.status!=='certified') return null
  const exclusion=capacity===2 && upper>2?shellExclusion(raw,graph,base):null
  const lower=exclusion?.lower??capacity
  ensure(lower>=2 && lower<=upper,'inconsistent embedding radius')
  return {...result,capacity,exclusion,lower,upper}
}

// For the offline reader immediately after recovery verification. A null
// result means no candidate was certified, even if a wider one exists.
export function radiusVerified(raw,graph,network,recovery) {
  requireCrowded(recovery)
  const {base}=recovery
  const points=placeChain(graph,base)??placeShells(raw,graph,base)
  if (!points) return null
  const image={points,bulges:restoreBulges(raw,graph,base)}
  const result=measure(raw,graph,network,recovery,image)
  return result?{recovery,image,result}:null
}

export function auditRadiusRecovery(raw,graph,options) {
  const recovery=auditRecovery(raw,graph,options)
  return radiusVerified(raw,graph,auditNetwork(raw,graph,options),recovery)
}

export function replayRadiusRecovery(raw,graph,proof,options) {
  const recovery=replayRecovery(raw,graph,proof.recovery,options)
  requireCrowded(recovery)
  const {points,bulges}=proof.image,image={points,bulges}
  const result=measure(raw,graph,auditNetwork(raw,graph,options),recovery,image)
  ensure(result && same({recovery,image,result},proof),'radius recovery evidence mismatch')
  return {recovery,image,result}
}
