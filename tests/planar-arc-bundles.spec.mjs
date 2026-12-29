import test from 'node:test'
import assert from 'node:assert/strict'
import { computeAlgebraicNetwork, computeAuditedAlgebraicNetwork } from '../packages/kjdraw-sdk/src/planar-contours.js'

const span=(x,y,h=0,reverse=false)=>{
  const a=[0,0,0],b=[x,y,0]
  return reverse?{start:b,end:a,bulge:-h}:{start:a,end:b,bulge:h}
}
const fan=n=>Array.from({length:n},(_,i)=>span(i+1,0,-.25-i/1024,!!(i%2)))
async function checked(input){
  const {network}=await computeAuditedAlgebraicNetwork(input)
  assert.deepEqual(await computeAlgebraicNetwork(input),network)
  return network
}
function sizes(g,v,e,f){
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[v,e,f])
}
function uses(g,id){
  return g.edges.filter(e=>e.uses.some(u=>u.source===id)).length
}

test('shared tip preserves a second crossing of minor and major fans',async()=>{
  for(const h of [.5,1.5]) {
    const curves=Array.from({length:96},(_,i)=>span(2*(i+1),0,h+i/1024,false))
    sizes(await checked(curves),97,96,1)
    const a=curves[15],b=curves[16]
    ;[a.bulge,b.bulge]=[b.bulge,a.bulge]
    const g=await checked(curves)
    sizes(g,98,98,2)
    for (let i=0;i<96;i++)assert.equal(uses(g,i),i===15||i===16?2:1)
  }
})

test('coincident tangent directions with distinct inverted intercepts stay separate',async()=>{
  const n=1024
  const curves=Array.from({length:129},(_,j)=>span(n*n-j*j,2*n*j,j/n,!!(j%2)))
  const g=await checked(curves)
  sizes(g,130,129,1)
  for(const edge of g.edges)assert.equal(edge.uses.length,1)
})

test('an inverted start inside another ray still splits that arc at a T junction',async()=>{
  const curves=[...fan(96),span(6,0,1),span(3,-3)]
  const g=await checked(curves)
  sizes(g,98,99,3)
  assert.equal(uses(g,96),2)
  assert.equal(uses(g,97),1)
})

test('overlapping rays and reversed copies retain all labelled cuts',async()=>{
  const curves=[...fan(96),span(128,0),span(132,0),span(132,0,0,true)]
  const g=await checked(curves)
  sizes(g,99,194,97)
  assert.deepEqual([96,97,98].map(i=>uses(g,i)),[97,98,98])
})

function trim(i,reverse=false){
  const x=(i+1)*2**-20
  return {center:[x,x*x,0],radius:1,startAngle:reverse?1:.5,endAngle:reverse ? .75 : 1,clockwise:reverse}
}
test('separated support chain retains cuts on overlapped trims of one circle',async()=>{
  const arcs=Array.from({length:80},(_,i)=>trim(i))
  arcs.push(trim(23,true))
  const g=await checked(arcs)
  sizes(g,161,81,1)
  assert.deepEqual([uses(g,23),uses(g,80)],[2,1])
})

test('a true crossing between two displaced native arcs survives subdivision',async()=>{
  const arcs=Array.from({length:64},(_,i)=>({...trim(i),endAngle:2.5}))
  const g=await checked(arcs)
  const pairs=64*63/2
  sizes(g,128+pairs,64+2*pairs,2-64+pairs)
  for(let i=0;i<64;i++)assert.equal(uses(g,i),64)
})
