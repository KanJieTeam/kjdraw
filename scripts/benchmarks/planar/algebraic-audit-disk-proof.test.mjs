import assert from 'node:assert/strict'
import test from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'

const disk=(x,y,precision=120)=>({precision,cos:String(x),sin:String(y),radius:10})
const tip=(n,d,disk)=>({evidence:{turn:[String(n),String(d)],exact:false,bits:96,disk}})

// 15 degrees has coordinates (sqrt(6) +/- sqrt(2))/4. After flooring
// the roots and the quotients, each scaled coordinate error (true
// minus computed) is in (-1/4, 3/2).
function fifteen(bits) {
  const S=1n<<bits
  function root(k) {
    const n=k*S*S
    let a=3n*S
    while (a*a>n) a=(a+n/a)/2n
    return a
  }
  const a=root(6n),b=root(2n)
  return [(a+b)/4n,(a-b)/4n]
}

test('independent radical centers in all octants, including the precision cap',()=>{
  verifyDisks([])
  const [x,y]=fifteen(120n)
  const points=[[x,y],[y,x],[-y,x],[-x,y],[-x,-y],[-y,-x],[y,-x],[x,-y]]
  const angles=[1,5,7,11,13,17,19,23].map((n,i)=>tip(n,24,disk(...points[i])))
  angles[0].evidence.orderDisk=disk(...fifteen(24576n),24576)
  verifyDisks(angles)
  // Each coordinate individually misses by less than 10, yet the
  // diagonal displacement exceeds the disk radius. Reuse the same turn.
  verifyDisks([tip(1,24,disk(x+5n,y+5n))])
  assert.throws(()=>verifyDisks([tip(1,24,disk(x+9n,y+9n))]),/outside angular disk/)
})

test('recheck both generated centers after JSON, including a refined order disk',()=>{
  // The segment misses the short arc. Its intersection with the full
  // circle differs from the tip in x by about 3t^2/2, below 2^-120.
  const t=2**-80,arc={center:[0,0,0],radius:1,clockwise:false,startAngle:0,endAngle:t}
  const raw=[arc,[0,2*t,0,2,2*t]]
  const point=(x,y,w=1n)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
  const q=1n<<81n,d=1n<<79n
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,
    sources:[arc,{start:[0,2*t,0],end:[2,2*t,0],bulge:0}],
    points:[point(1,0),point(q*q-1n,2n*q,q*q+1n),point(0,1,d),point(2n*d,1,d)],
    angleBounds:[{source:0,start:0,end:1,bits:96,startExact:true,endExact:false}],
    edges:[{from:0,to:1,uses:[{source:0,half:1,reverse:false}]},
      {from:2,to:3,uses:[{source:1,reverse:false}]}],
    walks:[[0,1],[2,3]],faces:[{shell:null,holes:[0,1]}]}
  const {angles}=JSON.parse(JSON.stringify(auditNetwork(raw,graph)))
  assert.equal(angles[1].evidence.disk.precision,120)
  assert.equal(angles[1].evidence.orderDisk.precision,240)
  verifyDisks(angles)
  for (const key of ['disk','orderDisk']) for (const field of ['cos','sin']) {
    const copy=structuredClone(angles),center=copy[1].evidence[key]
    center[field]=String(BigInt(center[field])+21n)
    assert.throws(()=>verifyDisks(copy),new RegExp('outside angular '+key))
  }
  angles[1].evidence.turn=['5','24']
  assert.throws(()=>verifyDisks(angles),/outside angular disk/)
})

test('subnormal turns resolve opposite sides of the radius even at the seam',()=>{
  const S=1n<<120n,d=360n<<1074n
  for (const sign of [1n,-1n]) {
    const n=sign>0n?1n:d-1n
    verifyDisks([tip(n,d,disk(S,sign*10n))])
    assert.throws(()=>verifyDisks([tip(n,d,disk(S,-sign*10n))]),/outside angular disk/)
    // For any nonzero phase this squared distance exceeds 100 by
    // 2 S (S-10) (1-cos), even though the cosine rounds to 1.
    assert.throws(()=>verifyDisks([tip(n,d,disk(S-10n,0n))]),/outside angular disk/)
  }
})

test('reject missing or malformed disks and invalid turns before using the cache',()=>{
  const center=disk(...fifteen(120n))
  for (const bad of [undefined,null,{radius:11},{radius:9},{precision:0},
    {precision:24577},{precision:120.5},{sin:0},{cos:'0x1'}]) {
    const value=bad && {...center,...bad}
    assert.throws(()=>verifyDisks([tip(1,24,value)]),/invalid angular disk/)
    if (value!==undefined) {
      const row=tip(1,24,center)
      row.evidence.orderDisk=value
      assert.throws(()=>verifyDisks([row]),/invalid angular orderDisk/)
    }
  }
  for (const [n,d] of [[1,0],[-1,24],[24,24],['1.0',24]])
    assert.throws(()=>verifyDisks([tip(n,d,center)]),/invalid angular disk/)
})
