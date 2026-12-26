import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {largeNetworkInput,largeNetworkCounts,checkLargeNetwork} from './algebraic-large-network.mjs'
const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(largeNetworkInput(n,options))))

test('plate array counts and 5000 interleaved mixed sources',async()=>{
  assert.equal(largeNetworkCounts(4000).sources,100000)
  assert.equal(largeNetworkCounts(4000).uses,128000)
  assert.equal(largeNetworkCounts(4096).uses,131072)
  for(const options of [{},{rotate:true,far:true}]){
    const g=await graph(200,options)
    const checked=checkLargeNetwork(200,g,options)
    assert.equal(checked.vertices,6200)
    assert.equal(checked.edges,6000)
    assert.equal(checked.uses,6400)
    assert.equal(checked.boundedFaces,1600)
  }
})

test('detect changed cross-cell ownership, overlap direction and tangent turns',async()=>{
  const n=3,options={rotate:true,far:true}
  const g=await graph(n,options)
  checkLargeNetwork(n,g,options)
  const repeated=g.edges.findIndex(e=>e.uses.length===2)
  const [a,b]=g.faces.flatMap((f,i)=>i&&f.holes.length===4?[i]:[])
  const wire=g.walks.findIndex(w=>w.length===8)
  const circle=g.walks.findIndex(w=>w.length===12)
  assert.ok(repeated>=0&&wire>=0&&circle>=0&&b>=0)
  for(const mutate of [
    h=>{h.sources[0].bulge*=-1},
    h=>{h.points[0].x=String(BigInt(h.points[0].x)+1n)},
    h=>{h.points[0].w='0'},
    h=>{h.edges[0].to=h.edges[0].from},
    h=>{h.edges[repeated].uses.pop()},
    h=>{h.edges[repeated].uses[1].source=h.edges[repeated].uses[0].source},
    h=>{h.edges[repeated].uses[1].reverse=!h.edges[repeated].uses[1].reverse},
    h=>{h.faces[a].holes[0]=h.faces[a].holes[1]},
    h=>{const x=h.faces[a],y=h.faces[b];[x.holes,y.holes]=[y.holes,x.holes]},
    h=>{h.walks[circle].reverse()},
    h=>{h.walks[wire].pop()},
    h=>{
      // Swap consecutive excursions at the six-valent tangent without
      // changing the endpoints, the signed area or any edge incidence.
      const w=h.walks[circle]
      const i=w.findIndex((d,i)=>((d^1)===w[(i+1)%12])&&((w[(i+2)%12]^1)===w[(i+3)%12]))
      assert.ok(i>=0)
      const p=w.slice(i).concat(w.slice(0,i))
      h.walks[circle]=[...p.slice(2,4),...p.slice(0,2),...p.slice(4)]
    },
  ]){
    const copy=structuredClone(g)
    mutate(copy)
    assert.throws(()=>checkLargeNetwork(n,copy,options))
  }
  for(const w of g.walks)w.push(w.shift())
  for(const f of g.faces)f.holes.reverse()
  g.edges[repeated].uses.reverse()
  checkLargeNetwork(n,g,options)
})
