// No SDK, WASM, or frozen verifier required. From this directory:
// node algebraic-audit-regression.mjs --jsonl | node algebraic-audit-replay.mjs
// For a subset, pass the same suite names to each command. The manifest
// checks consistency, not authenticity. Preserve the printed digest
// externally to compare two runs. Never read a filename from a report.
// replay() consumes the writer's compact JSONL encoding, one string per
// line without its LF/CRLF. replayRecord() accepts parsed individual cases.
// Pass --coverage to the reader to count verified events. Counts refer
// to comparisons, so coincident sources can contribute more than once.
// Standalone networks and the networks inside region records are counted
// separately. Region totals appear under coverage.regions.
// --rounding also tests one nearest-even projection of each full network,
// including the entire subdivision for region records. Projection refusals
// are reported separately. No coordinates or bulges are adjusted.
// rounding.tangents covers only certified projections. It counts changes
// in pairwise parallelism and sense, including loss of smoothness within
// a single source. It does not compare absolute directions or curvature.
// rounding.deflection bounds the worst relative angle in radians for
// originally parallel pairs on the same or distinct supports. Multiply
// lo and hi by 2^exponent. A null maximum denotes no nonzero error.
// rounding.lines isolates straight continuations and counts vertices
// forced off the binary64 grid by two incident straight lines. These
// are obstructions to retaining exact straightness with fixed input
// endpoints, even when a bent projection preserves the embedding.
// --repair includes --rounding. On its certified networks, test whether
// changing only sign-preserving binary64 bulges can recover all original
// tangent pairs. The adjacent decision is cross-checked on a discrete
// domain. 'unresolved' rules out immediate neighbors but leaves wider
// changes open. A semicircle gap requires some magnitude > 1+2^-bits.
// The separate embedding check applies to the chosen candidate.
// --recovery includes --rounding and studies only its geometric refusals.
// Every coordinate (even an exact one) and signed arc bulge can move
// one finite binary64 step. Lines stay straight. Angles may change.
// 'crowded' proves there is no injective placement even without edges.
// 'unresolved' is an unsuccessful search, with no impossibility claim.
// fixed reports the separate experiment with no coordinate moves.
// 'impossible' there excludes any change of bulges, 'no adjacent' only
// the one-step domain. Both flags leave the original digests unchanged.
// --radius includes --recovery. Only for a proved one-step Hall
// deficit, allow more finite coordinate steps with the same bulge rules.
// Equal lower and upper bounds certify the minimum in this model.
// recovery.wider checks new placements only on the crowded subset.
// Radii count binary64 steps per coordinate, including across binades.
// The bulge domain is unchanged. 'optimal' counts matching lower and
// upper bounds on this radius for embedding, regardless of tangency.
// recovery.selectedPositionRepair tests original signed tangent relations
// at the chosen certified positions from both searches. As in --repair,
// the bulge neighborhood is relative to this candidate. Even a complete
// obstruction here says nothing about a different vertex placement.
// --layout includes --recovery. At radius one (or the chosen expansion
// radius if crowded), require all signed tangent labels and embedding.
// Cycle obstructions apply even at unrestricted coordinates. Grid and
// pair obstructions cover all positions through the specified radius.
// All retain the one-neighbor bulge rule. 'wider' exhibits a sharp
// larger radius for tangency. 'unresolved' makes no exclusion claim.
// --sweep includes --rounding and separately checks smooth same-turn
// circuits. 'impossible' allows arbitrary coordinates and same-sign
// binary64 bulges. For such a circuit, 'arcs' is a strict lower bound
// if signs may change and 'allowLines' permits straight replacements
// too. The metric is maximum corresponding-atom Hausdorff distance.
// 'none' means no selected path, 'unresolved' leaves feasibility open.
// Neither of these last two statuses is a negative geometric result.
import {createHash} from 'node:crypto'
import {checkManifest} from './algebraic-audit-manifest.mjs'
import {createInterface} from 'node:readline'
import {isDeepStrictEqual} from 'node:util'
import {pathToFileURL} from 'node:url'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifySections} from './algebraic-audit-section-proof.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'
import {verifyRotation} from './algebraic-audit-rotation-proof.mjs'
import {verifyCorrespondence} from './algebraic-audit-correspondence-proof.mjs'
import {projectionStudy} from './algebraic-audit-round-summary.mjs'
import {auditRegion} from './algebraic-audit-region.mjs'
import {checkRegionCase} from './algebraic-audit-region-cases.mjs'
import {verifyRegionSelection} from './algebraic-audit-region-proof.mjs'
import {suites,compareAnalytic} from './algebraic-audit-suites.mjs'
import {checkOrthogonalNetwork} from './orthogonal-network.mjs'

const requireMatch=(ok,why)=>{ if (!ok) throw new Error(why) }

export function replayRecord(record,fixture) {
  return verifyRecord(record,fixture)
}

function verifyRecord(record,fixture,counts) {
  if (record.suite==='regions') {
    const {request,result,evidence}=record
    if (fixture) requireMatch(fixture.id===record.id &&
      JSON.stringify(request)===JSON.stringify(fixture.request),'region fixture mismatch')
    const actual=auditRegion(request,result)
    if (fixture) checkRegionCase(fixture,result,actual)
    requireMatch(isDeepStrictEqual(evidence,JSON.parse(JSON.stringify(actual))),'region evidence mismatch')
    verifyRegionSelection(request,result,evidence)
    if (counts) {
      const regions=counts.regions??={cases:0,faces:0,filled:0,loops:0,boundary:0,joins:0}
      regions.cases++
      regions.faces+=actual.windings.length
      regions.filled+=actual.filledFaces.length
      regions.loops+=result.loops.length
      regions.boundary+=actual.boundary.length
      regions.joins+=actual.joins.length
    }
    return actual
  }
  const {raw,graph,evidence,id,suite}=record
  // JSON canonicalizes the signs of zero in both inputs and results.
  if (fixture) {
    requireMatch(fixture.id===id && JSON.stringify(raw)===JSON.stringify(fixture.raw),
      'fixture mismatch')
    if (fixture.expected) requireMatch(isDeepStrictEqual(fixture.expected,
      [graph.points.length,graph.edges.length,graph.faces.length-1]),'analytic counts')
    if (suite==='grid') checkOrthogonalNetwork(fixture,graph)
  }
  const actual=auditNetwork(raw,graph)
  if (fixture) compareAnalytic(fixture,graph,actual)
  requireMatch(isDeepStrictEqual(evidence,JSON.parse(JSON.stringify(actual))),'evidence mismatch')
  // Equality with the writer alone would reproduce its arithmetic bugs.
  // Check the supplied proof again using different constructions.
  verifyDisks(evidence.angles)
  verifyDisplacement(raw,graph,evidence)
  const order=verifyOrder(raw,graph,evidence)
  const rotation=verifyRotation(raw,graph,evidence)
  verifySections(raw,graph,evidence)
  const correspondence=verifyCorrespondence(raw,graph,evidence)
  if (counts) {
    for (const key of ['routes','steps','mobileVertices','mobileEdges'])
      counts[key]+=correspondence[key]
    counts.vertices+=rotation.vertices
    counts.halfEdges+=rotation.halfEdges
    counts.maxDegree=Math.max(counts.maxDegree,rotation.maxDegree)
    counts.adjacent+=order.adjacent
    counts.againstCuts+=order.againstCuts
    for (const {evidence:tip} of evidence.angles) {
      if (tip.exact) counts.exactTips++
      else counts.proxyTips++
      if (tip.orderDisk) counts.refinedTips++
    }
    for (const line of evidence.sections.witnesses) {
      counts.sections++
      counts.sectionEvents+=line.before.length
    }
  }
  return actual
}

export async function replay(lines,names=Object.keys(suites),
  {coverage=false,rounding=false,repair=false,recovery=false,radius=false,layout=false,sweep=false}={}) {
  requireMatch(names.length>0 && new Set(names).size===names.length,'invalid suite list')
  const stream=lines[Symbol.asyncIterator]?.()??lines[Symbol.iterator]()
  async function next() {
    const {value,done}=await stream.next()
    requireMatch(!done,'truncated report')
    const parsed=JSON.parse(value)
    // JSON.parse keeps only the last occurrence of a duplicate key.
    // Ensure the exact bytes being checked are also the bytes hashed,
    // including nested records, counters and escaped property names.
    requireMatch(JSON.stringify(parsed)===value,'noncanonical JSONL')
    return parsed
  }
  const verified={}
  const study=rounding || repair || recovery || radius || layout || sweep?
    projectionStudy({repair,recovery,radius,layout,sweep}):null
  const counts=coverage && {vertices:0,halfEdges:0,maxDegree:0,adjacent:0,againstCuts:0,
    exactTips:0,proxyTips:0,refinedTips:0,sections:0,sectionEvents:0,
    routes:0,steps:0,mobileVertices:0,mobileEdges:0}
  let total=0
  for (const suite of names) {
    requireMatch(Object.hasOwn(suites,suite),'unknown suite')
    const [cases,count]=suites[suite],digest=createHash('sha256')
    const ids=new Set()
    for (const fixture of cases()) {
      const row=await next()
      requireMatch(row?.suite===suite && !ids.has(row.id),'suite order or duplicate id')
      const payload=suite==='regions'?['request','result']:['raw','graph']
      if (suite!=='regions') requireMatch(Array.isArray(row.raw),'fixture mismatch')
      requireMatch(Object.keys(row).length===5 && ['suite','id',...payload,'evidence']
        .every(field=>Object.hasOwn(row,field)),'invalid report record')
      ids.add(row.id)
      const actual=verifyRecord(row,fixture,counts)
      if (study) study.add(row,suite==='regions'?actual.network:actual)
      digest.update(JSON.stringify(row)+'\n')
    }
    const stats=await next(),sha256=digest.digest('hex')
    requireMatch(ids.size===count && isDeepStrictEqual(stats,
      {suite,checked:count,refused:0,inconclusive:0,failed:0,sha256}),'suite summary mismatch')
    verified[suite]=sha256
    total+=count
  }
  const versionSha256=checkManifest(await next())
  requireMatch((await stream.next()).done,'extra report records')
  return {replayed:total,verified,versionSha256,...(counts?{coverage:counts}:{}),
    ...(study?{rounding:study.summary()}:{})}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const input=createInterface({input:process.stdin,crlfDelay:Infinity})
  try {
    const args=process.argv.slice(2)
    const names=args.filter(a=>!['--coverage','--rounding','--repair','--recovery','--radius','--layout','--sweep'].includes(a))
    const report=await replay(input,names.length?names:undefined,
      {coverage:args.includes('--coverage'),rounding:args.includes('--rounding'),
        repair:args.includes('--repair'),recovery:args.includes('--recovery'),radius:args.includes('--radius'),
        layout:args.includes('--layout'),sweep:args.includes('--sweep')})
    console.log(JSON.stringify(report))
  } finally {
    input.close()
  }
}
