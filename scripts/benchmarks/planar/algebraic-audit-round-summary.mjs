// Optional projection study over the same already verified JSON records.
// A geometric refusal never removes a record from the exact audit.
// Any unexpected arithmetic error aborts instead of inflating refusals.
import {createHash} from 'node:crypto'
import {roundVerified,explainRefusal} from './algebraic-audit-round.mjs'
import {tangentTotals} from './algebraic-audit-tangent.mjs'
import {tangentLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyTangentLabels} from './algebraic-audit-tangent-proof.mjs'
import {greaterDeflection} from './algebraic-audit-deflection.mjs'
import {repairVerified} from './algebraic-audit-repair.mjs'
import {recoverVerified,supportsRecovery} from './algebraic-audit-recovery.mjs'
import {radiusVerified} from './algebraic-audit-recovery-wide.mjs'
import {expandVerified} from './algebraic-audit-recovery-expand.mjs'
import {layoutVerified} from './algebraic-audit-layout.mjs'
import {sweepVerified} from './algebraic-audit-sweep.mjs'

const reasons=new Set([
  'rounded vertex collision','rounded edge overlap','rounded non-vertex contact',
  'bulge underflow','bulge overflow','invalid left turn','indistinguishable rays',
  'incorrect face ownership','exterior inconsistency','exterior walk misclassified',
])

function repairStudy() {
  const digest=createHash('sha256')
  const components={impossible:0,unresolved:0,wider:0,adjacent:0}
  const networks={...components,unchanged:0},reasons={},examples={}
  const embedding={certified:0,refused:0,inconclusive:0,reasons:{}}
  const semicircleGaps={components:0,strongest:null}
  function add(suite,id,graph,projection) {
    const report=repairVerified(graph,projection)
    const {result,embedding:check}=report
    networks[result.status]++
    for (const [key,count] of Object.entries(result.counts)) components[key]+=count
    for (const [key,count] of Object.entries(result.reasons)) reasons[key]=(reasons[key]??0)+count
    for (const {seed,gap} of report.records) if (gap) {
      semicircleGaps.components++
      if (!semicircleGaps.strongest || gap.bits<semicircleGaps.strongest.bits)
        semicircleGaps.strongest={suite,id,seed,...gap}
    }
    examples[result.status]??={suite,id}
    if (check) {
      embedding[check.status]++
      if (check.reason) embedding.reasons[check.reason]=(embedding.reasons[check.reason]??0)+1
    }
    digest.update(JSON.stringify({suite,id,report})+'\n')
  }
  return {add,summary:()=>({networks,components,reasons,examples,embedding,semicircleGaps,
    sha256:digest.digest('hex')})}
}

function radiusStudy() {
  const digest=createHash('sha256')
  const counts={certified:0,unresolved:0,minimumProved:0}
  const minimumSteps={},tangents={preserved:0,changed:0},cases=[]
  function add(suite,id,raw,graph,network,recovery) {
    const proof=radiusVerified(raw,graph,network,recovery)
    const result=proof?.result??{status:'unresolved'}
    counts[result.status]++
    if (proof) {
      const {lower,upper}=result
      if (lower===upper) {
        counts.minimumProved++
        minimumSteps[upper]=(minimumSteps[upper]??0)+1
      }
      tangents[result.tangents]++
    }
    cases.push({suite,id,...result})
    digest.update(JSON.stringify({suite,id,proof})+'\n')
  }
  return {add,summary:()=>({counts,minimumSteps,tangents,cases,sha256:digest.digest('hex')})}
}

function layoutStudy() {
  const digest=createHash('sha256')
  const statuses={preserved:0,alternative:0,wider:0,excluded:0,unresolved:0}
  const kinds={},examples={}
  let tuples=0,minimumGridRadius=null,minimumPairRadius=null,missingBasis=0
  function add(suite,id,raw,graph,network,oneStep,expanded) {
    if (!expanded && oneStep?.result.status!=='certified') {
      missingBasis++
      return
    }
    const report=layoutVerified(raw,graph,network,oneStep,expanded)
    const {witness:{kind},result}=report
    statuses[result.status]++
    kinds[kind]=(kinds[kind]??0)+1
    if (kind==='cycle') tuples+=result.tuples
    if (kind==='grid') minimumGridRadius=Math.min(minimumGridRadius??Infinity,result.through)
    if (kind==='pair') minimumPairRadius=Math.min(minimumPairRadius??Infinity,result.through)
    examples[kind]??={suite,id,...result}
    digest.update(JSON.stringify({suite,id,report})+'\n')
  }
  return {add,summary:()=>({statuses,kinds,tuples,minimumGridRadius,minimumPairRadius,missingBasis,examples,
    sha256:digest.digest('hex')})}
}

function recoveryStudy(layout,radii) {
  const layouts=layout?layoutStudy():null
  const digest=createHash('sha256'),wideDigest=createHash('sha256')
  const selected=repairStudy()
  const wider={certified:0,unresolved:0,optimal:0,radii:{},tangents:{preserved:0,changed:0}}
  const byRefusal={},examples={},fixed={certified:0,impossible:0,'no adjacent':0,unknown:0}
  const counts={certified:0,crowded:0,unresolved:0,unsupported:0}
  const accepted={moved:0,changedBulges:0,tangents:{preserved:0,changed:0}}
  function add(suite,id,raw,graph,network,reason,witness) {
    // This second feasibility study fixes the recovered coordinates.
    // Never generalize an obstruction to other placements in the box.
    function studyTangents(projection,distance) {
      const labels=tangentLabels(raw,graph,network,projection)
      verifyTangentLabels(raw,graph,network,projection,labels)
      selected.add(suite,id,graph,{projection,distance,tangents:{labels}})
    }
    const proof=supportsRecovery(witness)?recoverVerified(raw,graph,network,witness):null
    const result=proof?.result,status=result?.status??'unsupported'
    const group=byRefusal[reason]??={}
    group[status]=(group[status]??0)+1
    counts[status]++
    if (result) fixed[result.fixed]++
    if (status==='certified') {
      if (result.moved) accepted.moved++
      if (result.changed) accepted.changedBulges++
      accepted.tangents[result.tangents]++
      studyTangents({points:proof.assignment.points,bulges:proof.bulges},result.drift)
    }
    let expanded=null
    if (status==='crowded') {
      radii?.add(suite,id,raw,graph,network,proof)
      expanded=expandVerified(raw,graph,network,proof)
      wideDigest.update(JSON.stringify({suite,id,expanded})+'\n')
      if (!expanded) wider.unresolved++
      else {
        const {lower,upper,tangents}=expanded.result
        wider.certified++
        if (lower===upper) wider.optimal++
        wider.radii[upper]=(wider.radii[upper]??0)+1
        wider.tangents[tangents]++
        studyTangents(expanded.candidate,expanded.result.drift)
      }
    }
    layouts?.add(suite,id,raw,graph,network,proof,expanded)
    examples[status]??={suite,id,reason,...result}
    digest.update(JSON.stringify({suite,id,reason,proof})+'\n')
  }
  return {add,summary:()=>({counts,byRefusal,fixed,accepted,examples,sha256:digest.digest('hex'),
    wider:{...wider,sha256:wideDigest.digest('hex')},selectedPositionRepair:selected.summary(),
    ...(layouts?{layout:layouts.summary()}:{})})}
}

function sweepStudy() {
  const digest=createHash('sha256')
  const bucket=()=>({none:0,impossible:0,constructed:0,preserved:0,unresolved:0})
  const statuses={certified:bucket(),refused:bucket(),inconclusive:bucket()}
  const bounds={arcs:0,allowLines:0},sizes={},examples={}
  function add(suite,id,raw,graph,network,outcome) {
    const phase=outcome.proof?'certified':reasons.has(outcome.reason)?'refused':'inconclusive'
    const report=sweepVerified(raw,graph,network,outcome.proof)
    const status=report?.result.status??'none'
    statuses[phase][status]++
    if (report) {
      const {size,hausdorff}=report.result
      sizes[size]=(sizes[size]??0)+1
      for (const key of Object.keys(bounds)) if (hausdorff?.[key]) bounds[key]++
      examples[status]??={suite,id,...report.result}
    }
    digest.update(JSON.stringify({suite,id,phase,report})+'\n')
  }
  return {add,summary:()=>({statuses,bounds,sizes,examples,sha256:digest.digest('hex')})}
}

export function projectionStudy({repair=false,recovery=false,radius=false,layout=false,sweep=false}={}) {
  const digest=createHash('sha256')
  const repairs=repair?repairStudy():null
  const radii=radius?radiusStudy():null
  const recoveries=recovery || radius || layout?recoveryStudy(layout,radii):null
  const sweeps=sweep?sweepStudy():null
  const totals={certified:0,refused:0,inconclusive:0,reasons:{},examples:{},
    localProofs:0,contacts:{tangent:0,crossing:0,fixed:0},
    tangents:{preserved:0,changed:0,...tangentTotals()},
    deflection:{same:{networks:0,maximum:null},external:{networks:0,maximum:null}},
    lines:{pairs:0,changed:0,rightAngles:0,maximum:null,cuts:0,unrepresentable:0,
      affectedNetworks:0,reasons:{},examples:{}}}
  function add(row,network) {
    const {suite,id}=row
    const region=suite==='regions'
    const graph=region?row.result.network:row.graph
    const raw=region?row.request.operands.flatMap(o=>o.curves.map(c=>'center' in c?c:
      [c.start[0],c.start[1],c.bulge,c.end[0],c.end[1]])):row.raw
    let outcome
    try {
      const proof=roundVerified(raw,graph,network)
      outcome={suite,id,proof}
      totals.certified++
      const {counts}=proof.tangents
      for (const field of Object.keys(counts)) totals.tangents[field]+=counts[field]
      totals.tangents[counts.changedVertices?'changed':'preserved']++
      for (const [kind,witness] of Object.entries(proof.tangents.deflection)) {
        if (!witness) continue
        const group=totals.deflection[kind]
        group.networks++
        if (greaterDeflection(witness,group.maximum)) group.maximum={suite,id,...witness}
      }
      const {lines}=proof.tangents
      for (const key of ['pairs','changed','rightAngles','cuts','unrepresentable'])
        totals.lines[key]+=lines[key]
      if (lines.unrepresentable) totals.lines.affectedNetworks++
      for (const [key,n] of Object.entries(lines.reasons)) {
        totals.lines.reasons[key]=(totals.lines.reasons[key]??0)+n
        totals.lines.examples[key]??={suite,id,...lines.examples[key]}
      }
      if (greaterDeflection(lines.maximum,totals.lines.maximum))
        totals.lines.maximum={suite,id,...lines.maximum}
    } catch (error) {
      const reason=error.message
      if (reasons.has(reason)) totals.refused++
      else if (reason.startsWith('inconclusive:')) totals.inconclusive++
      else throw error
      let witness=error.witness??{}
      if (['rounded non-vertex contact','rounded vertex collision','bulge underflow',
        'bulge overflow'].includes(reason)) {
        witness=explainRefusal(raw,graph,network,error)
        totals.localProofs++
        if (witness.kind) {
          totals.contacts[witness.kind]++
          if (witness.fixed) totals.contacts.fixed++
        }
      }
      totals.reasons[reason]=(totals.reasons[reason]??0)+1
      const {point,atoms,reason:label,...indices}=witness
      totals.examples[reason]??={suite,id,...indices}
      outcome={suite,id,reason,witness}
    }
    // A failed repair calculation must never alter the classification
    // of the baseline projection, even if both use the same error text.
    if (repairs && outcome.proof) repairs.add(suite,id,graph,outcome.proof)
    if (recoveries && !outcome.proof && reasons.has(outcome.reason))
      recoveries.add(suite,id,raw,graph,network,outcome.reason,outcome.witness)
    sweeps?.add(suite,id,raw,graph,network,outcome)
    digest.update(JSON.stringify(outcome)+'\n')
  }
  return {add,summary:()=>({...totals,sha256:digest.digest('hex'),
    ...(repairs?{repair:repairs.summary()}:{}),
    ...(radii?{radius:radii.summary()}:{}),
    ...(sweeps?{sweep:sweeps.summary()}:{}),
    ...(recoveries?{recovery:recoveries.summary()}:{})})}
}
