import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork as ordinary,computeAuditedAlgebraicNetwork as checked}
  from '../packages/kjdraw-sdk/src/index.js'

const segment=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const total=a=>assert.equal(a.pairs+a.equivalentPairs+a.separatedPairs,a.spans*(a.spans-1)/2)

test('near-semicircle stacks retain exact tangent and one-ulp secants on either side of a chord',async()=>{
  const k=1-2**-53
  for(const s of [1,-1]){
    const arcs=Array.from({length:129},(_,i)=>segment(0,4*i,2,4*i,s*k))
    const sparse=await checked(arcs)
    assert.equal(sparse.audit.method,'indexed-pairs')
    total(sparse.audit)
    assert.equal(sparse.audit.pairs,0)
    assert.equal(sparse.network.edges.length,arcs.length)
    for(const [y,n] of [[1,0],[k,1],[k-2**-53,2]]){
      const raw=[...arcs,segment(.5,-s*y,1.5,-s*y)]
      const {network:g,audit}=await checked(raw)
      total(audit)
      assert.equal(audit.uses,raw.length+2*n)
      assert.equal(g.points.length,2*raw.length+n)
      assert.equal(g.faces.length,n===2?2:1)
      assert.deepEqual(g,await ordinary(raw))
    }
  }
})

test('disjoint fans each get an exact hint even when another component has higher degree',async()=>{
  for(const vertical of [false,true]){
    const fan=(x,y,n)=>Array.from({length:n},(_,i)=>segment(x-1,y-2*i+n,x+1,y+2*i-n))
    const raw=[...fan(0,0,129),...fan(vertical?0:8,vertical?1024:0,147)]
    const {network:g,audit}=await checked(raw)
    assert.equal(audit.method,'indexed-pairs')
    total(audit)
    assert.equal(audit.pairs,2)
    assert.equal(audit.separatedPairs,129*147)
    assert.equal(audit.uses,2*raw.length)
    assert.equal(g.faces.length,1)
    assert.deepEqual(g,await ordinary(raw))
    // Add a full circle through the first fan's spokes and a reversed copy.
    const {start,end}=raw[0]
    const mixed=[...raw,{center:[0,0,0],radius:.125,clockwise:false},{start:end,end:start,bulge:0}]
    const result=await checked(mixed)
    total(result.audit)
    assert.equal(result.audit.pairs,261)
    assert.equal(result.network.faces.length,259)
    assert.deepEqual(result.network,await ordinary(mixed))
  }
})
