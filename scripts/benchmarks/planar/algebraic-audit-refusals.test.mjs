// SDK is the subject of the refusal tests. The independent checker only
// sees JSON. Keep expected refusals out of the accepted-certificate count.
import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'

const line=(x,y,u,v)=>({start:[x,y,0],end:[u,v,0],bulge:0})
const copies=508
function comb(tails) {
  // 508 * (256+1) coincident uses and 2 * 256 transverse uses.
  // Four disconnected strokes bring this to 131072. The fifth adds
  // exactly one use without changing any existing subdivision.
  return [
    ...Array.from({length:copies},(_,i)=>i%2?line(257,0,0,0):line(0,0,257,0)),
    ...Array.from({length:256},(_,i)=>line(i+1,-1,i+1,1)),
    ...Array.from({length:tails},(_,i)=>line(-1,i+3,1,i+3)),
  ]
}

// This one family admits a lossless reduction to 261 sources. Prove
// the entire multiplicity and orientation of every repeated segment
// first. Retain every vertex, edge, walk and face in the reduced proof.
function checkComb(graph) {
  const expected=comb(4)
  assert.deepEqual(graph.sources,expected)
  const sources=[expected[0],...expected.slice(copies)]
  const raw=sources.map(a=>[a.start[0],a.start[1],0,a.end[0],a.end[1]])
  let shared=0,uses=0
  const edges=graph.edges.map(({from,to,uses:list})=>{
    uses+=list.length
    if (list.length===1) {
      const [{source,reverse}]=list
      assert.ok(Number.isSafeInteger(source) && source>=copies && source<expected.length)
      assert.deepEqual(list,[{source,reverse}])
      return {from,to,uses:[{source:source-copies+1,reverse}]}
    }
    assert.equal(list.length,copies)
    const direction=list.find(u=>u.source===0)?.reverse
    assert.equal(typeof direction,'boolean')
    const seen=new Set()
    for (const item of list) {
      const {source}=item
      assert.ok(Number.isSafeInteger(source) && source>=0 && source<copies && !seen.has(source),
        'missing or duplicate copy')
      seen.add(source)
      assert.deepEqual(item,{source,reverse:direction!==Boolean(source%2)})
    }
    shared++
    return {from,to,uses:[{source:0,reverse:direction}]}
  })
  assert.deepEqual([shared,uses],[257,131072])
  const result=auditNetwork(raw,{...graph,sources,edges})
  assert.deepEqual(result.topology,{vertices:778,edges:773,halfEdges:1546,
    walks:5,faces:1,components:5})
  assert.equal(result.contacts,256)
}

test('at the subdivision cap the comb reduces exactly after checking all 131072 uses',async()=>{
  const graph=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(comb(4))))
  checkComb(graph)
  const list=graph.edges.find(e=>e.uses.length===copies).uses
  list[0]=list[1]
  assert.throws(()=>checkComb(graph),/missing or duplicate copy|boolean/)
})

test('expected refusal / one more disconnected edge exceeds the use budget',async()=>{
  await assert.rejects(computeAlgebraicNetwork(comb(5)),error=>
    error.details?.status==='refused' && error.details.code==='unsupported_geometry' &&
    error.details.reason==='subdivision budget')
})

test('expected refusals / degenerate chord and identical phases',async()=>{
  const arc={center:[2,3,0],radius:1,clockwise:false,startAngle:-Math.PI,endAngle:Math.PI}
  for (const source of [line(1,2,1,2),arc]) {
    await assert.rejects(computeAlgebraicNetwork([source]),error=>
      error.details?.status==='refused' && error.details.code==='invalid_input')
  }
})
