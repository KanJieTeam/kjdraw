import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicRegion,computeAlgebraicSequence} from '../packages/kjdraw-sdk/src/index.js'
import {checkRegionCells,checkSequenceCells} from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'
import {algebraicRegionCases} from '../scripts/benchmarks/planar/algebraic-region-cases.mjs'
import {algebraicSequenceCases} from '../scripts/benchmarks/planar/algebraic-sequence-cases.mjs'

const ring=points=>({closed:true,vertices:points.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const api=q=>({...q,operands:q.operands.map(o=>({...o,contours:o.contours.map(ring)}))})
const disk=[[-2,0,1],[2,0,1]]
const empty={fillRule:'evenodd',contours:[]}
const request=(fillRule,contours)=>({operation:'union',operands:[{fillRule,contours},empty]})

test('winding across rings retains multiplicity and cancels retraced arcs',async()=>{
  for(const [fillRule,paths,count] of [
    ['evenodd',[disk,disk],0], ['nonzero',[disk,disk],1],
    ['nonzero',[disk,disk.map(([x,y,k])=>[x,y,-k])],0],
    ['evenodd',[[...disk,...disk]],0], ['nonzero',[[...disk,...disk]],1],
    ['nonzero',[[[-2,0,1],[2,0,-1]]],0],
    ['evenodd',[],0],
  ]) {
    const q=request(fillRule,paths)
    const g=await computeAlgebraicRegion(api(q))
    assert.equal(g.loops.length,count)
    assert.equal(g.edges.length,2*count)
    checkRegionCells(q,JSON.parse(JSON.stringify(g)))
  }
})

test('mixed multi-way contacts close simple oriented faces in either filling convention',async()=>{
  let tested=0
  for(const [i,{request:q,expected}] of [...algebraicRegionCases()].entries()) {
    if(i%11)continue
    const input=api(q), before=structuredClone(input)
    const graph=await computeAlgebraicRegion(input)
    assert.deepEqual(input,before)
    assert(!Object.isFrozen(input.operands[0]))
    assert(Object.isFrozen(graph.operands[0]))
    const n=graph.holes.filter(Boolean).length
    assert.deepEqual([graph.loops.length-n,n],expected)
    checkRegionCells(q,JSON.parse(JSON.stringify(graph)))
    tested++
  }
  assert.equal(tested,79)
})

test('many coincident copies of a transverse pair share one cut per source',async()=>{
  const a=[[-3,-1,0],[3,-1,0],[3,1,0],[-3,1,0]]
  const b=a.map(([x,y])=>[y,x,0])
  const q={operation:'intersection',operands:[a,b].map(rect=>({
    fillRule:'nonzero',contours:Array(64).fill(rect),
  }))}
  const g=await computeAlgebraicRegion(api(q))
  assert.deepEqual(g.holes,[false])
  assert.equal(g.edges.length,4)
  assert.equal(g.points.length,4)
  for(const {x,y,w,u,v} of g.points) {
    assert.equal(BigInt(x)**2n,BigInt(w)**2n<<BigInt(-2*g.exponent))
    assert.equal(BigInt(y)**2n,BigInt(w)**2n<<BigInt(-2*g.exponent))
    assert.equal(u,'0')
    assert.equal(v,'0')
  }
})

test('sub-ulp curves survive exact repeated Boolean steps and JSON recovery',async()=>{
  const q=[...algebraicSequenceCases()].find(c=>c.id==='oblique/0/whole').request
  const input=structuredClone(api(q))
  const result=computeAlgebraicSequence(input)
  input.steps[0].operation='difference'
  const g=await result
  assert(Object.isFrozen(g.steps[0]))
  assert.equal(g.steps[0].operation,'intersection')
  assert.deepEqual(g.holes,[false])
  assert(g.points.length>=2)
  const json=JSON.parse(JSON.stringify(g))
  checkSequenceCells(q,json)
  const forged={...json,steps:json.steps.map(s=>({...s}))}
  forged.steps[0].operation='difference'
  assert.throws(()=>checkSequenceCells(q,forged),/step mismatch/)
  assert.throws(()=>checkSequenceCells(q,{...json,points:[],edges:[],holes:[],loops:[]}),/incorrect Boolean cell/)
  const replay=await computeAlgebraicSequence(JSON.parse(JSON.stringify(api(q))))
  assert.deepEqual(replay,g)
})

test('region request validation rejects invalid walks, accessors, step budgets and forward references',async()=>{
  const q=api(request('evenodd',[disk]))
  const good={operation:'union',left:0,right:1}
  const run=steps=>computeAlgebraicSequence({operands:q.operands,steps})
  for(const bad of [{left:-1},{left:2},{right:0.5},{operation:'offset'},{side:1}]){
    await assert.rejects(()=>run([{...good,...bad}]))
  }
  await assert.rejects(()=>run([]),/steps/)
  await assert.rejects(()=>run(Array(1025).fill(good)),/steps/)
  await assert.rejects(()=>computeAlgebraicSequence({operands:Array(257).fill(empty),steps:[good]}),/operands/)
  await assert.rejects(()=>computeAlgebraicRegion(api(request('bad',[disk]))),/fill rule/)
  await assert.rejects(()=>computeAlgebraicRegion(api(request('evenodd',[[disk[0],...disk]]))),/zero-length/)
  let read=false
  Object.defineProperty(q.operands[0],'fillRule',{get(){ read=true; return 'nonzero' }})
  await assert.rejects(()=>computeAlgebraicRegion(q),/accessors/)
  assert.equal(read,false)
})

test('explicit closure and repeated straight vertices preserve original arc references',async()=>{
  const a=[[-2,0,0],[-2,0,1],[2,0,1],[-2,0,0]]
  const q=request('evenodd',[a,[[3,5,0],[3,5,0]]])
  const g=await computeAlgebraicRegion(api(q))
  assert.deepEqual(g.holes,[false])
  assert.deepEqual(g.edges.map(e=>e.index),[1,2])
  assert.equal(g.sources[0].vertices.length,4)
  checkRegionCells(q,g)
  const fake=structuredClone(g)
  fake.edges[0].index=0
  assert.throws(()=>checkRegionCells(q,fake),/zero-length source/)
  const collapsed=request('nonzero',[[[1,1,0],[1,1,0]]])
  const blank=await computeAlgebraicRegion(api(collapsed))
  assert.equal(blank.edges.length,0)
  checkRegionCells(collapsed,blank)
  const seq={operands:q.operands,steps:[{operation:'difference',left:0,right:1}]}
  checkSequenceCells(seq,await computeAlgebraicSequence(api(seq)))
})
