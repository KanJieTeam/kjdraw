import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {concurrentNetworkInput,concurrentNetworkCounts,checkConcurrentNetwork} from './algebraic-concurrent-network.mjs'
const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(concurrentNetworkInput(n,options))))

test('full line concurrence counts including a single transverse cut',()=>{
  assert.equal(concurrentNetworkCounts(708).concurrentPairs,250278)
  assert.equal(concurrentNetworkCounts(4096).concurrentPairs,8386560)
  assert.equal(concurrentNetworkInput(4096).length,4096)
  assert.equal(concurrentNetworkInput(4095,{cross:true}).length,4096)
  assert.equal(concurrentNetworkInput(4096,{cross:true}).length,4097)
  assert.throws(()=>concurrentNetworkInput(131072,{cross:true}))
  assert.equal(concurrentNetworkCounts(4095,{cross:true,rational:true}).boundedFaces,4094)
  assert.equal(concurrentNetworkCounts(4095,{cross:true}).boundedFaces,4093)
})

test('concurrent line network verifies exact intersections, all triangles and trees',async()=>{
  for(const n of [2,3,40])for(const rational of [false,true]){
    for(const cross of [false,true])for(const rotate of [false,true]){
      const options={cross,rational,rotate,alternate:rotate}
      const g=await graph(n,options)
      assert.deepEqual(checkConcurrentNetwork(n,g,options),concurrentNetworkCounts(n,options))
    }
  }
})

test('reject false one-third centre, disconnected events and reordered rays',async()=>{
  const n=40,options={alternate:true,rational:true,cross:true}
  const g=await graph(n,options)
  checkConcurrentNetwork(n,g,options)
  const degree=new Uint32Array(g.points.length)
  for(const e of g.edges){degree[e.from]++;degree[e.to]++}
  const centre=degree.indexOf(2*n)
  assert.ok(centre>=0)
  for(const mutate of [
    h=>{h.sources[0].start[0]++},
    h=>{h.points[centre].x=String(BigInt(h.points[centre].x)+1n)},
    h=>{h.points[centre].w='0'},
    h=>{h.points[centre].r='3';h.points[centre].v='1'},
    h=>{h.edges[0].uses[0].source++},
    h=>{h.edges[0].uses[0].reverse=!h.edges[0].uses[0].reverse},
    h=>{h.edges[0].to=h.edges[0].from},
    h=>{h.walks[h.faces[1].shell].reverse()},
    h=>{h.faces[2].shell=h.faces[1].shell},
    h=>{h.faces[0].holes[0]=h.faces[1].shell},
    h=>{h.faces[1].holes.push(h.faces[0].shell)},
  ]){
    const copy=structuredClone(g)
    mutate(copy)
    assert.throws(()=>checkConcurrentNetwork(n,copy,options))
  }
  // Replace the exact point with the nearest binary64 approximation
  // of 1/3. Its display coordinates agree but it must fail exact checks.
  const rounded=structuredClone(g)
  const shift=BigInt(g.exponent)
  const a=6004799503160661n<<(shift<0n?-shift:0n)
  const w=1n<<(54n+(shift>0n?shift:0n))
  rounded.points[centre]={x:String(a),y:String(a),u:'0',v:'0',r:'0',w:String(w)}
  assert.throws(()=>checkConcurrentNetwork(n,rounded,options))
  // Changing homogeneous scale must not change a valid vertex.
  const equivalent=structuredClone(g)
  const p=equivalent.points[centre]
  for(const key of ['x','y','u','v','w'])p[key]=String(2n*BigInt(p[key]))
  checkConcurrentNetwork(n,equivalent,options)
  const tree=await graph(n)
  const w0=tree.walks[0]
  if((w0[0]^1)!==w0[1])w0.push(w0.shift())
  checkConcurrentNetwork(n,tree)
  tree.walks[0]=[...w0.slice(2,4),...w0.slice(0,2),...w0.slice(4)]
  assert.throws(()=>checkConcurrentNetwork(n,tree))
})
