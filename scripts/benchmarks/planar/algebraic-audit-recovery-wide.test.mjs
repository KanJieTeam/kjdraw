import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {tipsNetworkInput} from './algebraic-tips-network.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {placeChain} from './algebraic-audit-recovery-chain.mjs'
import {auditRadiusRecovery,replayRadiusRecovery} from './algebraic-audit-recovery-wide.mjs'
import {replay} from './algebraic-audit-replay.mjs'

const run=(args,input)=>execFileSync(process.execPath,args,{
  cwd:new URL('.',import.meta.url),encoding:'utf8',windowsHide:true,input,maxBuffer:8*1024*1024,
})
const lines=run(['algebraic-audit-regression.mjs','circles','--jsonl']).trimEnd().split(/\r?\n/)
const rings=id=>lines.map(JSON.parse).find(row=>row.id===id)

function check({raw,graph}) {
  const proof=JSON.parse(JSON.stringify(auditRadiusRecovery(raw,graph)))
  const verify=p=>replayRadiusRecovery(raw,graph,p)
  assert.deepEqual(verify(proof),proof)
  assert.equal(proof.recovery.result.status,'crowded')
  assert.equal(proof.result.status,'certified')
  function reject(edit,reason=/radius recovery evidence mismatch/) {
    const altered=structuredClone(proof)
    edit(altered)
    assert.throws(()=>verify(altered),reason)
  }
  return {proof,verify,reject}
}

test('--radius retains every nearest and one-step outcome and reports separate minima',async()=>{
  const original=await replay(lines,['circles'],{recovery:true})
  const cli=JSON.parse(run(['algebraic-audit-replay.mjs','--radius','circles'],lines.join('\r\n')))
  const {radius,...rounding}=cli.rounding
  assert.deepEqual({...cli,rounding},original)
  assert.equal(rounding.recovery.counts.crowded,8)
  assert.deepEqual(radius.counts,{certified:8,unresolved:0,minimumProved:8})
  assert.deepEqual(radius.minimumSteps,{2:2,3:6})
  assert.deepEqual(radius.tangents,{preserved:2,changed:6})
  assert.match(radius.sha256,/^[0-9a-f]{64}$/)
  for (const row of radius.cases) {
    assert.equal(row.capacity,2)
    assert.equal(row.upper,row.lower)
    assert.equal(row.upper,row.id.split('/')[0]==='shells'?2:3)
    assert.deepEqual(row.topology,rings(row.id).evidence.topology)
  }
})

test('a rotated layout with different evidence is valid, a nesting swap with the same radius is not',()=>{
  const {raw,graph}=rings('shells')
  const {proof,verify,reject}=check({raw,graph})
  const [X,Y]=raw[0].center
  const alternative=structuredClone(proof)
  alternative.recovery.assignment.vertices.reverse()
  alternative.image.points=proof.image.points.map(([x,y])=>[X-(y-Y),Y+(x-X)])
  assert.notDeepEqual(alternative.image,proof.image)
  assert.deepEqual(verify(alternative),alternative)

  // Each circle consists of two semicircles. Exchanging two complete
  // diameters preserves every occupied site and introduces no contacts.
  const tips=source=>{
    const {from,to}=graph.edges.find(e=>e.uses[0].source===source)
    return [from,to]
  }
  const p=alternative.image.points
  for (const i of [0,1]) {
    const a=tips(0)[i],b=tips(5)[i],saved=p[a]
    p[a]=p[b]
    p[b]=saved
  }
  assert.throws(()=>auditRoundedEmbedding(graph,alternative.image),/incorrect face ownership/)
  assert.throws(()=>verify(alternative),/radius recovery evidence mismatch/)
  reject(p=>p.result.upper--)
  reject(p=>p.result.lower++)
  reject(p=>p.result.drift.upper.mantissa='0')
  reject(p=>p.image.points[0]=p.image.points[1],/repeated image/)
  reject(p=>p.image.bulges[0]*=-1,/arc sign or type/)
  reject(p=>p.image.bulges[0]*=2,/non-adjacent bulge/)
  reject(p=>p.recovery.assignment.vertices.length=9,/Hall inequality/)
  reject(p=>p.recovery.base.points[0][0]+=1,/coordinate rounding/)
})

test('radius two has enough sites for six rings but fails the connector conditions',()=>{
  for (const id of ['shells-seam','shells-cross','shells-copies/reverse']) {
    const {proof,reject}=check(rings(id))
    const {capacity,exclusion,lower,upper}=proof.result
    assert.deepEqual([capacity,lower,upper],[2,3,3])
    assert.deepEqual(exclusion.counts,id==='shells-seam'?[300,4880,12028,6428,536,0]:[1,2,0])
    reject(p=>p.result.exclusion.counts.pop())
    reject(p=>{p.result.exclusion=null; p.result.lower=2})
    reject(p=>p.result.tangents='preserved')
  }
})

test('a power-of-two center invalidates the uniform lattice exclusion',async()=>{
  const X=2**29
  const raw=rings('shells-seam').raw.map(r=>Array.isArray(r)?
    [X-1,X,0,X+1,X]:{...r,center:[X,X,0]})
  const graph=await computeAlgebraicNetwork(raw.map(r=>Array.isArray(r)?
    {start:[X-1,X,0],bulge:0,end:[X+1,X,0]}:r))
  const {proof,reject}=check({raw,graph})
  const {lower,upper,exclusion}=proof.result
  assert.equal(exclusion,null)
  assert.ok(lower<upper)
  reject(p=>p.result.lower=upper)
  reject(p=>p.result.exclusion={lower:3,counts:[300,4880,12028,6428,536,0]})
})

test('the pressure chains require seven and thirteen ranks per axis',async()=>{
  for (const [mode,n,r] of [['micro',48,3],['ulp',128,6]]) {
    const raw=tipsNetworkInput(n,{mode,far:true,duplicate:mode==='ulp'})
    const graph=await computeAlgebraicNetwork(raw)
    const {proof}=check({raw,graph})
    assert.equal(proof.image.points.length,n+1)
    assert.equal(new Set(proof.recovery.base.points.map(p=>p.join())).size,1)
    assert.ok((2*r-1)**2<n+1 && n+1<=(2*r+1)**2)
    assert.deepEqual([proof.result.lower,proof.result.upper],[r,r])
    assert.equal(proof.result.tangents,'changed')
    assert.equal(proof.result.topology.components,1)
    assert.equal(proof.result.topology.faces,1)
  }
})

test('three disjoint paths use fifteen distinct sites in one rounding cell',async()=>{
  const raw=tipsNetworkInput(14,{mode:'ulp',far:true,duplicate:true})
    .filter((_,i)=>![4,9].includes(Math.floor(i/2)))
  const graph=await computeAlgebraicNetwork(raw)
  const {proof}=check({raw,graph})
  const {result,image,recovery}=proof
  assert.deepEqual([result.topology.components,result.topology.vertices,result.topology.edges],[3,15,12])
  assert.deepEqual([result.capacity,result.lower,result.upper],[2,2,2])
  // At the power-of-two center each inward step is half an outward
  // step. Count actual sites without using the binary64 rank verifier.
  const X=2**29,values=[X-2**-23,X-2**-24,X,X+2**-23,X+2**-22]
  assert.ok(recovery.base.points.every(([x,y])=>x===X && y===-X))
  assert.ok(image.points.every(([x,y])=>values.includes(x) && values.includes(-y)))
  assert.equal(new Set(image.points.map(p=>p.join())).size,15)
  assert.ok(3*3<15 && 15<=5*5)
})

test('underflowed turns remain mandatory when the vertex radius grows',async()=>{
  const raw=tipsNetworkInput(9,{mode:'micro',far:true})
  const graph=await computeAlgebraicNetwork(raw)
  const {proof,reject}=check({raw,graph})
  const zeros=proof.recovery.base.bulges.flatMap((b,i)=>b?[]:[i])
  assert.equal(zeros.length,2)
  assert.equal(proof.result.changed,2)
  for (const i of zeros) {
    assert.equal(Math.abs(proof.image.bulges[i]),Number.MIN_VALUE)
    reject(p=>p.image.bulges[i]=0,/incorrect underflow/)
    reject(p=>p.image.bulges[i]*=2,/incorrect underflow/)
  }
})

test('unsupported layouts remain unresolved and path packing rejects a hidden cycle',async()=>{
  const raw=rings('shells').raw.slice(0,5)
  const graph=await computeAlgebraicNetwork(raw)
  assert.equal(auditRadiusRecovery(raw,graph),null)
  const edges=[[0,1],[2,3],[3,4],[4,2]].map(([from,to])=>({from,to}))
  assert.equal(placeChain({edges},{points:Array(5).fill([1,1]),bulges:Array(4).fill(0)}),null)
})
