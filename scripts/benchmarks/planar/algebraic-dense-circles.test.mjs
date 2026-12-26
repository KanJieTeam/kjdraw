import assert from 'node:assert/strict'
import {test} from 'node:test'
import {denseCircleCase,denseCircleCases,denseCircleInput,checkDenseCircles} from './algebraic-dense-circles.mjs'
import {checkRegionCells} from './algebraic-graph-check.mjs'
import {computeAlgebraicRegion} from '../../../packages/kjdraw-sdk/src/index.js'

async function run(row) {
  const graph=await computeAlgebraicRegion(denseCircleInput(row))
  return JSON.parse(JSON.stringify(graph))
}

test('the independent radical oracle agrees with both cell sweeps at small sizes',async()=>{
  for(const n of [3,4,9,12]) for(const mode of ['parity','alternating','clip','envelope']) {
    const row=denseCircleCase(n,mode,1,mode!=='clip')
    const g=await run(row)
    checkRegionCells(row.request,g)
    checkDenseCircles(row,g)
  }
})

test('reject damage to an irrational coordinate, provenance, traversal or loop ownership',async()=>{
  for(const mode of ['clip','alternating']) {
    const row=denseCircleCase(8,mode,2,false)
    const g=await run(row)
    checkDenseCircles(row,g)
    for(const mutate of [
      h=>{const p=h.points.find(p=>BigInt(p.v));p.v=String(BigInt(p.v)+1n)},
      h=>{h.edges[0].index=1-h.edges[0].index},
      h=>{h.edges[0].reverse=!h.edges[0].reverse},
      h=>{h.edges[0].ring=h.sources.length+1},
      h=>{h.points[0]=h.points[1]},
      h=>{h.holes[0]=true},
      h=>{h.loops[0][0]=h.loops[1][0]},
      h=>{h.loops.pop()},
    ]) {
      const fake=structuredClone(g)
      mutate(fake)
      assert.throws(()=>checkDenseCircles(row,fake))
    }
  }
})

test('dense fixtures expose unique contacts separately from repeated split intervals',()=>{
  const cases=[...denseCircleCases()]
  assert.deepEqual(cases.map(x=>x.expected.arcCrossings),[8010,7656,16256,25440,25440])
  assert.deepEqual(cases.map(x=>x.expected.splitIntervals),[24122,24032,32768,51200,53122])
  assert.equal(cases[3].expected.components,12800)
  assert.equal(cases[4].expected.components,2)
})
