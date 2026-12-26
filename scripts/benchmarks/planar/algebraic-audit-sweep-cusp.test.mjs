import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fourCusps} from './algebraic-audit-sweep-proof.mjs'

// Synthetic incidence only. Traverse 0 -> 1 -> 2 -> 3 -> 0 in edge
// order 0,3,1,2. A set bit reverses the corresponding stored edge.
function ring(mask=5) {
  const edges=[[0,1],[2,3],[3,0],[1,2]].map(([from,to],i)=>
    mask&(1<<i)?{from:to,to:from}:{from,to})
  const path=[0,3,1,2].map(i=>2*i+((mask>>i)&1))
  const back=path.toReversed().map(h=>h^1)
  const graph={edges,walks:[path,back],faces:[{shell:null,holes:[1]},{shell:0,holes:[]}]}
  const quarter=0.41421356237309503
  const initial=edges.map((_,i)=>mask&(1<<i)?quarter:-quarter)
  const labels=[]
  for (const [i,h] of path.entries()) {
    const k=path.at(i-1)^1
    labels[h]=labels[k]=Math.min(h,k)+1
  }
  return {graph,initial,labels,path}
}

test('only clockwise traversal qualifies across all stored edge directions',()=>{
  for (let mask=0;mask<16;mask++) {
    const {graph,initial,labels,path}=ring(mask)
    assert.equal(fourCusps(graph,initial,labels,[...path]),true)
    assert.equal(fourCusps(graph,initial.map(k=>-k),labels,path),false)
    for (const [i,k] of initial.entries()) for (const replacement of [-k,0,-0])
      assert.equal(fourCusps(graph,initial.with(i,replacement),labels,path),false)
  }
})

test('opposite rays and distinct tangent classes each fail at every cusp including closure',()=>{
  const {graph,initial,labels,path}=ring()
  for (const [i,h] of path.entries()) {
    const larger=Math.max(h^1,path[(i+1)%4])
    for (const value of [-labels[larger],larger+1])
      assert.equal(fourCusps(graph,initial,labels.with(larger,value),path),false)
  }
})

test('a witness must start at the recorded half-edge and follow the entire shell in order',()=>{
  const {graph,initial,labels,path}=ring()
  const [a,b,c,d]=path
  for (const other of [[b,c,d,a],[c,d,a,b],[d,a,b,c],[a,c,b,d],path.toReversed(),
    [a,b,c,a],[a,b,c],[...path,a]])
    assert.equal(fourCusps(graph,initial,labels,other),false)
  // The same shifted sequence qualifies when it is the recorded start.
  graph.walks[0]=[b,c,d,a]
  assert.equal(fourCusps(graph,initial,labels,[b,c,d,a]),true)
  assert.equal(fourCusps(graph,initial,labels,path),false)
})

test('a clockwise reverse walk in either hole list cannot certify a shell',()=>{
  const {graph,initial,labels,path}=ring()
  const back=graph.walks[1],flipped=initial.map(k=>-k)
  assert.equal(fourCusps(graph,flipped,labels,back),false)
  // Walk zero can also be the exterior. A null shell must never select it.
  graph.walks=[back,path]
  graph.faces=[{shell:null,holes:[0]},{shell:1,holes:[]}]
  assert.equal(fourCusps(graph,flipped,labels,back),false)
  assert.equal(fourCusps(graph,initial,labels,path),true)
  // Enclose the ring in a three-cusp shell. Its inner neighbor is now
  // a hole of a bounded face, and the qualifying shell is in the last face.
  graph.edges.push({from:4,to:5},{from:5,to:6},{from:6,to:4})
  graph.walks.push([8,10,12],[13,11,9])
  graph.faces=[{shell:null,holes:[3]},{shell:2,holes:[0]},{shell:1,holes:[]}]
  labels.push(9,10,10,12,12,9)
  const outer=[-.25,-.25,-.25]
  assert.equal(fourCusps(graph,flipped.concat(outer),labels,back),false)
  assert.equal(fourCusps(graph,initial.concat(outer),labels,graph.walks[2]),false)
  assert.equal(fourCusps(graph,initial.concat(outer),labels,path),true)
})

test('four distinct arcs with two visits to one vertex fail even with separate cusp classes',()=>{
  const {graph,initial,labels,path}=ring()
  // Identify vertex 2 with 0, leaving two digons sharing a vertex.
  graph.edges[1].from=0
  graph.edges[3].to=0
  graph.walks=[[1,6,2,5],[0,7],[3,4]]
  graph.faces=[{shell:null,holes:[1]},{shell:0,holes:[]},{shell:2,holes:[]}]
  assert.equal(fourCusps(graph,initial,labels,path),false)
})
