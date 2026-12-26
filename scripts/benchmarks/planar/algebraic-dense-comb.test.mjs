import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicBoolean} from '../../../packages/kjdraw-sdk/src/index.js'
import {algebraicStressCases} from './algebraic-stress-cases.mjs'
import {checkDenseComb,denseCombCases} from './algebraic-dense-comb.mjs'

const ring=p=>({closed:true,vertices:p.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})

test('closed-form inputs reproduce regular comb requests including subdivision-limit',()=>{
  const baseline=new Map([...algebraicStressCases()].map(c=>[c.id,c.request]))
  const seen=new Set()
  for(const {id,request} of denseCombCases([3,7,11,15,35,46,54])){
    assert.deepEqual(request,baseline.get(id))
    assert.ok(!seen.has(id))
    seen.add(id)
  }
  assert.equal(seen.size,84)
})

test('directed unequal comb oracle detects corruption after JSON round trip',async()=>{
  let checked=0
  for(const row of denseCombCases([3,[3,5],[5,4]])){
    const q=row.request
    const g=JSON.parse(JSON.stringify(await computeAlgebraicBoolean({...q,contours:q.contours.map(ring)})))
    const result=checkDenseComb(row,g)
    assert.deepEqual([result.exteriors,result.holes],row.expected)
    const [n,m]=q.contours.map(p=>p.length/4-1)
    assert.equal(result.crossings,4*n*m)
    const retained=q.operation==='union'?n+m:q.operation==='difference'?n:0
    assert.equal(result.arcs,retained)
    for(const mutate of [
      h=>{h.points[0].x=String(BigInt(h.points[0].x)+1n)},
      h=>{h.edges[0].reverse=!h.edges[0].reverse},
      h=>{h.edges[0].ring^=1},
      h=>{h.edges[0].index++},
      h=>{h.edges[0].to=h.edges[0].from},
      h=>{h.loops[0].pop()},
      h=>{h.holes[0]=!h.holes[0]},
      h=>{h.sources[0].vertices.find(v=>v.bulge).bulge*=-1},
    ]){
      const copy=structuredClone(g)
      mutate(copy)
      assert.throws(()=>checkDenseComb(row,copy))
    }
    checked++
  }
  assert.equal(checked,36)
})
