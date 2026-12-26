import test from 'node:test'
import assert from 'node:assert/strict'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {replayRecord} from './algebraic-audit-replay.mjs'
import {suites} from './algebraic-audit-suites.mjs'

const point=(x,y,w=1n,u=0n,v=0n,r=0n)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})

// A valid, deliberately coarser 96-bit proxy instead of the adaptive
// precision chosen by the SDK. Both signs of sin(t) round to zero at
// the proof's initial scale, as does the offset of the segment.
function record(sign) {
  const t=sign*2**-130,q=1n<<131n,D=1n<<129n,s=BigInt(sign)
  const arc={center:[0,0,0],radius:1,clockwise:sign<0,startAngle:0,endAngle:t}
  const raw=[arc,[0,2*t,0,2,2*t]]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,
    sources:[arc,{start:[0,2*t,0],end:[2,2*t,0],bulge:0}],
    points:[point(1,0),point(q*q-1n,2n*q*s,q*q+1n),point(0,s,D),point(2n*D,s,D)],
    angleBounds:[{source:0,start:0,end:1,bits:96,startExact:true,endExact:false}],
    edges:[{from:0,to:1,uses:[{source:0,half:1,reverse:false}]},
      {from:2,to:3,uses:[{source:1,reverse:false}]}],
    walks:[[0,1],[2,3]],faces:[{shell:null,holes:[0,1]}]}
  return JSON.parse(JSON.stringify({raw,graph,evidence:auditNetwork(raw,graph)}))
}

test('removing the finer disk leaves a valid displacement but no order proof',()=>{
  for (const sign of [-1,1]) {
    const row=record(sign),{raw,graph,evidence}=row
    const tip=evidence.angles[1].evidence
    assert.equal(tip.disk.precision,120)
    assert.equal(tip.orderDisk.precision,480)
    replayRecord(row)
    assert.deepEqual(verifyOrder(raw,graph,evidence),{supports:1,adjacent:0,againstCuts:1})
    delete tip.orderDisk
    verifyDisks(evidence.angles)
    verifyDisplacement(raw,graph,evidence)
    assert.throws(()=>verifyOrder(raw,graph,evidence),/inconclusive: insufficient disk/)
    assert.throws(()=>replayRecord(row),/evidence mismatch/)
  }
})

test('zero and negative conjugate norms still represent the same valid tip',()=>{
  for (const sign of [-1,1]) {
    const row=record(sign),q=1n<<131n,s=BigInt(sign)
    // Set u so that Rw+X-u sqrt(4) is zero or negative. The positive
    // embedding of Rw+X+u sqrt(4) is always 2q².
    for (const u of [q*q/2n,q*q]) {
      row.graph.points[1]=point(q*q-1n-2n*u,0n,q*q+1n,u,s*q,4n)
      replayRecord(row)
    }
  }
})

test('fifth and tenth cuts bracket the phase independently on both halves',()=>{
  let count=0
  for (const {id,raw} of suites.isolation[0]()) {
    if (!id.startsWith('fifth/')) continue
    const [a,[x,,,,end]]=raw,sgn=Math.sign(end)
    const D=1n<<52n,X=BigInt(x*2**52)
    // Recover the half-angle by bisection using the exact radical
    // cosine. The segment lies immediately to its left. No trigonometry.
    const j=Math.abs(a.endAngleDegrees)/36
    const hiSide=j<=2?1n:-1n,parity=j%2?1n:-1n
    const below=(p,w)=>{
      const z=4n*p-parity*w
      return hiSide>0n ? z<0n || z*z<5n*w*w : z<0n && z*z>5n*w*w
    }
    assert.ok(below(X,D) && !below(X+1n,D))
    const Q=1n<<128n
    let lo=0n,hi=4n*Q
    while (hi-lo>1n) {
      const m=(hi+lo)/2n
      if (below(Q*Q-m*m,Q*Q+m*m)) hi=m
      else lo=m
    }
    const tip=point(Q*Q-lo*lo,2n*Q*lo*BigInt(sgn),Q*Q+lo*lo)
    const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,
      sources:[a,{start:[x,0,0],end:[x,end,0],bulge:0}],
      points:[point(1,0),tip,point(X,0,D),point(X,BigInt(end)*D,D)],
      angleBounds:[{source:0,start:0,end:1,bits:96,startExact:true,endExact:false}],
      edges:[{from:0,to:1,uses:[{source:0,half:1,reverse:false}]},
        {from:2,to:3,uses:[{source:1,reverse:false}]}],
      walks:[[0,1],[2,3]],faces:[{shell:null,holes:[0,1]}]}
    const evidence=auditNetwork(raw,graph)
    replayRecord(JSON.parse(JSON.stringify({raw,graph,evidence})))
    assert.equal(verifyOrder(raw,graph,evidence).againstCuts,1)
    count++
  }
  assert.equal(count,8)
})
