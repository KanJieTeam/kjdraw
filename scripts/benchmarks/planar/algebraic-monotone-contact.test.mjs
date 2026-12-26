import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/planar-contours.js'

// Synthetic open networks. The integer map is a direct similarity, so
// all incidences, signed bulges and the number of filled cells survive.
const axes=[[1,0],[0,1],[-5,6]]
async function verify(rows,counts,uses) {
  for (const [a,b] of axes) {
    const point=(x,y)=>[a*x-b*y,b*x+a*y,0]
    const input=rows.map(([x,y,u,v,k],i)=>i%2
      ? {start:point(u,v),end:point(x,y),bulge:-k}
      : {start:point(x,y),end:point(u,v),bulge:k})
    const graph=await computeAlgebraicNetwork(input)
    assert.deepEqual([graph.points.length,graph.edges.length,graph.faces.length],counts)
    const segments=Array(input.length).fill(0)
    for (const edge of graph.edges) for (const use of edge.uses) segments[use.source]++
    assert.deepEqual(segments,uses)
  }
}

test('nested arcs meet in groups of four at their common minimum',async()=>{
  const rows=Array.from({length:64},(_,i)=>{
    // Vary both sides of the domain. Above the minimum the graph is
    // 5r/4 - sqrt((5r/4)^2-x^2). Its derivative in r lies in [-5/6,0]
    // on |x|<=r. Changing r by at most 6 cannot close a gap of 15.
    const r=4096-2*Math.floor(i/16),y=r/2+(i%16)*15
    return [-r,y,r,y,0.5]
  })
  await verify(rows,[144,128,1],Array(64).fill(2))
})

test('three lines immediately below, on and above the arc minimum',async()=>{
  const rows=Array.from({length:64},(_,i)=>[-4096,8*i,4096,8*i,0.5])
  for (const delta of [-(2**-35),0,2**-35]) {
    const y=-2048+delta
    rows.push([-64,y,64,y,0])
  }
  // The secant has two interior roots. The tangent contributes one
  // more split on the first arc and the secant bounds the only lens.
  await verify(rows,[137,73,2],[4,...Array(63).fill(1),1,2,3])
})

test('coincident support retains both ends of every partial overlap',async()=>{
  // Each diameter is on the same circle as its shorter partner.
  // Their centers are at (0,5120+y), with radius 5120.
  const rows=Array.from({length:64},(_,i)=>[-4096,2048+6*i,4096,2048+6*i,0.5])
  for (let i=0;i<64;i+=8) rows.push([-5120,5120+6*i,5120,5120+6*i,1])
  await verify(rows,[144,80,1],[...Array(64).fill(1),...Array(8).fill(3)])
})
