import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {fanNetworkInput,fanNetworkCounts,checkFanNetwork} from './algebraic-fan-network.mjs'

const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(fanNetworkInput(n,options))))

test('candidate pair counts on both sides of the original 250000-pair bound',()=>{
  for(const [n,cross,count] of [
    [706,true,249571],[707,true,250278],[707,false,249571],[708,false,250278],
    [720,true,259560],[720,false,258840],[1024,true,524800],[1024,false,523776],
  ]){
    const {candidatePairs}=fanNetworkCounts(n,{cross})
    assert.equal(candidatePairs,count)
    const size=fanNetworkInput(n,{cross}).length
    assert.equal(candidatePairs,size*(size-1)/2)
  }
})

test('rays, rational bar intersections, stubs and triangle faces after JSON',async()=>{
  for(const n of [2,3,40])for(const cross of [false,true]){
    for(const options of [{cross},{cross,alternate:true,rotate:true}]){
      const g=await graph(n,options)
      assert.deepEqual(checkFanNetwork(n,g,options),fanNetworkCounts(n,options))
    }
  }
})

test('fan oracle rejects plausible incidence, ownership and order corruptions',async()=>{
  const n=40,options={alternate:true,rotate:true}
  const g=await graph(n,options)
  checkFanNetwork(n,g,options)
  for(const mutate of [
    h=>{h.sources[0].start[0]++},
    h=>{h.points[0].x=String(BigInt(h.points[0].x)+1n)},
    h=>{h.points[0].w='0'},
    h=>{h.points[0].r='3';h.points[0].v='1'},
    h=>{h.edges[0].uses[0].source++},
    h=>{h.edges[0].uses[0].reverse=!h.edges[0].uses[0].reverse},
    h=>{h.edges[0].to=h.edges[0].from},
    h=>{h.walks[h.faces[1].shell].reverse()},
    h=>{h.faces[2].shell=h.faces[1].shell},
    h=>{h.faces[0].holes[0]=h.faces[1].shell},
    h=>{h.faces[1].holes.push(h.faces[0].holes[0])},
  ]){
    const copy=structuredClone(g)
    mutate(copy)
    assert.throws(()=>checkFanNetwork(n,copy,options))
  }
  // A star has no bounded area. Reordering two complete excursions
  // preserves incidence, counts, signed area and closure, but violates
  // the angular order of half-edges at the common point.
  const tree=await graph(n,{cross:false})
  checkFanNetwork(n,tree,{cross:false})
  const w=tree.walks[0]
  if((w[0]^1)!==w[1])w.push(w.shift())
  assert.equal(w[0]^1,w[1])
  checkFanNetwork(n,tree,{cross:false})
  tree.walks[0]=[...w.slice(2,4),...w.slice(0,2),...w.slice(4)]
  assert.throws(()=>checkFanNetwork(n,tree,{cross:false}))
})
