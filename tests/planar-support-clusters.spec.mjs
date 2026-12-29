import assert from 'node:assert/strict'
import test from 'node:test'
import * as module from 'node:module'
import {readFileSync} from 'node:fs'
import {piece,compare} from '../packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import {RefineAngle} from '../packages/kjdraw-sdk/src/geometry/angular-cuts.js'

async function helpers(){
  const url=new URL('../packages/kjdraw-sdk/src/geometry/algebraic-boundary.js',import.meta.url)
  const source=readFileSync(url,'utf8')+'\nexport {clearedClusters}\n'
  url.search='?test-support-clusters'
  const hook=module.registerHooks({load(id,ctx,next){
    if(id===url.href)return {format:'module',shortCircuit:true,source}
    return next(id,ctx)
  }})
  try{return await import(url)}finally{hook.deregister()}
}

const half=(x,y,r)=>piece({x:x-r,y},{x:x+r,y},0,1n,1n)
const stack=y=>Array.from({length:32},(_,i)=>{
  const r=BigInt(i+1)
  return half(-r,y,r)
})

test('whole-circle projection gaps separate interleaved families and retain boundary contacts',
  {skip:!module.registerHooks},async()=>{
    const {clearedClusters}=await helpers()
    const a=stack(0n),b=stack(65n),input=Object.freeze(a.flatMap((s,i)=>[b[i],s]))
    assert.equal(clearedClusters(input,()=>{}).size,64)
    assert.equal(clearedClusters([...a,...stack(64n)],()=>{}).size,0)
    // The last support touches the x projection at zero. Its y interval
    // overlaps the first stack. Neither projection can exclude it.
    const extra=half(1n,1n,1n)
    assert.deepEqual(clearedClusters([...input,extra],()=>{}),new Set(b))
    assert.deepEqual(clearedClusters([...input,half(2n,1n,1n)],()=>{}),new Set(input))
    assert.equal(clearedClusters([...a.slice(0,31),...b.slice(0,31)],()=>{}).size,0)
  })

test('both common roots are probed and only the uncertain half falls back',
  {skip:!module.registerHooks},async()=>{
    const {clearedClusters}=await helpers()
    // r² - cy² = 4 * 2^64. The two contacts lie on every lower half.
    const family=Array.from({length:32},(_,i)=>{
      const a=1n<<BigInt(i),b=1n<<BigInt(64-i)
      return half(0n,b-a,b+a)
    })
    const far=half(1n<<70n,0n,1n),rows=[far,...family]
    const hits=new Map()
    const accepted=clearedClusters(rows,(s,p)=>{
      const xs=hits.get(s)??[]
      hits.set(s,xs)
      const x={a:p.x,b:p.u,r:p.r,w:p.w}
      const expected=1n<<33n
      const sign=compare(x,{a:0n,b:0n,r:0n,w:1n})
      const delta=BigInt(sign)*expected*p.w-p.x
      assert.equal(delta*delta,p.u*p.u*p.r)
      if(delta)assert.equal(delta<0n,p.u<0n)
      xs.push(sign)
      if(s===family[7]&&xs.length===2)throw new RefineAngle(0,96)
    })
    assert.deepEqual(accepted,new Set(family.filter((_,i)=>i!==7)))
    for(const s of family)assert.deepEqual(hits.get(s).sort(),[-1,1])
    assert.throws(()=>clearedClusters(rows,()=>{throw Error('unexpected')}),/unexpected/)
  })
