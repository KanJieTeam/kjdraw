import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicRegion,computeAlgebraicSequence} from '../packages/kjdraw-sdk/src/index.js'
import {checkRegionCells,checkSequenceCells} from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'
import {denseCircleCase,denseCircleInput} from '../scripts/benchmarks/planar/algebraic-dense-circles.mjs'

const disk=clockwise=>({center:[0,0,0],radius:5,clockwise})
const box=(l,b,r,t)=>[[l,b,0],[r,b,0],[r,t,0],[l,t,0]]
const reverse=p=>p.slice().reverse()
const api=contour=>Array.isArray(contour)?{
  closed:true,vertices:contour.map(([x,y,bulge])=>({point:[x,y,0],bulge})),
}:contour
const operand=(contours,fillRule='nonzero')=>({fillRule,contours})
const input=q=>({...q,operands:q.operands.map(o=>({...o,contours:o.contours.map(api)}))})
const json=g=>JSON.parse(JSON.stringify(g))

test('4,096 source spans can share two supports without losing winding or direction',async()=>{
  const clip=operand([box(0,-6,6,6)])
  const rect=box(-5,-5,5,5)
  for (const [n,contour,rule,representatives] of [
    [2046,()=>disk(false),'nonzero',[disk(false)]],
    [2046,i=>disk(!!(i%2)),'nonzero',[]],
    [2046,()=>disk(false),'evenodd',[]],
    [2045,()=>disk(true),'evenodd',[disk(true)]],
    [1023,()=>rect,'nonzero',[rect]],
    [1023,i=>i%2?reverse(rect):rect,'nonzero',[rect]],
  ]) {
    const q={operation:'intersection',operands:[
      operand(Array.from({length:n},(_,i)=>contour(i)),rule),clip,
    ]}
    const g=json(await computeAlgebraicRegion(input(q)))
    const equivalent={...q,operands:[operand(representatives,rule),clip]}
    assert.equal(g.sources.length,n+1)
    // Only the first of the identical supports can own the output.
    // Reduce its multiplicity to the analytical winding equivalent so
    // the independent slab checker stays inside its 320-source limit.
    for(const e of g.edges) {
      assert.ok(e.ring===0||e.ring===n)
      if(e.ring===n)e.ring=representatives.length
    }
    g.sources=[...g.sources.slice(0,representatives.length),g.sources[n]]
    g.operands[0].count=representatives.length
    checkRegionCells(equivalent,g)
  }
})

test('one coincident interval contributes separately to each operand of a program',async()=>{
  const a=box(-5,-5,5,5), b=box(-1,-1,1,1), c=box(5,-2,8,2)
  const q={
    operands:[operand([a,reverse(a),b]),operand([reverse(a),a,a],'evenodd'),operand([c])],
    steps:[{operation:'union',left:1,right:2},{operation:'difference',left:3,right:0}],
  }
  const g=json(await computeAlgebraicSequence(input(q)))
  assert.deepEqual(g.holes.slice().sort(),[false,true])
  checkSequenceCells(q,g)
})

test('a multiply retraced spur cancels without losing T-junctions',async()=>{
  const path=[[0,0,0],[4,0,0],[6,2,0],[4,0,0],[4,4,0],[0,4,0]]
  for(const op of ['union','intersection','difference','xor']){
    const q={operation:op,operands:[operand([path]),operand([box(5,-1,7,3)])]}
    checkRegionCells(q,json(await computeAlgebraicRegion(input(q))))
  }
})

test('over-budget dense input refuses without exposing a partial arrangement',async()=>{
  const row=denseCircleCase(257)
  assert.equal(row.expected.splitIntervals,132098)
  await assert.rejects(computeAlgebraicRegion(denseCircleInput(row)),e=>
    e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})
