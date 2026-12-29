import test from 'node:test'
import assert from 'node:assert/strict'
import { bindAtoms } from '../packages/kjdraw-sdk/src/geometry/network-atoms.js'
import { piece } from '../packages/kjdraw-sdk/src/geometry/arc-certificate.js'

const bad=reason=>e=>e.details?.code==='validation_failed' && e.details?.reason===reason
const a={x:-5n,y:0n},b={x:5n,y:0n}
const point=o=>({...o,u:0n,v:0n,r:0n,w:1n})
const points=[point(a),point({x:0n,y:5n}),point(b)]
const input=(bulge,reverse=false)=>({
  start:[reverse?5:-5,0],end:[reverse?-5:5,0],bulge
})
const row=(ring,bulge,reverse=false)=>{
  const {start,end}=input(bulge,reverse)
  return {...piece(reverse?b:a,reverse?a:b,ring,BigInt(bulge),1n),index:0,raw:[...start,bulge,...end]}
}
const atom=(source,a,b)=>({source,a,b,reverse:false})

test('a detached semicircle can preserve vertex and face counts while reversing the fan',()=>{
  const s=row(0,-1)
  const chain=bindAtoms([input(-1)],0,[s],[s],points)
  assert.throws(()=>chain.add(atom({...s,m:1n},0,2),0),bad('foreign atom source'))
  chain.add(atom(s,0,2),0)
  assert.throws(()=>chain.finish([atom({...s},0,2)]),bad('changed selected atom'))
  s.m=1n
  assert.throws(()=>chain.finish([atom(s,0,2)]),bad('source bulge'))
})

test('a representative must visit its own endpoints and every consecutive subinterval',()=>{
  const s=row(0,-1)
  const chain=bindAtoms([input(-1)],0,[s],[s],points)
  const l=atom(s,0,1),r=atom(s,1,2)
  assert.throws(()=>chain.add(r,0),bad('broken atom chain'))
  chain.add(l,0)
  assert.throws(()=>chain.add(l,1),bad('broken atom chain'))
  assert.throws(()=>chain.finish([l]),bad('incomplete atom chain'))
  chain.add(r,1)
  chain.finish([l,r])
  assert.throws(()=>chain.finish([r,l]),bad('changed selected atom'))
})

test('the non-selected occurrence is checked even after merging opposite traversals',()=>{
  const s=row(0,-1),t=row(1,1,true)
  const chain=bindAtoms([input(-1),input(1,true)],0,[s,t],[s,t],points)
  const l=atom(s,0,1),r=atom(s,1,2)
  chain.add(l,0)
  chain.add(r,1)
  chain.add(atom(t,2,1),1)
  assert.throws(()=>chain.add(atom({...t},1,0),0),bad('foreign atom source'))
  chain.add(atom(t,1,0),0)
  chain.finish([l,r])
})

test('sharing the two diameter vertices cannot merge complementary arcs',()=>{
  const s=row(0,-1),t=row(1,1)
  const chain=bindAtoms([input(-1),input(1)],0,[s,t],[s,t],points)
  chain.add(atom(s,0,2),0)
  assert.throws(()=>chain.add(atom(t,0,2),0),bad('different merged atom'))
})
