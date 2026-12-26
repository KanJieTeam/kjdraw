import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeAlgebraicNetwork,computeAlgebraicNetworkRegion,computeAlgebraicRegion,
  computeAlgebraicBoolean,computePlanarContours,createKJDrawSDK,
  previewAlgebraicNetwork,previewAlgebraicRegion,
} from '../packages/kjdraw-sdk/src/index.js'

const line=(x,y,u,v)=>({start:[x,y,0],end:[u,v,0],bulge:0})
const op=contours=>({fillRule:'nonzero',contours})
const net=curves=>({fillRule:'nonzero',curves})
const path=points=>({closed:true,vertices:points.map(([x,y])=>({point:[x,y,0],bulge:0}))})

test('one through line, clipped collinear copy, gap and tangent at a shared tip',async()=>{
  const rays=Array.from({length:513},(_,i)=>line(0,0,1,i+1))
  const curves=[line(-2,0,2,0),...rays,line(0,0,1,0),line(2,2,3,3),
    {center:[0,-1,0],radius:1,clockwise:false}]
  for(const input of [curves,curves.toReversed()]){
    const g=await computeAlgebraicNetwork(input)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[521,520,2])
    const shared=g.edges.filter(e=>e.uses.length>1)
    assert.equal(shared.length,1)
    assert.deepEqual(new Set(shared[0].uses.map(u=>input[u.source])),new Set([curves[0],curves[514]]))
    // A valid tangency witness can have a nonzero coefficient of √0.
    const zero=(a,b,r)=>a*a===b*b*r && a*b<=0n
    const hub=g.points.findIndex(p=>zero(BigInt(p.x),BigInt(p.u),BigInt(p.r)) &&
      zero(BigInt(p.y),BigInt(p.v),BigInt(p.r)))
    assert.ok(hub>=0)
    assert.equal(g.edges.filter(e=>e.from===hub||e.to===hub).length,517)
    const shell=g.walks[g.faces[1].shell]
    assert.equal(shell.length,3)
    assert.ok(shell.every(d=>'center' in input[g.edges[d>>1].uses[0].source]))
  }
})

test('a closed pencil of disjoint triangular wedges preserves every sector',async()=>{
  const n=1400
  const rings=Array.from({length:n},(_,i)=>path([[0,0],[10,2*i],[10,2*i+1]]))
  const g=await computeAlgebraicRegion({operation:'union',operands:[op(rings),op([])]})
  assert.deepEqual([g.points.length,g.edges.length,g.loops.length],[2*n+1,3*n,n])
  assert.ok(g.holes.every(h=>!h))
  assert.equal(new Set(g.loops.map(loop=>{
    assert.equal(loop.length,3)
    const ids=loop.map(i=>g.edges[i].ring)
    assert.equal(new Set(ids).size,1)
    return ids[0]
  })).size,n)
})

test('large network and region previews preserve source and segment indices and the revision',async()=>{
  const doc=createKJDrawSDK().createDocument({units:'millimeter'})
  const n=5000
  const outline=path([...Array.from({length:n},(_,i)=>[i,0]),[n,0],[n,2],[0,2]])
  const inner=path([[1,.5],[2,.5],[2,1.5],[1,1.5]])
  await doc.transact('Add the two rings',tx=>{
    tx.createEntity('LWPOLYLINE',outline,{id:'outside'})
    tx.createEntity('LWPOLYLINE',inner,{id:'inside'})
  })
  const expectedRevision=doc.revision, ids=['outside','inside']
  const preview=await previewAlgebraicNetwork(doc,{expectedRevision,ids})
  assert.equal(preview.graph.edges.length,n+7)
  assert.deepEqual(preview.segmentIndices.slice(n),[n,n+1,n+2,0,1,2,3])
  assert.deepEqual(preview.sourceIds.slice(n),[...Array(3).fill('outside'),...Array(4).fill('inside')])
  const {graph}=await previewAlgebraicRegion(doc,{expectedRevision,operation:'difference',
    operands:ids.map(id=>({ids:[id],fillRule:'nonzero'}))})
  assert.deepEqual(graph.holes.slice().sort(),[false,true])
  assert.equal(graph.edges.length,n+7)
  assert.equal(doc.revision,expectedRevision)
  const q={operation:'difference',contours:[outline,inner]}
  assert.equal((await computeAlgebraicBoolean(q)).edges.length,n+7)
  await assert.rejects(computePlanarContours(q),/4096/)
})

test('closed network can contain a full input budget without spreading arrays into calls',async()=>{
  const f=line(0,0,1,0),b=line(1,0,0,0)
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?131072:5000
  const curves=Array.from({length:n},(_,i)=>i%2?f:b)
  const g=await computeAlgebraicNetworkRegion({operation:'union',operands:[net(curves),net([])]})
  assert.equal(g.network.edges.length,1)
  assert.equal(g.network.edges[0].uses.length,n)
  assert.equal(g.network.edges[0].uses.at(-1).source,n-1)
  assert.deepEqual(g.filledFaces,[])
  assert.deepEqual(g.loops,[])
})
