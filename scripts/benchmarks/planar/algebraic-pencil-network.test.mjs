import test from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {pencilNetworkInput,pencilNetworkCounts,checkPencilNetwork} from './algebraic-pencil-network.mjs'

const graph=async(n,options)=>JSON.parse(JSON.stringify(
  await computeAlgebraicNetwork(pencilNetworkInput(n,options))))

test('common chord arrangements straddle the original pair limit',()=>{
  assert.equal(pencilNetworkCounts(707).sharedPairs,249571)
  assert.equal(pencilNetworkCounts(708).sharedPairs,250278)
  assert.equal(pencilNetworkCounts(4096,{cross:false}).sharedPairs,8386560)
  assert.equal(pencilNetworkInput(4095).length,4096)
  assert.throws(()=>pencilNetworkInput(4096))
  assert.equal(pencilNetworkCounts(4095).boundedFaces,8188)
  assert.equal(pencilNetworkCounts(4095,{cross:false}).boundedFaces,4094)
})

test('minor and major arcs, both chord sides, rotations and reversals after JSON',async()=>{
  for(const n of [2,3,40])for(const cross of [false,true]){
    for(const major of [false,true])for(const pose of [
      {},{both:true,horizontal:true},{alternate:true,rotate:true},
      {both:true,alternate:true,horizontal:true,rotate:true},
    ]){
      const options={cross,major,...pose}
      const g=await graph(n,options)
      assert.deepEqual(checkPencilNetwork(n,g,options),pencilNetworkCounts(n,options))
    }
  }
})

test('detect shared-endpoint arc substitution, displaced tips and malformed faces',async()=>{
  const n=40,options={major:true,both:true,alternate:true,rotate:true}
  const g=await graph(n,options)
  checkPencilNetwork(n,g,options)
  for(const mutate of [
    h=>{h.sources[0].bulge=-h.sources[0].bulge},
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
    assert.throws(()=>checkPencilNetwork(n,copy,options))
  }
  // All parallel edges have the very same endpoints. Exchanging two
  // interior source labels preserves incidence, degree and Euler counts.
  const uncut=await graph(n,{cross:false})
  checkPencilNetwork(n,uncut,{cross:false})
  for(const e of uncut.edges){
    const u=e.uses[0]
    if(u.source===4)u.source=5
    else if(u.source===5)u.source=4
  }
  assert.throws(()=>checkPencilNetwork(n,uncut,{cross:false}))
  // Consistent edge reversal preserves source direction and topology.
  const v=structuredClone(g)
  const e=v.edges[0]
  ;[e.from,e.to]=[e.to,e.from]
  e.uses[0].reverse=!e.uses[0].reverse
  for(const walk of v.walks){
    walk.push(walk.shift())
    for(let i=0;i<walk.length;i++)if(walk[i]<2)walk[i]^=1
  }
  checkPencilNetwork(n,v,options)
})
