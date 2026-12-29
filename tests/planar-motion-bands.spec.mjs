import assert from 'node:assert/strict'
import test from 'node:test'
import * as module from 'node:module'
import {readFileSync} from 'node:fs'

// Expose the internal traversal in a separate module. Only lower the
// counters, so the two budget exits can be tested on six half-circles.
async function traversal(visits,remaining){
  const url=new URL('../packages/kjdraw-sdk/src/geometry/contact-recovery.js',import.meta.url)
  const js=readFileSync(url,'utf8'),start=js.indexOf('function motionPairs(')
  assert.ok(start>0)
  const tail=js.slice(start)
  const limited=tail.replace('let visits = 4194304, remaining = 131072;',
    'let visits = '+visits+', remaining = '+remaining+';')
  assert.notEqual(limited,tail)
  const source=js.slice(0,start)+limited+'\nexport {motionPairs,bandOrder}\n'
  url.search='?bands='+visits+'-'+remaining
  const hook=module.registerHooks({load(id,ctx,next){
    if(id===url.href)return {format:'module',shortCircuit:true,source}
    return next(id,ctx)
  }})
  try{return await import(url)}finally{hook.deregister()}
}

test('closed vertical bands keep tangencies, bridges and horizontal ties',
  {skip:!module.registerHooks},async()=>{
    const {bandOrder}=await traversal(100,100)
    const ids=Object.freeze([1,3,0,4,2])
    const boxes=[[4n,6n],[10n,11n],[6n,9n],[0n,4n],[10n,10n]].map(([low,high])=>({low,high}))
    assert.deepEqual(bandOrder(ids,boxes),[3,0,2,1,4])
    boxes[2].high=10n
    assert.equal(bandOrder(ids,boxes),undefined)
  })

test('visit overflow restarts a full traversal while pair overflow returns no rows',
  {skip:!module.registerHooks},async()=>{
    const halves=[],boxes=[],scale=1n<<96n
    for(const x of [0n,2n,4n])for(const y of [0n,4n]){
      const left=x-1n,right=x+1n
      const source={a:{x:right,y},b:{x:left,y},dx:-2n,m:1n,n:1n}
      const tip={a:left,b:0n,r:0n,w:1n}
      const owner={motionBounds:()=>({low:tip,high:tip,axis:0})}
      halves.push({source,owner,tips:new Set([tip])})
      boxes.push({left:left*scale,right:right*scale,low:y*scale,high:(y+1n)*scale})
    }
    const expected=[[],[],[0],[1],[2],[3]]
    const {motionPairs}=await traversal(34,4)
    assert.deepEqual(motionPairs(halves,boxes,true,true),expected)
    assert.deepEqual(motionPairs(halves,boxes,true),expected)
    assert.equal((await traversal(33,4)).motionPairs(halves,boxes,true),undefined)
    assert.equal((await traversal(100,3)).motionPairs(halves,boxes,true),undefined)
  })
