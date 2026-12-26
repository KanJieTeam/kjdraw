import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {checkCoaxialUpperArcs,coaxialUpperArcInput} from './algebraic-coaxial-upper-arcs.mjs'
const sizes=[4,5,8,17,32,64,128]
for(const n of sizes)test('coaxial upper semicircles with a reversed copy, n='+n,async()=>{
  const rows=coaxialUpperArcInput(n)
  const g=await computeAlgebraicNetwork(rows)
  checkCoaxialUpperArcs(n,g)
  let rejected=0
  for(const mutate of [
    v=>v.edges.find(e=>e.uses.length===2).uses[1].reverse=false,
    v=>v.angleBounds[n].start=v.angleBounds[n].end,
    v=>v.points[0].x=String(BigInt(v.points[0].x)+1n),
    v=>v.faces[0].holes.pop(),
    v=>v.walks.find(w=>w.length>2).reverse(),
    v=>v.faces[1].shell=v.faces[0].holes[0],
    v=>v.edges[0].uses[0].half=0,
  ]){
    const wrong=structuredClone(g)
    mutate(wrong)
    assert.throws(()=>checkCoaxialUpperArcs(n,wrong))
    rejected++
  }
  assert.equal(rejected,7)
})
