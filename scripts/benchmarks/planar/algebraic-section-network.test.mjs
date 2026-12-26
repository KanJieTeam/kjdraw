import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {sectionNetworkInput,sectionNetworkCounts,checkSectionNetwork} from './algebraic-section-network.mjs'
const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(sectionNetworkInput(n,options))))

test('n distinct short projections require n sections through all full-width wires',async()=>{
  const n=200
  const rows=sectionNetworkInput(n,{alternate:false})
  for(let i=0;i<n;i++){
    const line=rows[2*i],short=rows[2*i+1]
    assert.ok(line.start[0]<rows[1].start[0]&&line.end[0]>rows.at(-1).end[0])
    if(i)assert.ok(rows[2*i-1].end[0]<short.start[0])
  }
  assert.ok(3999*4000<16000000&&4000*4001>16000000)
  assert.equal(sectionNetworkCounts(4001).components,8002)
  const g=await graph(n)
  const checked=checkSectionNetwork(n,g)
  assert.equal(checked.bridges,400)
  assert.equal(checked.faces,1)
})

test('frame, row groups, rings, inner pockets, isolated wires and exterior',async()=>{
  for(const mode of ['frame','pockets'])for(const rotate of [false,true]){
    for(const twist of [false,true]){
      const n=43,options={mode,groups:7,rotate,twist,far:!rotate}
      const g=await graph(n,options)
      const result=checkSectionNetwork(n,g,options)
      assert.equal(result.components,mode==='frame'?94:180)
      assert.equal(result.bridges,86)
    }
  }
})

test('detect bridge and hole swaps without changing component totals',async()=>{
  const n=20,options={mode:'pockets',groups:3,twist:true}
  const g=await graph(n,options)
  checkSectionNetwork(n,g,options)
  const isCircle=h=>Object.hasOwn(g.edges[h>>1].uses[0],'half')
  const ring=g.edges.findIndex(e=>Object.hasOwn(e.uses[0],'half'))
  function swap(h,circle){
    const spots=[]
    for(const f of h.faces){
      const k=f.holes.findIndex(i=>isCircle(h.walks[i][0])===circle)
      if(k!==-1)spots.push([f.holes,k])
    }
    assert.ok(spots.length>=2)
    const [[a,i],[b,j]]=spots
    ;[a[i],b[j]]=[b[j],a[i]]
  }
  for(const mutate of [
    h=>swap(h,true),h=>swap(h,false),
    h=>{h.faces[0].holes.pop()},
    h=>{h.faces[1].shell=h.faces[2].shell},
    h=>{h.points[0].x=String(BigInt(h.points[0].x)+1n)},
    h=>{h.edges[ring].uses[0].half^=1},
    h=>{h.edges[ring].uses[0].reverse=!h.edges[ring].uses[0].reverse},
    h=>{h.edges[0].to=h.edges[0].from},
    h=>{h.walks[0].pop()},
  ]){
    const copy=structuredClone(g)
    mutate(copy)
    assert.throws(()=>checkSectionNetwork(n,copy,options))
  }
  const exterior=g.faces.shift()
  g.faces.reverse().unshift(exterior)
  for(const f of g.faces)f.holes.reverse()
  for(const w of g.walks)w.push(w.shift())
  checkSectionNetwork(n,g,options)
})
