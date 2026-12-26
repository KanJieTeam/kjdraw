import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditRounding} from './algebraic-audit-round.mjs'
import {checkSpanExchange,checkSpanGraph} from './algebraic-span-readback.mjs'

const draw=raw=>computeAlgebraicNetwork(raw.map(([x,y,bulge,u,v])=>(
  {start:[x,y,0],end:[u,v,0],bulge})))
const raw=[[-4,0,1,4,0],[4,0,1,-4,0],[-5,0,0,5,0],[-1,1,0,1,1]]
async function example() {
  const graph=await draw(raw)
  const image=auditRounding(raw,graph).projection
  const {points,bulges}=image
  const copy=await draw(graph.edges.map(({from,to},i)=>[...points[from],bulges[i],...points[to]]))
  return {graph,image,copy}
}

test('KJD and DXF preserve two half-disks, two tails and an interior wire',async()=>{
  const {graph,image}=await example()
  assert.equal(graph.faces.length,3)
  const result=await checkSpanExchange(graph,image)
  assert.equal(result.direct,true)
  assert.equal(result.spans,6)
  // Apply a reversible translation to the entire proposed embedding.
  // It stays in the file. Only the validation pass needs a local origin.
  const shifted={...image,points:image.points.map(([x,y])=>[x+1e9,y])}
  const local=await checkSpanExchange(graph,shifted)
  assert.equal(local.direct,false)
  assert.equal(local.divisor,1)
  assert.notEqual(local.origin[0],0)
  assert.equal(local.origin[1],0)
})

test('equal counts cannot hide a moved vertex, wrong owner, broken walk or changed face',async()=>{
  const {graph,image,copy}=await example()
  checkSpanGraph(graph,image,copy)
  const corrupt=edit=>{
    const g=structuredClone(copy)
    edit(g)
    assert.throws(()=>checkSpanGraph(graph,image,g))
  }
  corrupt(g=>{ g.points[0].x=String(BigInt(g.points[0].x)+1n) })
  corrupt(g=>{ g.points[0].w='0' })
  corrupt(g=>{ g.edges[1].uses[0].source=g.edges[0].uses[0].source })
  corrupt(g=>{ g.walks.find(w=>w.length>2).reverse() })
  corrupt(g=>{
    const inner=g.faces.slice(1).find(f=>f.holes.length)
    g.faces[0].holes.push(inner.holes.pop())
  })
  const rotated=structuredClone(copy)
  for (const walk of rotated.walks) walk.push(walk.shift())
  checkSpanGraph(graph,image,rotated)
})
