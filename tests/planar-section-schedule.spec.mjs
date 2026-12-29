// Private audit call with exact geometry. The second pass sees two hits
// per semicircle. Remove only the containing semicircle from its schedule,
// keeping the analytic drawing and the claimed (wrong) face unchanged.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {at,piece} from '../packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import {position} from '../packages/kjdraw-sdk/src/geometry/network-order.js'
import {checkEmbedding} from '../packages/kjdraw-sdk/src/geometry/network-embedding.js'

async function withoutUpperArc(){
  const file=new URL('../packages/kjdraw-sdk/src/geometry/network-embedding.js',import.meta.url)
  const id=file.href+'?omit-upper-arc'
  const raw=readFileSync(file,'utf8')
  // Leave the independent certificate untouched. Suppress the upper
  // semicircle in both the large sweep and the direct probe scan.
  let source=raw
  for(const needle of ['const l = rank(lo), r = rank(hi);','if (compare(bounds[2 * i], coord) >= 0']) {
    assert.equal(source.split(needle).length,2)
    source=source.replace(needle,'if (y && i === 1) continue; '+needle)
  }
  const hook=registerHooks({load(url,ctx,next){
    if(url===id)return {format:'module',shortCircuit:true,source}
    return next(url,ctx)
  }})
  try{return (await import(id)).checkEmbedding}finally{hook.deregister()}
}

test('complete-atom omission is rejected even when the wrong face fits the remaining hits',async()=>{
  const altered=await withoutUpperArc()
  for(const n of [1,8,9,17]){
    const v=[{x:-100n,y:0n},{x:100n,y:0n}],edges=[],wires=[],walks=[[0,2],[1,3]]
    function add(a,b,m){
      edges.push({a,b,source:piece(v[a],v[b],edges.length,m,1n)})
    }
    add(0,1,1n)
    add(1,0,1n)
    for(let j=0;j<n;j++){
      const a=v.length,y=BigInt(2*j+1),h=2*edges.length
      v.push({x:0n,y},{x:0n,y:y+1n})
      add(a,a+1,0n)
      wires.push(walks.length)
      walks.push([h,h+1])
    }
    const points=v.map(at)
    for(const wrong of [false,true]){
      const faces=[{shell:null,holes:wrong?[1,...wires]:[1]},{shell:0,holes:wrong?[]:wires}]
      const run=fn=>fn(points,edges,walks,faces,position)
      if(wrong)assert.throws(()=>run(checkEmbedding),e=>e.details?.reason==='incorrect face ownership')
      else assert.equal(run(checkEmbedding).sections,n+1)
      assert.throws(()=>run(altered),e=>e.details?.reason==='incomplete section schedule')
    }
  }
})
