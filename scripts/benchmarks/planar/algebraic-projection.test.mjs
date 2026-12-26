import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicBoolean} from '../../../packages/kjdraw-sdk/src/index.js'
import {checkCells} from './algebraic-graph-check.mjs'
import {project} from './algebraic-projection.mjs'

test('a cross-loop binary64 collision differs from a shared graph vertex',async()=>{
  for (const [x,d,collapse] of [[5e8,2**-27,true],[-5e8,2**-27,true],
    [0,2**-27,false],[5e8,0,false],[5e8,2**-24,false]]) {
    // At height y the two intervals relative to x are [-5,-y-d]
    // and [y+d,5]. Distinct inner tips round together if d < 0.5 ulp.
    const contours=[
      [[-5,-2],[5,-2],[5,4-d],[4,4-d],[0,-d],[-4,4-d],[-5,4-d]],
      [[-6,0],[6,0],[6,3],[-6,3]],
    ].map(r=>r.map(([a,b])=>[x+a,b,0]))
    const q={operation:'intersection',contours}
    const graph=await computeAlgebraicBoolean({operation:q.operation,contours:contours.map(r=>({
      closed:true,vertices:r.map(([u,v,bulge])=>({point:[u,v,0],bulge})),
    }))})
    const g=JSON.parse(JSON.stringify(graph))
    checkCells(q,g)
    assert.equal(g.loops.length,2)
    assert.equal(g.points.length,d?8:7)
    if (collapse) assert.throws(()=>project(q,g),/projection collapsed distinct vertices/)
    else {
      const result=project(q,g)
      assert.equal(result.area,21-6*d)
      assert.equal(new Set(result.contours.flatMap(c=>c.vertices.map(([u,v])=>[u,v].join(',')))).size,g.points.length)
    }
  }
})

test('eight distinct rounded vertices can still self-intersect',async()=>{
  const d=3*2**-27
  for(const x of [0,5e8,-5e8]){
    const contours=[
      [[-5,-6],[5,-6],[5,4-d],[4,4-d],[0,-d],[-2,-4],[2,4],[-5,4]],
      [[-6,-9],[-2,-8-4*d],[2,8-4*d],[-6,9]],
    ].map(r=>r.map(([a,b])=>[x+a,b,0]))
    const q={operation:'intersection',contours}
    const g=await computeAlgebraicBoolean({operation:q.operation,contours:contours.map(r=>({
      closed:true,vertices:r.map(([u,v,bulge])=>({point:[u,v,0],bulge})),
    }))})
    checkCells(q,g)
    assert.equal(g.points.length,8)
    if (x) assert.throws(()=>project(q,g),/non-vertex contact/)
    else assert.equal(project(q,g).contours.length,1)
  }
})

test('a rounded quarter circle stays on the allowed side of the tangent',async()=>{
  const q={operation:'difference',contours:[
    [[-4,0,0],[4,0,1]],[[-2,2,1],[2,2,1]],
  ]}
  const g=await computeAlgebraicBoolean({operation:q.operation,contours:q.contours.map(r=>({
    closed:true,vertices:r.map(([x,y,bulge])=>({point:[x,y,0],bulge})),
  }))})
  const before=JSON.stringify(g)
  const {contours,adjustments}=project(q,g)
  assert.equal(JSON.stringify(g),before)
  assert.equal(adjustments.length,2)
  const flat=contours.flatMap(c=>c.vertices)
  // Quarter-turn bulge b satisfies (1+b)^2 = 2. The two adjacent
  // dyadics straddle this value. The larger bends across the tangent.
  const d=2n**54n
  for(const {edge,from,to} of adjustments){
    const a=BigInt(Math.abs(from)*2**54),b=BigInt(Math.abs(to)*2**54)
    assert.equal(flat[edge][2],to)
    assert.equal(a-b,1n)
    assert.ok((a+d)**2n>2n*d*d && (b+d)**2n<2n*d*d)
  }
})

test('independent contacts on nine semicircular notches need eighteen adjustments',async()=>{
  const n=9,m=2*n
  const notches=[[-m,-3,0],[m,-3,0],[m,3,0]]
  for(let x=m-1;x>-m;x-=4)notches.push([x,3,-1],[x-2,3,0])
  notches.push([-m,3,0])
  const band=[[-m-2,2,0],[m+2,2,0],[m+2,4,0],[-m-2,4,0]]
  const q={operation:'intersection',contours:[notches,band]}
  const g=await computeAlgebraicBoolean({operation:q.operation,contours:q.contours.map(r=>({
    closed:true,vertices:r.map(([x,y,bulge])=>({point:[x,y,0],bulge})),
  }))})
  checkCells(q,g)
  const {adjustments,contours}=project(q,g)
  assert.equal(contours.length,n+1)
  assert.equal(adjustments.length,2*n)
  assert.equal(new Set(adjustments.map(r=>r.edge)).size,2*n)
  for(const {from,to} of adjustments)assert.equal(Math.abs(to-from),2**-54)
})
