import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {stripArcInput,stripArcCounts,checkStripArc} from './algebraic-arc-strip.mjs'
const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(stripArcInput(n,options))))

test('large overlapping supports with disjoint upper-pole arcs',async()=>{
  for(const tilt of ['same','cycle','unique'])for(const far of [false,true]){
    for(const n of [1,8,63,64]){
      const options={tilt,far,alternate:far,duplicate:n>1&&n%2===0}
      const g=await graph(n,options)
      assert.deepEqual(checkStripArc(n,g,options),stripArcCounts(n,options))
    }
  }
})

test('disjoint strips: directed uses, endpoint bounds, exterior wire walks',async()=>{
  const n=12,options={tilt:'unique',duplicate:true,far:true}
  const g=await graph(n,options)
  const e=g.edges.findIndex(e=>e.uses.length===2)
  const reversed=g.angleBounds.find(b=>b.source===n)
  const first=g.angleBounds.find(b=>b.source===0)
  checkStripArc(n,g,options)
  assert.ok(e>=0&&first.start===reversed.end)
  for(const change of [
    h=>{h.angleBounds[0].startExact=true},
    h=>{h.angleBounds[0].startBits=96},
    h=>{h.angleBounds[0].bits=6144;h.angleBounds[0].startBits=h.angleBounds[0].endBits=96},
    h=>{h.points[0].x=String(BigInt(h.points[0].x)+1n)},
    h=>{h.edges[e].uses.pop()},
    h=>{h.edges[e].uses[0].source=h.edges[e].uses[1].source},
    h=>{h.edges[e].uses[1].reverse=!h.edges[e].uses[1].reverse},
    h=>{h.edges[0].uses[0].half^=1},
    h=>{h.faces[0].holes[0]=h.faces[0].holes[1]},
    h=>{h.walks[0][0]=h.walks[1][0]},
    h=>{
      // Preserve incidence, true circle and the declared orientation
      // but replace an endpoint by a different rational point.
      const p=h.points[first.start]
      const c=h.sources[0].center
      const w=BigInt(p.w),m=w<<BigInt(-h.exponent)
      const a=BigInt(c[0])*m,b=BigInt(c[1])*m
      const x=BigInt(p.x)-a,y=BigInt(p.y)-b
      const d=1n<<48n,s=d*d+1n
      // tan(delta/2)=2^-48. Rotation is much smaller than the sweep.
      p.x=String(a*s+(s-2n)*x-2n*d*y)
      p.y=String(b*s+2n*d*x+(s-2n)*y)
      p.w=String(w*s)
    },
  ]){
    const copy=structuredClone(g)
    change(copy)
    assert.throws(()=>checkStripArc(n,copy,options))
  }
  g.edges[e].uses.reverse()
  g.faces[0].holes.reverse()
  g.angleBounds.reverse()
  for(const w of g.walks)w.reverse()
  checkStripArc(n,g,options)
})
