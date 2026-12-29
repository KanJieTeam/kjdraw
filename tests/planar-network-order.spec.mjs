import test from 'node:test'
import assert from 'node:assert/strict'
import {at,piece} from '../packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import {compare,covers,position,between} from '../packages/kjdraw-sdk/src/geometry/network-order.js'
import {computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const v=(a,b=0n,r=0n,w=1n)=>({a,b,r,w})
const p=(x,y)=>({x:BigInt(x),y:BigInt(y)})

test('order resolves dependent fields, exact cancellation and narrow open slabs',()=>{
  assert.ok(!compare(v(3n,-3n,8n),v(6n,-12n,2n,2n)))
  assert.ok(!compare(v(-2n,1n,49n),v(11n,-2n,9n)))
  const d=1n<<2048n
  const lo=v(-d,1n,d*d+1n),hi=v(d,-1n,d*d-1n)
  assert.equal(compare(lo,hi),-1)
  const q=between(lo,hi)
  assert.ok(q)
  const mid=v(q.x,0n,0n,q.d)
  assert.equal(compare(lo,mid),-1)
  assert.equal(compare(mid,hi),-1)
  assert.equal(between(hi,lo),undefined)
  assert.throws(()=>compare(v(0n),v(0n,0n,0n,0n)),e=>e.details?.code==='validation_failed')
  assert.throws(()=>compare(v(0n),v(0n,1n,-1n)),e=>e.details?.code==='validation_failed')
})

test('a major arc crosses both vertical poles in either direction',()=>{
  // Center (0,0), radius 5. The short excluded arc contains (5,0).
  for (const reverse of [false,true]) {
    const nodes=[p(4,3),p(0,5),p(-5,0),p(0,-5),p(4,-3)]
    if(reverse)nodes.reverse()
    const s=piece(nodes[0],nodes.at(-1),0,reverse?-3n:3n,1n)
    const seq=nodes.map(at)
    assert.ok(seq.every(q=>covers(s,q)))
    assert.equal(covers(s,at(p(5,0))),false)
    for(let i=1;i<seq.length;i++)
      assert.equal(compare(position(s,seq[i-1]),position(s,seq[i])),-1)
  }
})

test('descending vertical segments use directed closed intervals',()=>{
  const s=piece(p(7,2),p(7,-3),0,0n,1n)
  for (let y=-4;y<=3;y++) assert.equal(covers(s,at(p(7,y))),y>=-3&&y<=2)
  assert.equal(compare(position(s,at(p(7,1))),position(s,at(p(7,-1)))),-1)
})

test('opposite irrational heights determine the same nested faces on reversal',async()=>{
  for(const clockwise of [true,false]){
    const input=[9,5,1].map((radius,i)=>({center:[0,0,0],radius,clockwise:i===1?!clockwise:clockwise}))
    const {network:g}=await computeAuditedAlgebraicNetwork(input)
    assert.equal(g.faces.length,4)
    const radii=w=>[...new Set(g.walks[w].map(h=>input[g.edges[h>>1].uses[0].source].radius))]
    const faces=g.faces.map(f=>[f.shell===null?0:radii(f.shell)[0],...f.holes.flatMap(radii)])
    assert.deepEqual(faces.sort((a,b)=>a[0]-b[0]),[[0,9],[1],[5,1],[9,5]])
  }
})
