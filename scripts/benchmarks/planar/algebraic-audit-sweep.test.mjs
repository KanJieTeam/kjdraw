import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {computeAlgebraicNetwork,computeAlgebraicNetworkRegion} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditSweep,replaySweep,sweepVerified} from './algebraic-audit-sweep.mjs'
import {roundVerified} from './algebraic-audit-round.mjs'
import {fourCusps} from './algebraic-audit-sweep-proof.mjs'
import {suites} from './algebraic-audit-suites.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'
import {replay} from './algebraic-audit-replay.mjs'

function ring(ends,clockwise=false,radius=3) {
  return ends.slice(1).map((d,i)=>{
    const [a,b]=clockwise?[d,ends[i]]:[ends[i],d]
    return {radius,center:[0,0,0],clockwise,startAngleDegrees:a,endAngleDegrees:b,
      startAngle:a*Math.PI/180,endAngle:b*Math.PI/180}
  })
}

async function example(raw) {
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const proof=JSON.parse(JSON.stringify(auditSweep(raw,graph)))
  const check=p=>assert.deepEqual(replaySweep(raw,graph,p),p)
  const reject=(edit,reason)=>{
    const copy=structuredClone(proof)
    edit(copy)
    assert.throws(()=>replaySweep(raw,graph,copy),reason)
  }
  check(proof)
  reject(p=>p.labels[0]*=-1,/tangent label mismatch/)
  reject(p=>p.base.bulges[p.path[0]>>1]*=-1)
  reject(p=>p.path[0]^=1)
  reject(p=>p.result.size++)
  reject(p=>p.extra=1)
  return {proof,graph,check,reject}
}

const real=({mantissa,exponent})=>Number(mantissa)*2**exponent

test('six degree spans include exact radicals, a moving 69 degree tip and a half circle',async()=>{
  let first
  for (const cw of [false,true]) {
    const raw=ring([0,30,60,69,120,180,360],cw)
    const {proof,graph,reject,check}=await example(raw)
    const ev=auditNetwork(raw,graph)
    const endpoint=d=>ev.angles.find(t=>t.evidence.degrees===d).evidence
    assert.ok(endpoint(30).exact && endpoint(60).exact && !endpoint(69).exact)
    assert.deepEqual(endpoint(69).turn,['23','120'])
    assert.equal(ev.correspondence.vertices.length,1)
    const {path,result,bound}=proof
    assert.equal(path.length,6)
    assert.equal(result.status,'impossible')
    assert.equal(result.hausdorff.possibleSemicircles,1)
    assert.ok(real(bound.lower)>0.004 && real(bound.circular)>0.07)
    assert.ok(real(bound.lower)<real(bound.circular))
    if (first) assert.deepEqual(result,first)
    first=result
    reject(p=>p.path[1]=p.path[0])
    reject(p=>p.path.pop())
    reject(p=>p.bound.chords.fill({mantissa:'7',exponent:0}),/overstated sweep chord/)
    reject(p=>p.bound.lower=p.bound.circular,/line separation/)
    reject(p=>p.bound.circular.exponent+=4,/unproved/)
    reject(p=>p.bound.chords[0].exponent=-1e9)
    reject(p=>p.result.hausdorff.arcs.exponent++)
    reject(p=>p.candidate=p.base)
    // A different starting turn in the opposite orientation is valid
    // when the per-atom chord evidence moves with it.
    const reversed=structuredClone(proof)
    reversed.path=path.toReversed().map(h=>h^1)
    reversed.bound.chords.reverse()
    check(reversed)
    const changed=structuredClone(raw)
    for (const arc of changed) for (const key of ['start','end'])
      if (arc[key+'AngleDegrees']===69) delete arc[key+'AngleDegrees']
    assert.throws(()=>replaySweep(changed,graph,proof),/degree source mismatch/)
  }
})

test('a smooth even ring cannot retain all turns, a line replacement can close it',async()=>{
  const {graph,proof,check,reject}=await example(ring([0,90,180,270,360]))
  // In order on the cycle the replacement is a four-unit-scale
  // triangle of arcs opened along its baseline by a two-unit segment.
  const points=[],bulges=[]
  for (const [i,h] of proof.path.entries()) {
    const edge=graph.edges[h>>1]
    points[h%2?edge.to:edge.from]=[[0,0],[3,4],[-5,4],[-2,0]][i]
    bulges[h>>1]=[0.5,0.75,0.5,0][i]*(h%2?-1:1)
  }
  const image={points,bulges}
  assert.ok(real(proof.bound.lower)>3/8)
  verifyProjectedLabels(graph,image,proof.labels)
  assert.deepEqual(auditRoundedEmbedding(graph,image).topology,auditNetwork(ring([0,90,180,270,360]),graph).topology)
  reject(p=>p.candidate=image)
  const weaker=structuredClone(proof)
  weaker.bound.lower=weaker.result.hausdorff.allowLines={mantissa:'3',exponent:-3}
  check(weaker)
  reject(p=>p.bound.lower={mantissa:'2',exponent:-3},/noncanonical/)
  reject(p=>p.bound.circular={mantissa:'1',exponent:-1},/semicircle/)
  // Restore a nonzero turn to the segment. The new graph still
  // embeds, but cannot have all four original smooth joins.
  const changed={points,bulges:bulges.with(proof.path[3]>>1,Number.MIN_VALUE)}
  auditRoundedEmbedding(graph,changed)
  assert.throws(()=>verifyProjectedLabels(graph,changed,proof.labels),/tangent label mismatch/)
})

test('two halves are legal, three positive arcs can be re-embedded with free vertices',async()=>{
  const two=ring([0,180,360])
  assert.equal(auditSweep(two,await computeAlgebraicNetwork(structuredClone(two))),null)
  for (const cw of [false,true]) {
    const {proof,reject}=await example(ring([0,90,180,360],cw))
    assert.equal(proof.result.status,'constructed')
    assert.deepEqual(proof.candidate.bulges.map(Math.abs).sort(),[0.5,0.5,0.75])
    assert.equal(proof.result.topology.faces,2)
    reject(p=>p.candidate.bulges[0]=0,/direction/)
    reject(p=>p.candidate.points[0][0]+=1)
    reject(p=>p.result.drift.upper.exponent++)
    reject(p=>p.bound={})
  }
})

test('standalone and streaming audits keep an already exact translated triangle',async()=>{
  const x=2**-51
  const raw=[[x-3,0,0.75,x+3,0],[x+3,0,0.5,x,4],[x,4,0.5,x-3,0]]
  const {graph,proof}=await example(raw)
  const network=auditNetwork(raw,graph)
  const nearest=roundVerified(raw,graph,network)
  assert.equal(proof.result.status,'preserved')
  assert.deepEqual(proof.candidate,nearest.projection)
  assert.deepEqual(proof,sweepVerified(raw,graph,network,nearest))
})

test('odd degree-tagged rings admit a new embedding and straight chords remain lines',async()=>{
  for (const cw of [false,true]) {
    for (const ends of [[0,30,60,69,180,360],[0,30,60,69,180,240,300,360],
      [0,30,60,69,90,150,180,240,300,360]]) {
      const {proof}=await example(ring(ends,cw))
      assert.equal(proof.result.status,'constructed')
      assert.equal(proof.result.size,ends.length-1)
      assert.equal(proof.result.topology.faces,2)
    }
  }
  let total=0
  for (const {raw,id} of suites.analytic[0]()) if (id.includes('overlaps/five-seams-')) {
    const {proof,graph,reject}=await example(raw)
    assert.equal(proof.result.status,'constructed')
    assert.equal(proof.result.topology.faces,3)
    const line=graph.edges.findIndex((_,i)=>proof.base.bulges[i]===0)
    assert.equal(proof.candidate.bulges[line],0)
    reject(p=>p.candidate.bulges[line]=Number.MIN_VALUE,/direction or type/)
    total++
  }
  assert.equal(total,9)
})

test('a common pole preserves nesting on both tangent rays',async()=>{
  let total=0
  for (const {raw,id} of suites.analytic[0]()) if (id.includes('tangencies/shared-pole-')) {
    const {proof,graph,reject}=await example(raw)
    assert.equal(proof.result.status,'constructed')
    assert.deepEqual(proof.result.topology,auditNetwork(raw,graph).topology)
    // Swap two equal-shape disks on the same side of the pole.
    // This preserves all signed ray labels but reverses nesting.
    const altered=structuredClone(proof.candidate)
    for (const p of altered.points) if (p[1]===4 || p[1]===8) {
      const k=p[1]===4?2:0.5
      p[0]*=k
      p[1]*=k
    }
    verifyProjectedLabels(graph,altered,proof.labels)
    reject(p=>p.candidate=altered,/invalid left turn|face ownership/)
    total++
  }
  assert.equal(total,9)
})

test('the bounded gap between four tangent disks forces a full clockwise turn',async()=>{
  let total=0
  for (const {raw,id} of suites.analytic[0]()) if (id.startsWith('tangencies/packing-2x2/')) {
    const {graph,proof,reject}=await example(raw)
    assert.deepEqual(proof.result,{status:'impossible',size:4,cusps:4})
    assert.equal(proof.bound,null)
    assert.equal(proof.candidate,null)
    assert.ok(graph.faces.some(f=>f.shell!==null &&
      JSON.stringify(graph.walks[f.shell])===JSON.stringify(proof.path)))
    reject(p=>p.bound={},/four-cusp/)
    reject(p=>p.candidate=p.base,/four-cusp/)
    reject(p=>p.path.reverse().forEach((h,i)=>p.path[i]=h^1))
    reject(p=>delete p.result.cusps,/mismatch/)
    total++
  }
  assert.equal(total,3)
})

test('four clockwise major arcs with cusps can bound the exterior walk',async()=>{
  // Four disks of radius 5 centered at (8,0), (0,-6), (-8,0), (0,6).
  // Their outer arcs turn by -6pi in total. The four cusps add 4pi,
  // giving a clockwise Jordan curve with an exact binary64 realization.
  const corners=[[4,3],[4,-3],[-4,-3],[-4,3]]
  const raw=corners.map((p,i)=>[...p,i%2?-2:-3,...corners[(i+1)%4]])
  const graph=await computeAlgebraicNetwork(raw.map(([x,y,bulge,u,v])=>
    ({start:[x,y,0],bulge,end:[u,v,0]})))
  const network=auditNetwork(raw,graph)
  const {projection,tangents}=roundVerified(raw,graph,network)
  const {before,after}=tangents.labels
  assert.deepEqual(after,before)
  const path=graph.walks[graph.faces[0].holes[0]]
  assert.equal(path.length,4)
  for (const [i,h] of path.entries()) {
    assert.ok((h%2?-1:1)*projection.bulges[h>>1]<-1)
    assert.equal(before[h^1],before[path[(i+1)%4]])
  }
  assert.equal(fourCusps(graph,projection.bulges,before,path),false)
  assert.equal(auditSweep(raw,graph),null)
})

test('seven-arc disks with a rectangle or a tangent disk survive closed-region replay',async()=>{
  let total=0
  for (const {id,request} of suites.regions[0]()) {
    if (!/^(clip|tangent)\/[0-3]\/union$/.test(id)) continue
    const {network:graph}=await computeAlgebraicNetworkRegion(structuredClone(request))
    const raw=request.operands.flatMap(o=>o.curves.map(c=>'center' in c?c:
      [c.start[0],c.start[1],c.bulge,c.end[0],c.end[1]]))
    const proof=JSON.parse(JSON.stringify(auditSweep(raw,graph,{closed:true})))
    assert.equal(proof.result.size,7)
    assert.equal(proof.result.status,'constructed')
    assert.deepEqual(replaySweep(raw,graph,proof,{closed:true}),proof)
    assert.deepEqual(proof.result.topology,auditNetwork(raw,graph,{closed:true}).topology)
    // Only closed mode permits the zero-length straight placeholder.
    if (id.startsWith('clip/')) assert.throws(()=>replaySweep(raw,graph,proof),/zero chord/)
    const bad=structuredClone(proof)
    const shared=graph.points.findIndex((_,v)=>graph.edges.filter(e=>e.from===v || e.to===v).length===4)
    const p=bad.candidate.points[shared]
    p[0]+=1
    assert.throws(()=>replaySweep(raw,graph,bad,{closed:true}),/tangent label|turn|contact/)
    total++
  }
  assert.equal(total,8)
})

test('touching three-arc disks retain sense and nested face ownership',async()=>{
  for (const [suite,id] of [['analytic','tangencies/oblique-0/0'],['analytic','tangencies/oblique-0/1'],
    ['analytic','tangencies/oblique-0/2'],['circles','outer-y-touch'],['circles','inner-y-touch'],
    ['angles','angle/contact/subulp/y/out/0/disk'],['angles','angle/contact/subulp/y/out/0/disk/reverse']]) {
    const {raw}=[...suites[suite][0]()].find(r=>r.id===id)
    const {proof,reject,graph}=await example(raw)
    const {candidate,result}=proof
    assert.equal(result.status,'constructed')
    assert.deepEqual(result.topology,auditNetwork(raw,graph).topology)
    assert.ok(candidate.bulges.every((b,i)=>Math.sign(b)===Math.sign(proof.base.bulges[i])))
    reject(p=>p.candidate.bulges[0]=p.base.bulges[0])
    reject(p=>p.candidate.points[0]=p.candidate.points[1])
    reject(p=>p.result.topology.faces++)
  }
})

test('--sweep uses both nearest outcomes and keeps the original summary intact',async()=>{
  const names=['circles']
  const run=(args,input)=>execFileSync(process.execPath,args,{
    cwd:new URL('.',import.meta.url),input,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,
  })
  const text=run(['algebraic-audit-regression.mjs','--jsonl',...names])
  const lines=text.trimEnd().split(/\r?\n/)
  const previous=await replay(lines,names,{rounding:true})
  const report=JSON.parse(run(['algebraic-audit-replay.mjs',...names,'--sweep'],text))
  assert.deepEqual(report,await replay(lines,names,{sweep:true}))
  const {sweep,...rounding}=report.rounding
  assert.deepEqual({...report,rounding},previous)
  for (const key of ['certified','refused','inconclusive'])
    assert.equal(Object.values(sweep.statuses[key]).reduce((a,b)=>a+b,0),rounding[key])
  assert.ok(sweep.statuses.certified.impossible>0)
  assert.ok(sweep.statuses.refused.impossible>0 && sweep.statuses.refused.constructed>=4)
  assert.ok(sweep.bounds.allowLines>0 && sweep.bounds.arcs>=sweep.bounds.allowLines)
  assert.match(sweep.sha256,/^[0-9a-f]{64}$/)
})
