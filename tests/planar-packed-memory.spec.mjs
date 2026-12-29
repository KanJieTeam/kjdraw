import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork as compute} from '../packages/kjdraw-sdk/src/index.js'

function checkFrozen(value) {
  if (value===null || typeof value!=='object') return
  assert.ok(Object.isFrozen(value))
  for (const child of Object.values(value)) checkFrozen(child)
}

test('packed network freezes nested source, edge use, face and angle tables',async()=>{
  const circle={center:[0,0,0],radius:5,clockwise:true}
  const arc={center:[0,0,0],radius:1,startAngle:0.25,endAngle:1,clockwise:false}
  const graph=await compute([circle,{...circle,clockwise:false},arc])
  assert.ok(graph.angleBounds.length)
  assert.ok(graph.faces.some(f=>f.holes.length))
  const edge=graph.edges.find(e=>e.uses.length===2)
  assert.ok(edge)
  checkFrozen(graph)
  assert.throws(()=>{edge.uses[0].source=10},TypeError)
  assert.throws(()=>{graph.walks[0].pop()},TypeError)
})

test('packed network freezes all tables without angular bounds',async()=>{
  const graph=await compute([{start:[0,0,0],end:[1,0,0],bulge:0}])
  checkFrozen(graph)
})
