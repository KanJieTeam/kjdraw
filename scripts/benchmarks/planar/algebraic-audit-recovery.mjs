// Recovery is a separate experiment on a refused nearest projection.
// Each coordinate may move to either immediate finite neighbor, even
// when the original was exactly representable. Lines stay straight.
// An arc retains its turn and uses at most one neighboring bulge word,
// so underflow forces +/- MIN_VALUE. Shared vertices and shared atoms
// are moved once for all uses. No drawing or original proof is changed.
import {isDeepStrictEqual as same} from 'node:util'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {ensure} from './algebraic-audit-geometry.mjs'
import {auditRoundingRefusal,verifyRoundingRefusal} from './algebraic-audit-round.mjs'
import {roundPoint} from './algebraic-audit-round-coordinate.mjs'
import {roundBulge} from './algebraic-audit-round-bulge.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {tangentLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyTangentLabels} from './algebraic-audit-tangent-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {assignVertices} from './algebraic-audit-recovery-matching.mjs'
import {verifyAssignment} from './algebraic-audit-recovery-matching-proof.mjs'
import {contactGrid,verifyContactGrid,adjacentBulge} from './algebraic-audit-recovery-contact.mjs'
import {findEmbedding,failure,preferTangents} from './algebraic-audit-recovery-search.mjs'

const reasons=new Set(['rounded non-vertex contact','rounded vertex collision','bulge underflow'])
export const supportsRecovery=witness=>reasons.has(witness.reason)

export function baseline(raw,graph,network) {
  const points=graph.points.map(p=>roundPoint(p,graph.exponent))
  const bulges=graph.edges.map((_,i)=>{
    try {
      return roundBulge(raw,graph,i,network.gridExponent)
    } catch (error) {
      if (error.message!=='bulge underflow') throw error
      return 0
    }
  })
  return {points,bulges}
}

export {restoreBulges as saturate}
export function restoreBulges(raw,graph,base) {
  return graph.edges.map(({uses:[{source,reverse}]},i)=>{
    const r=raw[source],turn=Array.isArray(r)?Math.sign(r[2]):r.clockwise?-1:1
    return base.bulges[i] || (turn?(reverse?-turn:turn)*Number.MIN_VALUE:0)
  })
}

function obstruction(graph,base,witness) {
  const homes=new Map()
  for (const [i,p] of base.points.entries()) {
    const key=p.join('/')
    if (homes.has(key)) return {kind:'collision',vertices:[homes.get(key),i]}
    homes.set(key,i)
  }
  if (witness.reason!=='rounded non-vertex contact') return null
  const {edges}=witness
  if (witness.fixed) return {kind:'fixed contact',edges}
  const rows=contactGrid(graph,base,edges)
  return rows?{kind:'adjacent contacts',edges,rows}:null
}

function checkObstruction(graph,base,witness,block,initial) {
  if (block===null) return 'unknown'
  if (block.kind==='collision') {
    const ids=block.vertices
    ensure(Object.keys(block).length===2 && Array.isArray(ids) && ids.length===2 &&
      ids[0]!==ids[1] && ids.every(i=>Number.isSafeInteger(i) && i>=0 && i<base.points.length) &&
      same(base.points[ids[0]],base.points[ids[1]]),'invalid fixed vertex obstruction')
    return 'impossible'
  }
  ensure(witness.reason==='rounded non-vertex contact','unrelated contact obstruction')
  if (block.kind==='fixed contact') {
    ensure(Object.keys(block).length===2 && same(block.edges,witness.edges) && witness.fixed,
      'movable contact')
    return 'impossible'
  }
  ensure(block.kind==='adjacent contacts' && Object.keys(block).length===3,'invalid contact obstruction')
  // The first contact can be avoidable while another pair obstructs all
  // choices. Bind this new pair independently to the verified geometry.
  // A zero at an underflowed arc cannot stand in for a fixed line.
  const {edges}=block
  ensure(Array.isArray(edges) && edges.length===2 && edges[0]!==edges[1] &&
    edges.every(i=>Number.isSafeInteger(i) && i>=0 && i<graph.edges.length &&
      base.bulges[i]===initial[i]),'invalid contact pair')
  verifyContactGrid(graph,base,block.edges,block.rows)
  return 'no adjacent'
}

// Recompute conclusions from submitted data. In particular, neither the
// matching search nor the heuristic choice of coordinates is replayed.
function inspect(raw,graph,network,{witness,base,block,assignment,bulges}) {
  ensure(supportsRecovery(witness),'unsupported recovery refusal')
  const distance=verifyRecoveryBase(raw,graph,network,base)
  const initial=restoreBulges(raw,graph,base)
  const fixed=checkObstruction(graph,base,witness,block,initial)
  verifyAssignment(base.points,assignment)
  if (assignment.kind==='crowded') {
    ensure(bulges===null && block?.kind==='collision','invalid crowded recovery')
    return {status:'crowded',fixed}
  }
  const {status,...details}=inspectRecoveryImage(raw,graph,network,base,
    {points:assignment.points,bulges},distance,initial)
  ensure(status!=='certified' || details.moved || !block,'contradictory recovery obstruction')
  return {status,fixed:details.moved===0?'certified':fixed,...details}
}

// Both coordinate budgets use identical arc, embedding, tangent and
// drift checks. The caller proves the coordinate budget separately.
export function inspectRecoveryImage(raw,graph,network,base,candidate,distance,initial) {
  const {points,bulges}=candidate
  ensure(Array.isArray(bulges) && bulges.length===base.bulges.length,'missing recovery bulge')
  for (const [i,b] of base.bulges.entries()) {
    if (!b) ensure(bulges[i]===initial[i],'incorrect underflow or straight recovery')
    else adjacentBulge(b,bulges[i])
  }
  let embedding
  try {
    embedding=auditRoundedEmbedding(graph,candidate)
  } catch (error) {
    // A rejected assignment is never a proof against other assignments.
    return {status:'unresolved',reason:failure(error)}
  }
  const moved=points.reduce((n,[x,y],i)=>n+Number(x!==base.points[i][0] || y!==base.points[i][1]),0)
  const changed=bulges.reduce((n,b,i)=>n+Number(b!==base.bulges[i]),0)
  const labels=tangentLabels(raw,graph,network,candidate)
  verifyTangentLabels(raw,graph,network,candidate,labels)
  const tangents=same(labels.before,labels.after)?'preserved':'changed'
  const drift=recoveryDrift(graph,base,candidate,distance.upper)
  return {status:'certified',moved,changed,tangents,
    drift,topology:embedding.topology}
}

// Called by the offline replay after the exact network and the local
// refusal have both been verified. No production geometry is imported.
// The span exchange baseline records the first topological witness.
// Other studies may improve tangent labels before certifying the image.
export function recoverVerified(raw,graph,network,witness,{preferTangents:refine=true}={}) {
  ensure(supportsRecovery(witness),'unsupported recovery refusal')
  const base=baseline(raw,graph,network)
  let block=obstruction(graph,base,witness)
  let assignment=assignVertices(base.points),bulges=null
  if (assignment.kind==='assigned') {
    const initial=restoreBulges(raw,graph,base)
    const tried=new Set()
    function inspectPair(edges) {
      if (block || witness.reason!=='rounded non-vertex contact') return
      const key=edges.slice().sort((a,b)=>a-b).join('/')
      if (tried.has(key)) return
      tried.add(key)
      const rows=contactGrid(graph,base,edges)
      if (rows) block={kind:'adjacent contacts',edges,rows}
    }
    const first=findEmbedding(graph,base,initial,assignment.points,block,inspectPair)
    const found=refine?preferTangents(raw,graph,network,base,initial,first,!block):first
    if (found) assignment={kind:'assigned',points:found.points}
    bulges=found?.bulges??initial
  }
  const submitted={witness,base,block,assignment,bulges}
  return {...submitted,result:inspect(raw,graph,network,submitted)}
}

export function auditRecovery(raw,graph,options) {
  const witness=auditRoundingRefusal(raw,graph,options)
  return recoverVerified(raw,graph,auditNetwork(raw,graph,options),witness,options)
}

export function replayRecovery(raw,graph,proof,options) {
  verifyRoundingRefusal(raw,graph,proof.witness,options)
  const {witness,base,block,assignment,bulges}=proof
  const submitted={witness,base,block,assignment,bulges}
  const result=inspect(raw,graph,auditNetwork(raw,graph,options),submitted)
  ensure(same({...submitted,result},proof),'recovery evidence mismatch')
  return {...submitted,result}
}
