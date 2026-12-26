// Nearest-even exchange model. Project each vertex of the certified graph
// once, and each oriented atomic sweep once. A rejected projection is
// not a rejection of the exact input network. No corrective ULP moves.
import {isDeepStrictEqual} from 'node:util'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'
import {verifyCorrespondence} from './algebraic-audit-correspondence-proof.mjs'
import {roundPoint} from './algebraic-audit-round-coordinate.mjs'
import {roundBulge} from './algebraic-audit-round-bulge.mjs'
import {verifyProjection,verifyBulgeRange,verifyAtomRounding,verifyPointRounding}
  from './algebraic-audit-round-proof.mjs'
import {classifyContact} from './algebraic-audit-round-contact.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {auditTangents} from './algebraic-audit-tangent.mjs'
export {auditRoundedEmbedding}

function checked(raw,graph,closed,degreeMode) {
  const network=auditNetwork(raw,graph,{closed,degreeMode})
  verifyDisks(network.angles)
  verifyDisplacement(raw,graph,network,{degreeMode})
  verifyOrder(raw,graph,network)
  verifyCorrespondence(raw,graph,network)
  return network
}

function certify(raw,graph,network,projection) {
  const distance=verifyProjection(raw,graph,network,projection)
  const embedding=auditRoundedEmbedding(graph,projection)
  const tangents=auditTangents(raw,graph,network,projection)
  return {projection,distance,...embedding,tangents}
}

export function auditRounding(raw,graph,{closed=false,degreeMode}={}) {
  return roundVerified(raw,graph,checked(raw,graph,closed,degreeMode))
}

// Also used by the offline reader immediately after graph verification.
export function roundVerified(raw,graph,network) {
  const points=graph.points.map(p=>roundPoint(p,graph.exponent))
  const bulges=graph.edges.map((_,i)=>{
    try {
      return roundBulge(raw,graph,i,network.gridExponent)
    } catch (error) {
      if (error.message==='bulge overflow' || error.message==='bulge underflow') {
        verifyBulgeRange(raw,graph,network.gridExponent,i,error.message)
        error.witness={edge:i}
      }
      throw error
    }
  })
  return certify(raw,graph,network,{points,bulges})
}

// Use the submitted coordinates and sweeps for the cell checks. Do not
// obtain the expected result by running either rounding algorithm again.
export function replayRounding(raw,graph,proof,{closed=false,degreeMode}={}) {
  const network=checked(raw,graph,closed,degreeMode)
  // Rebuild the payload from the verified fields. Returning the submitted
  // object here would preserve unrelated claims inside proof.projection.
  const {points,bulges}=proof.projection
  const actual=certify(raw,graph,network,{points,bulges})
  if (!isDeepStrictEqual(proof,actual)) throw new Error('rounded evidence mismatch')
  return actual
}

function valid(id,items) {
  return Number.isSafeInteger(id) && id>=0 && id<items.length
}
function pair(ids,items) {
  if (!Array.isArray(ids) || ids.length!==2 || ids[0]===ids[1] ||
    !valid(ids[0],items) || !valid(ids[1],items)) throw new Error('invalid projection witness indices')
}

// Prove a local obstruction after checking the exact source. No sweep
// over other projected edges, rounding generator or search for roots is
// needed to validate the witness. Different valid witnesses may exist.
function local(raw,graph,network,{reason,point,vertices,edges,atoms,edge}) {
  const base=network.gridExponent
  if (reason==='rounded vertex collision') {
    pair(vertices,graph.points)
    for (const id of vertices) verifyPointRounding(graph.points[id],graph.exponent,point)
    return {reason,vertices,point}
  }
  if (reason==='bulge underflow' || reason==='bulge overflow') {
    if (!valid(edge,graph.edges)) throw new Error('invalid projection witness edge')
    verifyBulgeRange(raw,graph,base,edge,reason)
    return {reason,edge}
  }
  if (reason!=='rounded non-vertex contact') throw new Error('unsupported projection witness')
  pair(edges,graph.edges)
  if (!Array.isArray(atoms) || atoms.length!==2) throw new Error('missing rounded atom')
  for (const i of [0,1]) verifyAtomRounding(raw,graph,base,edges[i],atoms[i])
  const {interior,kind}=classifyContact(atoms[0],atoms[1],point)
  // With all projected endpoints fixed, changing only the arc bulges
  // cannot eliminate a contact on a straight edge with another edge's
  // endpoint, nor a crossing of two lines. False makes no repair claim.
  const fixed=atoms.every((a,i)=>!a[2] || !interior[i])
  return {reason,edges,atoms,point,interior,kind,fixed}
}

export function explainRefusal(raw,graph,network,error) {
  if (!error.witness || error.message==='rounded edge overlap') throw error
  return local(raw,graph,network,{reason:error.message,...error.witness})
}

export function auditRoundingRefusal(raw,graph,{closed=false,degreeMode}={}) {
  const network=checked(raw,graph,closed,degreeMode)
  try {
    roundVerified(raw,graph,network)
  } catch (error) {
    return explainRefusal(raw,graph,network,error)
  }
  throw new Error('projection was certified')
}

export function verifyRoundingRefusal(raw,graph,proof,{closed=false,degreeMode}={}) {
  const actual=local(raw,graph,checked(raw,graph,closed,degreeMode),proof)
  if (!isDeepStrictEqual(actual,proof)) throw new Error('projection witness mismatch')
  return actual
}
