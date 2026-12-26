import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline,saturate} from './algebraic-audit-recovery.mjs'
import {originalLabels} from './algebraic-audit-tangent-labels.mjs'
import {sweepPaths} from './algebraic-audit-sweep-paths.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {collectSupplements,replaySupplement,replaySupplements} from './algebraic-audit-sweep-supplement.mjs'

const json=x=>JSON.parse(JSON.stringify(x))
const ids=[108,122,139,169,198,237,479]
const cases=Array.from(mixedAngleCases(480)).filter(c=>ids.includes(Number(c.id.split('/').at(-1))))

function move(c,i) {
  if (Array.isArray(c)) {
    const [a,b,k,d,e]=c
    return i%2?[a+16,b-32,k,d+16,e-32]:[d+16,e-32,-k||0,a+16,b-32]
  }
  const [x,y,z]=c.center,row={...c,center:[x+16,y-32,z]}
  if (i%2) return row
  row.clockwise=!c.clockwise
  if ('startAngle' in c) {
    row.startAngle=c.endAngle
    row.endAngle=c.startAngle
  }
  return row
}

// Request an example for a checked odd circuit without doing any
// geometric search. A null candidate states no claim of impossibility.
async function request(raw,id) {
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
  const labels=originalLabels(raw,graph,network)
  const [path]=sweepPaths(graph,saturate(raw,graph,base),labels)
  const initial={base,labels,path,bound:null,candidate:null,
    result:{status:'unresolved',size:path.length}}
  assert.deepEqual(replaySweep(raw,graph,json(initial)),initial)
  return {suite:'anonymous',id,raw,graph,initial}
}

test('rank-based transfer survives translation, reordering, changed ids and reversed sources',async()=>{
  const requests=[]
  for (const [i,c] of cases.entries()) {
    const rows=[...c.raw.slice(3),...c.raw.slice(0,3)]
    requests.push(await request(rows.map(move),'example-'+i))
  }
  assert.equal(requests.length,7)
  const bundle=collectSupplements(requests)
  assert.equal(bundle.constructed,7)
  assert.equal(bundle.edges,332)
  assert.equal(bundle.unresolved,0)
  const records=bundle.records.map(row=>row.record)
  assert.equal(new Set(records.map(r=>r.name)).size,7)
  // Independent replay needs no initial search state.
  const inputs=requests.map(({suite,id,raw,graph})=>({suite,id,raw,graph}))
  assert.deepEqual(replaySupplements(inputs,json(bundle)),bundle)
  const changed=fn=>{
    const b=json(bundle)
    fn(b)
    return ()=>replaySupplements(inputs,b)
  }
  assert.throws(changed(b=>b.records.pop()),/incomplete supplement list/)
  assert.throws(changed(b=>b.records.reverse()),/supplement id mismatch/)
  assert.throws(changed(b=>b.records[0].suite='mixedAngles'),/supplement suite mismatch/)
  assert.throws(changed(b=>b.records[0].record=null),/supplement summary mismatch/)
  assert.throws(changed(b=>b.sha256='0'.repeat(64)),/supplement summary mismatch/)
  assert.throws(()=>replaySupplements([...inputs,inputs[0]],bundle),/duplicate supplement key/)

  const j=records.findIndex(r=>r.name==='lens')
  const {raw,graph}=inputs[j],record=records[j]
  const corrupt=fn=>{
    const r=json(record)
    fn(r)
    return ()=>replaySupplement(raw,graph,r)
  }
  assert.throws(corrupt(r=>r.name='unknown'),/unknown specimen/)
  assert.throws(corrupt(r=>r.map[1]=r.map[0]),/reused specimen edge/)
  assert.throws(corrupt(r=>r.map[0]^=1),/wrong specimen incidence/)
  assert.throws(corrupt(r=>r.map[0]=-1),/invalid half-edge/)
  assert.throws(corrupt(r=>r.proof.candidate.points[0][0]++),/specimen image mismatch/)
  assert.throws(corrupt(r=>r.interval.upper=r.interval.lower),{code:'ERR_ASSERTION'})
  // Switch two same-direction arcs and also forge the corresponding
  // bulges so decoding the map still gives the claimed candidate.
  const slots=record.map.flatMap((h,i)=>{
    const {from,to}=graph.edges[h>>1]
    return Math.min(from,to)===20 && Math.max(from,to)===26?[i]:[]
  })
  assert.equal(slots.length,2)
  assert.throws(corrupt(r=>{
    const [i,k]=slots
    const a=r.map[i],b=r.map[k],bs=r.proof.candidate.bulges
    const s=a%2===b%2?1:-1
    r.map[i]=b
    r.map[k]=a
    const x=bs[a>>1]
    bs[a>>1]=s*bs[b>>1]
    bs[b>>1]=s*x
  }),/tangent label mismatch after|invalid left turn/)
})

test('a familiar id never substitutes for an applicable specimen',async()=>{
  const input=await request([[0,-25,0.5,24,7],[24,7,0.75,-24,7],[-24,7,0.5,0,-25]],'angle/random/139')
  input.suite='mixedAngles'
  const batch=collectSupplements([input])
  assert.equal(batch.constructed,0)
  assert.equal(batch.unresolved,1)
  assert.equal(batch.records[0].record,null)
  assert.deepEqual(replaySupplements([input],json(batch)),batch)
  const damaged=json(input)
  damaged.initial.labels[0]++
  assert.throws(()=>collectSupplements([damaged]),/tangent label mismatch before/)
})
