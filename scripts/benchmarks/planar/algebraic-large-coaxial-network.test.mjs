import test from 'node:test'
import {checkNetwork} from './algebraic-network-check.mjs'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {coaxialNetworkInput,coaxialNetworkCounts,checkCoaxialNetwork} from './algebraic-large-coaxial-network.mjs'

const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(coaxialNetworkInput(n,options))))

test('two exact common points, complete source attribution and all bands',async()=>{
  for(const [n,options] of [
    [2,{}],[3,{alternate:false}],[21,{rotate:true,far:true}],[64,{far:true}],[512,{}],
  ]){
    const g=await graph(n,options)
    const result=checkCoaxialNetwork(n,g,options)
    assert.equal(result.sharedDegree,2*n)
    assert.equal(result.boundedFaces,2*n-1)
    assert.equal(result.uses,4*n)
    assert.equal(result.vertices,2*n+2)
  }
  // Formula only. Do not execute the large network in unit tests.
  assert.equal(coaxialNetworkCounts(32768).uses,131072)
})

test('coaxial oracle detects a different angular order despite unchanged endpoint degrees',async()=>{
  const n=20,options={alternate:false}
  const g=await graph(n,options)
  checkCoaxialNetwork(n,g,options)
  const degree=new Uint32Array(g.points.length)
  for(const e of g.edges){degree[e.from]++;degree[e.to]++}
  const a=degree.indexOf(2*n)
  const pair=g.edges.flatMap((e,i)=>degree[e.from]===2*n&&degree[e.to]===2*n&&
    e.uses[0].half===0?[i]:[])
  assert.equal(pair.length,n/2)
  for(const change of [
    h=>{h.points[a].x=String(BigInt(h.points[a].x)+1n)},
    h=>{h.points[a].w='0'},
    h=>{h.sources[0].radius+=1},
    h=>{h.edges[0].uses[0].reverse=!h.edges[0].uses[0].reverse},
    h=>{h.edges[0].uses[0].half^=1},
    h=>{h.edges[0].uses.push({...h.edges[0].uses[0]})},
    h=>{h.edges[0].to=h.edges[0].from},
    h=>{h.faces[2].shell=h.faces[1].shell},
    h=>{h.faces[0].holes[0]=h.faces[1].shell},
    h=>{h.walks[h.faces[0].holes[0]].reverse()},
    // Both arcs run from A to B on distinct supports, with identical
    // half indices. Incidence, counts and per-source degree all survive.
    h=>{
      const u=h.edges[pair[0]].uses[0],v=h.edges[pair[1]].uses[0]
      ;[u.source,v.source]=[v.source,u.source]
    },
  ]){
    const other=structuredClone(g)
    change(other)
    assert.throws(()=>checkCoaxialNetwork(n,other,options))
  }
  // A consistent global dart reversal for one edge is valid.
  const e=g.edges[0]
  ;[e.from,e.to]=[e.to,e.from]
  e.uses[0].reverse=!e.uses[0].reverse
  for(const w of g.walks){
    w.push(w.shift())
    for(let i=0;i<w.length;i++)if(w[i]<2)w[i]^=1
  }
  checkCoaxialNetwork(n,g,options)
})


test('shared axis with partial ranges, excess copies, an outlier and two distinct sweeps',async()=>{
  // The general checker accepts 512 expanded spans. Reach that bound
  // with 256 diameter-split curves, including more than eight uses
  // on one support and a circle just outside the shared family.
  const disks=coaxialNetworkInput(245,{rotate:true})
  const copies=Array.from({length:10},(_,i)=>({
    ...disks[0],startAngle:i%2?0.25:2,endAngle:i%3?4:5.25,clockwise:!!(i%2),
  }))
  const outlier={...disks[1],radius:disks[1].radius+1/1024}
  const raw=[...disks,...copies,outlier]
  const g=await computeAlgebraicNetwork(raw)
  checkNetwork(raw,JSON.parse(JSON.stringify(g)))
})

test('a pencil can have a single contact or no real roots',async()=>{
  for (const tangent of [true,false]){
    const raw=Array.from({length:256},(_,i)=>{
      return {center:[0,i+1,0],radius:i+1,clockwise:!!(i%2)}
    })
    if(!tangent){
      // If p*q is constant, t^2-r^2 is a fixed positive number.
      const d=3*5*7*11*13*17*19, factors=[1]
      for(const p of [3,5,7,11,13,17,19]) factors.push(...factors.flatMap(x=>[x*p,x*p*p]))
      const upper=factors.filter(x=>x>d && x<2**39).sort((a,b)=>a-b)
      for (const [i,row] of raw.entries()){
        const p=upper[i],q=d*d/p
        assert.ok(Number.isSafeInteger(q))
        row.center[1]=(p+q)/1024
        row.radius=(p-q)/1024
      }
    }
    const g=await computeAlgebraicNetwork(raw)
    assert.equal(g.points.length,tangent?513:512)
    assert.equal(g.edges.length,tangent?768:512)
    assert.equal(g.faces.length,257)
    assert.equal(checkNetwork(raw,g).components,tangent?1:256)
  }
})
