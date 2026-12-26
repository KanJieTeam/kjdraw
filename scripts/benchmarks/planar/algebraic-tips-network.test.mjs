import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {tipsNetworkInput,tipsNetworkCounts,checkTipsNetwork} from './algebraic-tips-network.mjs'
const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(tipsNetworkInput(n,options))))

test('angular chain: one ULP distinguishes closure, gap and overlap',async()=>{
  for(const mode of ['chain','wrap','gap','overlap','micro-gap','micro-overlap','ulp','micro','seam']){
    const closed=['chain','wrap','overlap','micro-overlap'].includes(mode)
    for(const [n,options] of [[8,{mode}],[9,{mode,duplicate:true,far:true}],[17,{mode,alternate:false}]]){
      const g=await graph(n,options)
      const counts=checkTipsNetwork(n,g,options)
      assert.deepEqual(counts,tipsNetworkCounts(n,options))
      assert.equal(counts.boundedFaces,Number(closed))
      assert.equal(counts.bridges,closed?0:counts.edges)
      assert.equal(counts.components,1)
    }
  }
})

test('angular chain: reject incorrect tips, uses and invented closures',async()=>{
  const n=16,options={mode:'overlap',duplicate:true,far:true}
  const g=await graph(n,options)
  checkTipsNetwork(n,g,options)
  // Pick a rational proxy away from any seam or exact octant.
  const proxy=g.angleBounds.find(t=>!t.startExact).start
  const duplicate=g.edges.findIndex(e=>e.uses.length===4)
  assert.notEqual(duplicate,-1)
  for(const mutate of [
    h=>{h.sources[0].endAngle=0},
    h=>{h.points[proxy].x=String(BigInt(h.points[proxy].x)+1n)},
    h=>{h.angleBounds[0].startExact=false},
    h=>{h.angleBounds[0].source=1},
    h=>{h.angleBounds[0].end=h.angleBounds[0].start},
    h=>{h.edges[0].uses[0].half^=1},
    h=>{h.edges[0].uses[0].reverse=!h.edges[0].uses[0].reverse},
    h=>{h.edges[duplicate].uses.pop()},
    h=>{h.edges[duplicate].uses[1].source=h.edges[duplicate].uses[0].source},
    h=>{h.walks[h.faces[1].shell].reverse()},
    h=>{h.faces[0].holes[0]=h.faces[1].shell},
  ]){
    const copy=structuredClone(g)
    mutate(copy)
    assert.throws(()=>checkTipsNetwork(n,copy,options))
  }
  // A gap of 2^-1074 must break the cycle, even below the output grid.
  const gap={mode:'micro-gap',far:true}
  const open=await graph(n,gap)
  checkTipsNetwork(n,open,gap)
  const a=open.angleBounds[0].start,b=open.angleBounds.at(-1).start
  assert.notEqual(a,b)
  const collapsed=structuredClone(open)
  collapsed.points[a]=collapsed.points[b]
  assert.throws(()=>checkTipsNetwork(n,collapsed,gap))
  open.faces.push({shell:0,holes:[]})
  assert.throws(()=>checkTipsNetwork(n,open,gap))
})
