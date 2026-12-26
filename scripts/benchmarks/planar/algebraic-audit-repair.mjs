// Offline feasibility audit. This never changes an input or an exported
// drawing. It considers only projections whose embedding was certified.
// Positions and straight edges are fixed. Arc signs stay fixed, but the
// magnitude need not preserve a major/minor classification.
//
// The constraint result covers every *original* tangent relation, including
// the relative direction. 'adjacent' permits at most one predecessor or
// successor per bulge. 'wider' proves that more is needed and exhibits a
// solution. 'unresolved' excludes that neighborhood. An optional gap
// on a component forces at least one of the first linked magnitudes to
// exceed 1+2^-bits in every solution. 'impossible'
// excludes all sign-preserving binary64 choices for at least one component.
// A separate embedding result tests the particular candidate, including
// absence of new parallel pairs. Rejecting it does not reject alternatives.
import {isDeepStrictEqual} from 'node:util'
import {auditRounding,auditRoundedEmbedding} from './algebraic-audit-round.mjs'
import {binary,ensure} from './algebraic-audit-geometry.mjs'
import {repairSystem,solveSystem} from './algebraic-audit-repair-system.mjs'
import {verifySystem} from './algebraic-audit-repair-system-proof.mjs'
import {adjacentPossible} from './algebraic-audit-repair-discrete.mjs'
import {projectedLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'

function ticks(value) {
  const [m,e]=binary(value)
  return m<<BigInt(e+1074)
}
const abs=x=>x<0n?-x:x
function dyadic(n,exponent) {
  if (!n) return {mantissa:'0',exponent:0}
  const low=n&-n
  return {mantissa:String(n/low),exponent:exponent+low.toString(2).length-1}
}

function movement(graph,{projection,distance},changes) {
  // For fixed endpoints and equal atom parameters, the difference
  // of (t-ib)/(2(1-ibt)) at b and c has magnitude
  // |b-c|(1-t²)/(2 |1-ibt| |1-ict|) <= |b-c|/2. Multiply by
  // the L1 chord length, in units of 2^-2149, and add the previous
  // end-to-end bound (including the true angle to proxy displacement).
  let peak=0n
  for (const {edge,bulge} of changes) {
    const {from,to}=graph.edges[edge]
    const [x,y]=projection.points[from],[u,v]=projection.points[to]
    const step=abs(ticks(projection.bulges[edge])-ticks(bulge))
    const error=(abs(ticks(x)-ticks(u))+abs(ticks(y)-ticks(v)))*step
    if (error>peak) peak=error
  }
  const extra=dyadic(peak,-2149)
  const {mantissa,exponent}=distance.upper,base=Math.min(exponent,-2149)
  const total=(BigInt(mantissa)<<BigInt(exponent-base))+(peak<<BigInt(-2149-base))
  return {extra,upper:dyadic(total,base)}
}

const rejected=new Set(['rounded non-vertex contact','rounded edge overlap',
  'invalid left turn','indistinguishable rays','incorrect face ownership',
  'exterior inconsistency','exterior walk misclassified'])

function inspect(graph,rounded,changes) {
  if (!changes) return null
  const {projection,tangents}=rounded
  let after=tangents.labels.after
  if (changes.length) {
    const candidate={points:projection.points,bulges:projection.bulges.slice()}
    for (const {edge,bulge} of changes) candidate.bulges[edge]=bulge
    after=projectedLabels(graph,candidate)
    verifyProjectedLabels(graph,candidate,after)
    try {
      auditRoundedEmbedding(graph,candidate)
    } catch (error) {
      const reason=error.message
      if (rejected.has(reason)) return {status:'refused',reason}
      if (reason.startsWith('inconclusive:')) return {status:'inconclusive',reason}
      throw error
    }
  }
  for (const [h,id] of tangents.labels.before.entries()) {
    ensure(after[h]===Math.sign(id)*after[Math.abs(id)-1],'repair lost a required tangent')
  }
  if (!isDeepStrictEqual(after,tangents.labels.before))
    return {status:'refused',reason:'additional parallel pair'}
  return {status:'certified',...movement(graph,rounded,changes)}
}

function check(graph,rounded,system,records) {
  const result=verifySystem(system,records)
  const local=adjacentPossible(graph,rounded.projection,rounded.tangents.labels.before)
  ensure(local===(result.status==='adjacent' || result.status==='unchanged'),
    'discrete repair comparison failed')
  const embedding=inspect(graph,rounded,result.changes)
  return {records,result,embedding}
}

// For the offline reader immediately after its projection checks.
export function repairVerified(graph,rounded) {
  const system=repairSystem(graph,rounded.projection,rounded.tangents.labels)
  return check(graph,rounded,system,solveSystem(system))
}

export function auditRepair(raw,graph,options) {
  return repairVerified(graph,auditRounding(raw,graph,options))
}

// Verify the supplied choices and obstructions. Do not regenerate them.
// Multiple correct obstruction witnesses may exist in the same component.
export function replayRepair(raw,graph,proof,options) {
  const rounded=auditRounding(raw,graph,options)
  const system=repairSystem(graph,rounded.projection,rounded.tangents.labels)
  const actual=check(graph,rounded,system,proof.records)
  ensure(isDeepStrictEqual(actual,proof),'repair evidence mismatch')
  return actual
}
