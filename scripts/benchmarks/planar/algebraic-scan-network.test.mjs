import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {scanNetworkInput,scanNetworkCounts,checkScanNetwork} from './algebraic-scan-network.mjs'

const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(scanNetworkInput(n,options))))

test('one section meets all disjoint mixed caps or all vertical wires',async()=>{
  for(const [n,options] of [
    [4,{shuffle:false,alternate:false}],[5,{mode:'wires',rotate:true}],
    [2048,{mode:'caps'}],[4096,{mode:'wires'}],
  ]){
    const g=await graph(n,options)
    assert.deepEqual(checkScanNetwork(n,g,options),scanNetworkCounts(n,options))
  }
})

test('nested asymmetric caps with isolated wires in each host and in the exterior',async()=>{
  for(const rotate of [false,true]){
    const options={mode:'forest',rotate,far:rotate}
    const g=await graph(157,options)
    const checked=checkScanNetwork(157,g,options)
    assert.equal(checked.edges,4082)
    assert.equal(checked.boundedFaces,785)
    assert.equal(checked.bridges,942)
    assert.equal(checked.components,1727)
  }
})

test('scan oracle detects ownership swaps even with unchanged Euler and walk counts',async()=>{
  const n=4,options={mode:'forest',far:true}
  const g=await graph(n,options)
  checkScanNetwork(n,g,options)
  const candidates=g.faces.flatMap((face,i)=>i&&face.holes.length===2?[i]:[])
  const [a,b]=candidates
  function exchange(h,length){
    const left=h.faces[a].holes,right=h.faces[b].holes
    const i=left.findIndex(x=>h.walks[x].length===length)
    const j=right.findIndex(x=>h.walks[x].length===length)
    assert.ok(i>=0&&j>=0)
    ;[left[i],right[j]]=[right[j],left[i]]
  }
  for(const mutate of [
    h=>exchange(h,2),h=>exchange(h,4),
    h=>{h.faces[a].holes[0]=h.faces[a].holes[1]},
    h=>{h.faces[b].shell=h.faces[a].shell},
    h=>{h.walks[h.faces[a].shell].reverse()},
    h=>{h.walks[h.faces[a].shell].pop()},
    h=>{h.sources.find(s=>s.bulge).bulge*=-1},
    h=>{h.points[0].x=String(BigInt(h.points[0].x)+1n)},
    h=>{h.points[0].w='0'},
    h=>{h.edges[0].uses[0].source++},
    h=>{h.edges[0].uses[0].reverse=!h.edges[0].uses[0].reverse},
    h=>{h.edges[0].to=h.edges[0].from},
  ]){
    const copy=structuredClone(g)
    mutate(copy)
    assert.throws(()=>checkScanNetwork(n,copy,options))
  }
  // Hole list order, bounded face numbering, and cycle starts may vary.
  const out=g.faces.shift()
  g.faces.reverse().unshift(out)
  for(const f of g.faces)f.holes.reverse()
  for(const w of g.walks)w.push(w.shift())
  checkScanNetwork(n,g,options)
})
