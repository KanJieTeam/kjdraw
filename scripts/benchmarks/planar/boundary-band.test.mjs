import assert from 'node:assert/strict'
import {test} from 'node:test'
import {coverage,measure} from './boundary-band.mjs'

const box=(x,y,w=8,h=8)=>[[x,y,0],[x+w,y,0],[x+w,y+h,0],[x,y+h,0]]
const disk=(x,y,r)=>[[x-r,y,1],[x+r,y,1]]

test('full line segments, including an exact distance equality',()=>{
  const src=[box(0,0)]
  const eps=2**-25
  assert.equal(coverage(src,[box(eps,0)],eps).status,'bounded')
  assert.equal(coverage(src,[box(eps*2,0)],eps).status,'unverified')
  assert.equal(coverage(src,[box(0,0)],Number.MIN_VALUE).status,'bounded')
})

test('native circular arcs, split supports and large translations',()=>{
  const x=99_000_000, eps=2**-25
  const c=disk(x,-x,5)
  const split=[[x,-x-5,1],[x,-x+5,1]]
  const proof=coverage([c],[split],eps)
  assert.equal(proof.status,'bounded')
  assert.ok(proof.depth>0)
  assert.equal(coverage([c],[disk(x,-x,5+eps/2)],eps).status,'bounded')
  assert.equal(coverage([c],[disk(x,-x,5+2*eps)],eps).status,'unverified')
  assert.equal(coverage([c],[[[x-5,-x,1],[x+5,-x,0.5]]],eps).status,'unverified')
})

test('segment support, sector and endpoint disks are all finite',()=>{
  const p=box(0,0), eps=1e-7
  assert.equal(coverage([p],[box(-8,0)],eps).status,'unverified')
  const north=[[-5,0,0],[5,0,1]],south=[[-5,0,1],[5,0,0]]
  assert.equal(coverage([north],[south],eps).status,'unverified')
  const tiny=box(-eps/4,-eps/4,eps/8,eps/8)
  assert.equal(coverage([p],[tiny],eps).status,'bounded')
  // One-sided distance cannot certify a complete or correct result.
  assert.equal(coverage([p,south],[p],eps).status,'bounded')
  assert.equal(coverage([p],[],eps).status,'unverified')
})

test('malformed inputs and mixed report identities are rejected',()=>{
  const p=box(0,0)
  for(const e of [0,-1,NaN,Infinity])assert.throws(()=>coverage([p],[p],e))
  for(const q of [null,[],[[0,0,0]],[[0,0,1],[0,0,1]],[[0,1,-1],[1,0,1]],
    [[0,1,2],[1,0,1]],[[0,1,NaN],[1,0,1]],[[1,1,1,1],[1,0,1]]]){
    assert.throws(()=>coverage([p],[q],1e-7))
  }
  const a={schema:'kjdraw.geometry.arrangement.v1',reports:[{name:'kjdraw',wasmSha256:'0'.repeat(64)}]}
  const b={schema:'kjdraw.exact-arrangement.v1',hashes:{'assets/kjcontour.wasm':'1'.repeat(64)}}
  assert.throws(()=>measure(a,b),/mixed WASM builds/)
  b.hashes['assets/kjcontour.wasm']='0'.repeat(64)
  assert.throws(()=>measure(a,b),/fixture hash mismatch/)
})
