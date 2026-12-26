import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {irrationalCircles,coaxialCircles,checkCoaxialNetwork} from './algebraic-coaxial-network.mjs'
import {checkNetwork} from './algebraic-network-check.mjs'

const compute=async raw=>JSON.parse(JSON.stringify(await computeAlgebraicNetwork(raw)))

test('each pair of circles meets the same two interior points, also after reversal',async()=>{
  for(const n of [2,3,8,13]) for(const mode of ['ccw','alternating','reversed']) {
    const raw=coaxialCircles(n,mode)
    const g=await compute(raw)
    const result=checkCoaxialNetwork(raw,g)
    assert.equal(checkNetwork(raw,g).components,result.components)
    assert.equal(result.distinctCrossings,2)
    assert.equal(result.hubDegree,2*n)
  }
})

test('2048 distinct binary64 supports share an exact radical axis and never duplicate',()=>{
  const raw=coaxialCircles(2048)
  const centers=new Set()
  for(const {center:[x,y],radius:r} of raw) {
    assert.equal(y,0)
    assert.ok(Math.abs(x)<=1e9&&r>Math.abs(x)&&r<=1e9)
    assert.equal(BigInt(r*32768)**2n-BigInt(x*32768)**2n,(2n*4849845n)**2n)
    centers.add(x)
  }
  assert.equal(centers.size,2048)
})

test('the analytic face oracle rejects forged uses, contacts and branch changes',async()=>{
  const raw=coaxialCircles(11), g=await compute(raw)
  for(const mutate of [
    h=>{h.sources[0].radius++},
    h=>{h.points[0]=h.points[1]},
    h=>{const p=h.points.find(p=>BigInt(p.y)||BigInt(p.v)); p.y=String(BigInt(p.y)+1n)},
    h=>{h.edges[0].uses[0].half=1-h.edges[0].uses[0].half},
    h=>{h.edges[0].uses[0].reverse=!h.edges[0].uses[0].reverse},
    h=>{h.edges[0].uses[0].source=8},
    h=>{h.edges[0]=h.edges[1]},
    h=>{h.walks[0][1]=h.walks[1][1]},
    h=>{h.faces[1].shell=h.faces[2].shell},
    h=>{[h.faces[0].holes[0],h.faces[1].shell]=[h.faces[1].shell,h.faces[0].holes[0]]},
  ]) {
    const bad=structuredClone(g)
    mutate(bad)
    assert.throws(()=>checkCoaxialNetwork(raw,bad))
  }
  const reversed=structuredClone(g)
  const first=reversed.edges[0]
  ;[first.from,first.to]=[first.to,first.from]
  first.uses[0].reverse=!first.uses[0].reverse
  reversed.walks=reversed.walks.map(w=>w.map(i=>i<2?i^1:i))
  checkCoaxialNetwork(raw,reversed)
})

test('distinct radical encodings meet at two exact non-dyadic crossings',async()=>{
  const raw=irrationalCircles(109)
  const g=await compute(raw)
  assert.equal(checkCoaxialNetwork(raw,g,true).distinctCrossings,2)
  const p=g.points.find(p=>BigInt(p.v)&&BigInt(p.r))
  assert.ok(p)
  p.r=String(4n*BigInt(p.r))
  p.w=String(2n*BigInt(p.w))
  checkCoaxialNetwork(raw,g,true)
  p.r=String(BigInt(p.r)+1n)
  assert.throws(()=>checkCoaxialNetwork(raw,g,true))
})

// The first group fills the native batches with repeated contacts.
// Later sources encounter the same axis but may miss a root because
// they are trimmed. An off-axis cutter introduces fresh contacts.
test('partial arcs never inherit a complete pair of cuts from another half',async()=>{
  const circles=coaxialCircles(84)
  const raw=circles.concat(coaxialCircles(17,'reversed').map((c,i)=>({
    ...c,startAngle:i%2?.002:3.4,endAngle:i%3?3:5.9,
  })),[{center:[27,-101,0],radius:255,clockwise:false}])
  for(const input of [raw,raw.slice().reverse()]){
    const g=await compute(input)
    checkNetwork(input,g)
  }
})
