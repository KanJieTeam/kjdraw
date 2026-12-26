import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {suites} from './algebraic-audit-suites.mjs'
import {auditLayout,replayLayout} from './algebraic-audit-layout.mjs'
import {replay} from './algebraic-audit-replay.mjs'
import {auditRounding,auditRoundedEmbedding} from './algebraic-audit-round.mjs'
import {localDomains,blockedPair} from './algebraic-audit-layout-pair.mjs'
import {scaleBound} from './algebraic-audit-layout-grid.mjs'
import {verifyBlockedPair,verifyScaleBound} from './algebraic-audit-layout-pair-proof.mjs'
import {verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'
import {adjacentBulge} from './algebraic-audit-recovery-contact.mjs'

async function record(suite,id) {
  const {raw}=[...suites[suite][0]()].find(r=>r.id===id)
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  return {raw,graph}
}

async function example(suite,id) {
  const {raw,graph}=await record(suite,id)
  const proof=JSON.parse(JSON.stringify(auditLayout(raw,graph)))
  const check=p=>assert.deepEqual(replayLayout(raw,graph,p),p)
  const reject=(edit,reason)=>{
    const copy=structuredClone(proof)
    edit(copy)
    assert.throws(()=>replayLayout(raw,graph,copy),reason)
  }
  check(proof)
  reject(p=>p.result.radius++)
  reject(p=>p.witness.extra=true)
  reject(p=>p.oneStep.base.points[0][0]+=1)
  return {graph,proof,check,reject}
}

test('a wide coordinate exclusion for approved projections still requires the bulge limit',async()=>{
  // These nearest projections already embed. Keep them out of the
  // refusal counts, and test the position bounds independently.
  for (const [suite,id] of [['angles','angle/support/large/left-gap'],
    ['angles','angle/support/large/left-gap/reverse'],['mixtures','combination/72']]) {
    const {raw,graph}=await record(suite,id)
    const {projection,tangents}=auditRounding(raw,graph)
    const {before,after}=tangents.labels
    assert.notDeepEqual(before,after)
    const args=[graph,projection,projection.bulges,before]
    const pair=blockedPair(localDomains(...args))
    assert.ok(verifyBlockedPair(...args,pair))
    const radius=scaleBound(graph,projection,projection.bulges,pair)
    assert.equal(radius,2**40)
    assert.ok(verifyScaleBound(...args,pair,radius))
    if (suite==='mixtures') {
      // Explicit larger bulges solve the constraints with zero
      // coordinate displacement. The obstruction cannot apply here.
      const bulges=[...projection.bulges.slice(0,3),-0.5,-0.75,0.5,0.75]
      const image={points:projection.points,bulges}
      for (const h of pair) {
        const e=h>>1
        assert.throws(()=>adjacentBulge(projection.bulges[e],bulges[e]),/non-adjacent/)
      }
      verifyProjectedLabels(graph,image,before)
      auditRoundedEmbedding(graph,image)
    }
  }
})

test('two semicircles at a subnormal phase gap can retain both tips and their shared tangent',async()=>{
  for (const suffix of ['','/reverse']) {
    const {proof,graph,reject,check}=await example('angles','angle/support/hidden/micro-gap'+suffix)
    const {oneStep,witness,result}=proof
    assert.equal(oneStep.result.tangents,'changed')
    assert.equal(witness.kind,'joined')
    assert.equal(result.status,'alternative')
    assert.equal(result.upper,1)
    const {points,bulges}=witness.candidate
    assert.deepEqual(bulges.map(Math.abs),[1,1])
    const joint=graph.edges[0].to
    assert.equal(joint,graph.edges[1].from)
    // One coordinate is constant, the other has three distinct ranks.
    // Both chords leave the joint on the same side. The semicircles
    // lie in opposite open half-planes away from their tips.
    const axis=points.every(p=>p[0]===points[0][0])?1:0
    assert.ok(points.every(p=>p[1-axis]===points[0][1-axis]))
    const ordered=points.map(p=>p[axis]).sort((a,b)=>a-b)
    assert.equal(new Set(ordered).size,3)
    assert.notEqual(points[joint][axis],ordered[1])
    // The order of the two free tips may be exchanged. The exact
    // displacement bound and all signed tangent labels stay unchanged.
    const alt=structuredClone(proof)
    const p=alt.witness.candidate.points
    const [a,b]=[graph.edges[0].from,graph.edges[1].to]
    const tmp=p[a]
    p[a]=p[b]
    p[b]=tmp
    check(alt)
    reject(p=>p.witness.candidate.points=oneStep.assignment.points,/tangent label mismatch/)
    reject(p=>p.witness.candidate.bulges[0]*=-1,/changed arc sign/)
    reject(p=>p.result.drift.extra.exponent++)
    reject(p=>p.result.topology.vertices++)
  }
})

test('a straight diameter through twelve tips forces six steps in either orientation',async()=>{
  for (const suffix of ['','/reverse']) {
    const {proof,reject}=await example('circles','shells-seam'+suffix)
    const {expanded,witness,result}=proof
    assert.equal(expanded.result.upper,3)
    assert.equal(expanded.result.tangents,'changed')
    assert.equal(witness.kind,'straight')
    assert.equal(result.status,'wider')
    assert.deepEqual([result.radius,result.lower,result.upper],[3,6,6])
    const xs=witness.candidate.points.filter(([x])=>Math.abs(x-99e6)<1)
      .map(([x,y])=>{
        assert.equal(y,99e6)
        return (x-99e6)*2**26
      }).sort((a,b)=>a-b)
    assert.deepEqual(xs,[-6,-5,-4,-3,-2,-1,1,2,3,4,5,6])
    assert.ok(xs.length>2*5+1)
    reject(p=>p.witness.path.reverse(),/straight/)
    reject(p=>p.witness.path.pop(),/optimum/)
    reject(p=>p.witness.path[0]=p.witness.path[1],/straight/)
    reject(p=>p.witness.candidate.points=expanded.candidate.points,/tangent label mismatch/)
    reject(p=>p.expanded.oneStep=p.oneStep,/duplicate/)
    reject(p=>p.result.lower=3)
  }
})

test('a two-axis shell has an orientation obstruction independent of its coordinates',async()=>{
  for (const name of ['shells-cross','shells-copies/reverse']) {
    const {proof,reject}=await example('circles',name)
    const {witness,result}=proof
    assert.equal(witness.kind,'cycle')
    assert.equal(result.coordinates,'unrestricted')
    assert.equal(result.status,'excluded')
    assert.equal(result.tuples,81)
    reject(p=>p.witness.path.pop(),/circuit/)
    reject(p=>p.witness.path[1]^=1,/circuit/)
    reject(p=>p.result.tuples--)
    reject(p=>p.witness.kind='selected')
  }
})

test('grid and local obstructions bind the original endpoints and quantifier',async()=>{
  for (const suffix of ['','/reverse']) {
    const {proof,reject}=await example('angles','angle/support/unit/micro-cross'+suffix)
    assert.equal(proof.witness.kind,'grid')
    assert.ok(proof.result.through>1)
    reject(p=>p.result.through++)
    reject(p=>p.witness.radius=0)
    reject(p=>p.witness.pair[0]=p.witness.pair[1])
    reject(p=>p.oneStep.bulges[0]=0)
  }
  const {proof,reject}=await example('degrees','adjacent/30')
  assert.equal(proof.witness.kind,'pair')
  assert.equal(proof.result.through,2**40)
  // The same local pair can certify only one step if the stronger
  // two-scale argument is omitted.
  reject(p=>p.witness.through=1)
  reject(p=>p.witness.through=p.result.through=2**53)
  reject(p=>p.witness.pair.reverse())
  reject(p=>p.result.coordinates='unrestricted')
  reject(p=>p.result.through=2)
})

test('--layout preserves earlier reports and can replay the annotated degree cases alone',async()=>{
  const names=['degreeCuts','degrees']
  const run=(args,input)=>execFileSync(process.execPath,args,{
    cwd:new URL('.',import.meta.url),input,encoding:'utf8',windowsHide:true,maxBuffer:12*1024*1024,
  })
  const text=run(['algebraic-audit-regression.mjs','--jsonl',...names])
  const lines=text.trimEnd().split(/\r?\n/)
  const previous=await replay(lines,names,{recovery:true})
  const report=JSON.parse(run(['algebraic-audit-replay.mjs',...names,'--layout'],text))
  assert.deepEqual(report,await replay(lines,names,{layout:true}))
  const {layout,...recovery}=report.rounding.recovery
  assert.deepEqual({...report,rounding:{...report.rounding,recovery}},previous)
  assert.equal(layout.missingBasis,0)
  assert.equal(layout.statuses.unresolved,0)
  assert.equal(layout.statuses.excluded,1)
  assert.equal(layout.statuses.preserved,report.rounding.refused-1)
  assert.match(layout.sha256,/^[0-9a-f]{64}$/)
})
