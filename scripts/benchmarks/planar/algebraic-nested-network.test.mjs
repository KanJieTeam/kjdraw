import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from './algebraic-network-check.mjs'
import {nestedCircles,nestedNetworkCases,checkNestedNetwork} from './algebraic-nested-network.mjs'

const graph=async raw=>JSON.parse(JSON.stringify(await computeAlgebraicNetwork(raw)))

test('adjacent-pair oracle agrees with the general face sweeps, even after shuffling',async()=>{
  for(const n of [2,7,17]) for(const {raw} of nestedNetworkCases(n)) {
    const curves=raw.slice().reverse()
    curves.unshift(curves.pop())
    const g=await graph(curves)
    assert.equal(checkNestedNetwork(curves,g).components,checkNetwork(curves,g).components)
  }
})

test('an internal 3:4:5 tangency is exact even at non-dyadic coordinates',async()=>{
  const raw=[{center:[0,0,0],radius:6,clockwise:false},
    {center:[3,4,0],radius:1,clockwise:true}]
  const g=await graph(raw)
  // Common support point (18/5,24/5).
  assert.equal(checkNestedNetwork(raw,g).distinctTangencies,1)
  checkNetwork(raw,g)
  const forged=structuredClone(g)
  const p=forged.points.find(t=>BigInt(t.y)*5n===BigInt(t.w)*24n)
  assert.ok(p)
  p.x=String(BigInt(p.x)+1n)
  assert.throws(()=>checkNestedNetwork(raw,forged),/incorrect vertex/)
})

test('non-nesting and changes to ownership, source use or walks cannot pass',async()=>{
  const raw=nestedCircles(7,'offset'), g=await graph(raw)
  checkNestedNetwork(raw,g)
  for(const mutate of [
    h=>{h.points[0]=h.points[1]},
    h=>{h.edges[0].uses[0].reverse=!h.edges[0].uses[0].reverse},
    h=>{h.edges[0].uses[0].half=1-h.edges[0].uses[0].half},
    h=>{h.walks[0][0]=h.walks[1][0]},
    h=>{h.faces[1].shell=h.faces[2].shell},
    h=>{const other=h.faces.slice(1).find(f=>f.holes.length)
      ;[h.faces[0].holes,other.holes]=[other.holes,h.faces[0].holes]},
  ]) {
    const altered=structuredClone(g)
    mutate(altered)
    assert.throws(()=>checkNestedNetwork(raw,altered))
  }
  const crossing=nestedCircles(2)
  crossing[1].center[0]=6
  const invalid=await graph(crossing)
  assert.throws(()=>checkNestedNetwork(crossing,invalid),/not a strictly decreasing/)
})
