// Offline study on all certified exact networks, including those that
// fail nearest rounding. Vertices are free and each arc may take any
// finite nonzero same-sign binary64 bulge. The graph, signed tangent
// classes and embedding must be retained. When this is impossible on
// an even smooth ring, also give error floors for relaxed models.
import {isDeepStrictEqual as same} from 'node:util'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {ensure} from './algebraic-audit-geometry.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'
import {verifyCorrespondence} from './algebraic-audit-correspondence-proof.mjs'
import {originalLabels,projectedLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyOriginalLabels,verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'
import {baseline,saturate} from './algebraic-audit-recovery.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {failure} from './algebraic-audit-recovery-search.mjs'
import {sweepPaths,trianglePairs,triangleFan} from './algebraic-audit-sweep-paths.mjs'
import {triangleImage} from './algebraic-audit-sweep-triangle.mjs'
import {polygonImage,polygonAttachments} from './algebraic-audit-sweep-polygon.mjs'
import {selectForest,selectRing} from './algebraic-audit-sweep-select.mjs'
import {sweepBound} from './algebraic-audit-sweep-bound.mjs'
import {checkSweepPath,verifySweepBound,fourCusps} from './algebraic-audit-sweep-proof.mjs'

function checkInput(raw,graph,options) {
  const network=auditNetwork(raw,graph,options)
  verifyDisks(network.angles)
  verifyDisplacement(raw,graph,network,options)
  verifyOrder(raw,graph,network)
  verifyCorrespondence(raw,graph,network)
  return network
}

function compatible(graph,image,labels) {
  if (!same(projectedLabels(graph,image),labels)) return false
  try {
    auditRoundedEmbedding(graph,image)
    return true
  } catch (error) {
    failure(error)
    return false
  }
}

// Remove only straight chords between ring vertices while constructing
// the circle. Check all chords, faces and outgoing rays on restoration.
function chordedRing(graph,base,turns,path) {
  if (path.length!==graph.points.length || turns.filter(Boolean).length!==path.length) return null
  const ids=path.map(h=>h>>1)
  const ring={points:graph.points,edges:ids.map(i=>graph.edges[i]),sources:graph.sources}
  const source={points:base.points,bulges:ids.map(i=>base.bulges[i])}
  const walk=path.map((h,i)=>2*i+(h%2))
  const image=triangleImage(ring,source,walk)??polygonImage(ring,source,walk)
  if (!image) return null
  const bulges=turns.map(()=>0)
  for (const [j,i] of ids.entries()) bulges[i]=image.bulges[j]
  return {points:image.points,bulges}
}

function tryImages(graph,base,turns,labels,paths) {
  // The standalone API may have no cached nearest proof. Preserve a
  // valid baseline before snapping a triangle to the construction grid.
  if (base.bulges.every((b,i)=>Math.sign(b)===Math.sign(turns[i])) &&
    new Set(base.points.map(p=>p.join())).size===base.points.length &&
    compatible(graph,base,labels)) return base
  const single=selectRing(graph,base,turns,labels,paths[0],chordedRing,compatible)
  if (single) return single
  const fan=triangleFan(graph,turns,labels,paths)
  if (fan && compatible(graph,fan,labels)) return fan
  for (const image of trianglePairs(graph,base,turns,labels)) {
    if (compatible(graph,image,labels)) return image
  }
  for (const image of polygonAttachments(graph,base,turns,paths)) {
    if (compatible(graph,image,labels)) return image
  }
  return selectForest(graph,base,turns,labels,paths,compatible)
}

function inspect(raw,graph,network,{base,labels,path,bound,candidate}) {
  const {points,bulges}=base
  ensure(same(base,{points,bulges}),'unexpected sweep baseline field')
  const prior=verifyRecoveryBase(raw,graph,network,base)
  const initial=saturate(raw,graph,base)
  verifyOriginalLabels(raw,graph,network,labels)
  if (fourCusps(graph,initial,labels,path)) {
    ensure(candidate===null && bound===null,'inconsistent four-cusp evidence')
    return {status:'impossible',size:4,cusps:4}
  }
  checkSweepPath(graph,initial,labels,path)
  const size=path.length
  if (size%2===0) {
    ensure(candidate===null,'inconsistent even sweep candidate')
    const result={status:'impossible',size}
    if (bound!==null) {
      const {halves}=verifySweepBound(raw,graph,network,base,initial,labels,path,bound)
      result.hausdorff={arcs:bound.circular,allowLines:bound.lower,possibleSemicircles:halves}
    }
    return result
  }
  ensure(bound===null,'unexpected odd sweep bound')
  // An odd cycle is not by itself a proof that a smooth image exists.
  if (candidate===null) return {status:'unresolved',size}
  ensure(same(candidate,{points:candidate.points,bulges:candidate.bulges}) &&
    Array.isArray(candidate.bulges) && candidate.bulges.length===bulges.length,
    'invalid sweep candidate')
  for (const [i,b] of initial.entries()) {
    const k=candidate.bulges[i]
    ensure(Number.isFinite(k) && Math.sign(k)===Math.sign(b),'changed sweep direction or type')
  }
  verifyProjectedLabels(graph,candidate,labels)
  const {topology}=auditRoundedEmbedding(graph,candidate)
  const drift=recoveryDrift(graph,base,candidate,prior.upper)
  return {status:same(candidate,base)?'preserved':'constructed',size,topology,drift}
}

// The nearest proof is optional. It can be reused only after the
// caller has checked the same exact network and its rounded embedding.
// Return null when the bounded search selects no eligible circuit.
export function sweepVerified(raw,graph,network,nearest) {
  const turns=saturate(raw,graph,{bulges:graph.edges.map(()=>0)})
  if (!turns.some(Boolean)) return null
  const labels=nearest?.tangents.labels.before??originalLabels(raw,graph,network)
  const paths=sweepPaths(graph,turns,labels)
  const cusp=paths.some(p=>!(p.length%2))?null:graph.walks.find(p=>fourCusps(graph,turns,labels,p))
  if (!paths.length && !cusp) return null
  const base=nearest?.projection??baseline(raw,graph,network)
  let path=cusp??paths[0],bound=null,candidate=null
  const preserved=nearest && same(labels,nearest.tangents.labels.after)
  ensure(!cusp || !preserved,'four cusps contradict nearest tangent evidence')
  for (const walk of paths) if (!(walk.length%2)) {
    ensure(!preserved,'even circuit contradicts nearest tangent evidence')
    path=walk
    bound=sweepBound(raw,graph,network,base,path)
    if (bound?.lower) break
  }
  if (path.length%2) candidate=preserved?base:tryImages(graph,base,turns,labels,paths)
  const evidence={base,labels,path,bound,candidate}
  return {...evidence,result:inspect(raw,graph,network,evidence)}
}

export function auditSweep(raw,graph,options) {
  return sweepVerified(raw,graph,checkInput(raw,graph,options))
}

// A different simple ring, valid weaker bound or different candidate
// can be replayed. No path search or construction function is called.
export function replaySweep(raw,graph,proof,options) {
  const network=checkInput(raw,graph,options)
  const {base,labels,path,bound,candidate}=proof
  const evidence={base,labels,path,bound,candidate}
  const result=inspect(raw,graph,network,evidence)
  ensure(same({...evidence,result},proof),'sweep evidence mismatch')
  return {...evidence,result}
}
