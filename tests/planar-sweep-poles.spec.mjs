import assert from 'node:assert/strict'
import test from 'node:test'
import * as module from 'node:module'
import {readFileSync} from 'node:fs'

async function helpers() {
  const url=new URL('../packages/kjdraw-sdk/src/geometry/algebraic-boundary.js',import.meta.url)
  const source=readFileSync(url,'utf8')+'\nexport {sweepPoles,safePoles,sharedPoles}\n'
  url.search='?test-pole-guards'
  const hook=module.registerHooks({load(id,ctx,next){
    if(id===url.href)return {format:'module',shortCircuit:true,source}
    return next(id,ctx)
  }})
  try{return await import(url)}finally{hook.deregister()}
}

const val=(a,w=1n)=>({a,w,r:0n,b:0n})
const circle=(x,y,r,owner={occupied:true,motionBounds:t=>t.window})=>({
  a:{x:x-r,y},b:{x:x+r,y},dx:2n*r,trim:{owner}
})
const tree={children:[{id:0},{id:1}]}

test('a tangent subtree requires the full directed pole and a unique owner',
  {skip:!module.registerHooks},async()=>{
    const {sweepPoles,sharedPoles,safePoles}=await helpers()
    const x=2n**550n
    const a=circle(x,0n,10n),b=circle(x+4n,0n,6n)
    const east=sweepPoles(tree,[a,b]).get(tree)
    assert.equal(east.mask,2)
    assert.equal(sharedPoles(safePoles(circle(x-1n,0n,11n),[]),east),2)
    assert.equal(sharedPoles(safePoles(circle(x-1n,1n,11n),[]),east),0)
    assert.equal(sweepPoles(tree,[a,circle(x,4n,6n)]).get(tree).mask,8)
    assert.equal(sweepPoles(tree,[a,circle(x,-4n,6n)]).get(tree).mask,4)
    assert.equal(sweepPoles(tree,[a,circle(x-4n,0n,6n)]).get(tree).mask,1)
    assert.equal(sweepPoles(tree,[a,{...b,trim:undefined}]).has(tree),false)
    assert.equal(sweepPoles(tree,[a,b,circle(x,0n,10n)]).size,0)
    assert.equal(sweepPoles(tree,[a,b,circle(x,0n,10n,a.trim.owner)]).get(tree).mask,2)
    assert.equal(sweepPoles(tree,[a,b,circle(2n,0n,3n,{occupied:false})]).size,0)
  })

test('all moving windows participate, including equality and overlapping intervals',
  {skip:!module.registerHooks},async()=>{
    const {safePoles}=await helpers()
    const a=circle(3n,-8n,5n)
    const interval=(low,high)=>({window:{low,high}})
    const ends=[interval(val(-4n,2n),val(-1n)),interval(val(7n),val(24n,3n))]
    assert.equal(safePoles(a,[{}]).mask,15)
    assert.equal(safePoles(a,ends).mask,12)
    assert.equal(safePoles(a,[interval(val(0n),val(6n,2n)),interval(val(1n),val(2n)),...ends]).mask,0)
    assert.equal(safePoles(a,[interval(val(6n,2n),val(4n))]).mask,3)
    assert.equal(safePoles(a,[interval(val(5n,2n),{a:0n,b:1n,r:8n,w:1n})]).mask,15)
  })
