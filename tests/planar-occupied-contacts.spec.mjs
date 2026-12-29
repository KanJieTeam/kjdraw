import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork as ordinary,computeAuditedAlgebraicNetwork as audited} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const t=2**-116
const arc=(y,startAngle,endAngle)=>({center:[0,y,0],radius:1,startAngle,endAngle,clockwise:false})
const target=arc(0,t,1)
const remote=arc(4*t,-1,-0.5)
const present=arc(4*t,-Math.PI,0)
const budget={angularWitness:'compact',maxAngularBits:96}
const occupied={...budget,angularContacts:'occupied'}
const fine={...occupied,maxAngularBits:192}
const precision=e=>e.details?.code==='precision_exhausted'
const clone=g=>JSON.parse(JSON.stringify(g))
const raw=rows=>rows.map(r=>r.center?r:[r.start[0],r.start[1],r.bulge,r.end[0],r.end[1]])

async function verify(input,o){
  const g=await ordinary(input,o)
  assert.deepEqual((await audited(input,o)).network,g)
  assert.equal(g.angularContacts,input.some(r=>'startAngle' in r)&&o.angularContacts==='occupied'?'occupied':undefined)
  for(const f of [checkNetwork,auditNetwork])f(raw(input),clone(g),o)
  return g
}
async function refuse(input,o){
  for(const f of [ordinary,audited])await assert.rejects(f(input,o),precision)
}

test('full support order remains the default and occupied order requires explicit replay',async()=>{
  const rows=[target,remote]
  await refuse(rows,budget)
  await refuse(rows,{...budget,angularContacts:'support'})
  const result=await verify(rows,occupied)
  assert.deepEqual([result.points.length,result.edges.length],[4,2])
  for(const f of [checkNetwork,auditNetwork]){
    assert.throws(()=>f(rows,clone(result)),/policy mismatch/)
    const unmarked=clone(result)
    delete unmarked.angularContacts
    assert.throws(()=>f(rows,unmarked),/crossed/)
    assert.throws(()=>f(rows,unmarked,occupied),/policy mismatch/)
  }
  for(const f of [ordinary,audited])await assert.rejects(f(rows,{angularContacts:'ignore'}),
    e=>e.details?.code==='invalid_input')
  await verify([{start:[1,0,0],end:[2,0,0],bulge:0}],occupied)
})

test('a later covering copy or a simultaneous crossing cannot hide behind the first trim',async()=>{
  for(const cover of [present,arc(4*t,-4*t,-t),arc(4*t,-t,0)]){
    for(const rows of [[target,remote,cover],[cover,remote,target],[target,cover,remote]]){
      await refuse(rows,occupied)
      await verify(rows,fine)
    }
  }
})

test('coincident and ordinary spans use the same index grid before the very first search',async()=>{
  const h=2**-96,A=arc(0,h/8,Math.PI/2),B=arc(2*h,0,Math.PI)
  for(const wall of [
    {start:[-1,2*h,0],end:[1,2*h,0],bulge:1},
    {start:[0.5,h,0],end:[1.5,h,0],bulge:0},
    {center:[0,2*h,0],radius:1,clockwise:false}
  ])for(const input of [[A,wall],[A,B,wall],[wall,A,B]]){
    await refuse(input,occupied)
    const g=await verify(input,fine)
    const ids=input.map(()=>new Set())
    for(const e of g.edges)for(const u of e.uses)ids[u.source].add(e.from).add(e.to)
    assert.equal([...ids[input.indexOf(A)]].filter(i=>ids[input.indexOf(wall)].has(i)).length,1)
  }
})

test('a forged endpoint across a real root fails both occupied replay methods',async()=>{
  const rows=[target,present]
  // Start from a disjoint graph so no leftover contact vertex can
  // reveal the forgery before the actual angle comparison.
  const fineGraph=clone(await verify([arc(0,0.25,1),present],fine))
  fineGraph.sources[0]=target
  const coarse=await verify([target,remote],occupied)
  assert.equal(coarse.exponent,fineGraph.exponent)
  const a=fineGraph.angleBounds[0],b=coarse.angleBounds[0]
  fineGraph.points[a.start]=coarse.points[b.start]
  fineGraph.angleBounds[0]={...b,start:a.start,end:a.end}
  assert.throws(()=>checkNetwork(rows,fineGraph,occupied),/occupied angular cut crossed/)
  assert.throws(()=>auditNetwork(rows,fineGraph,occupied),/occupied cut changed sides/)
})
