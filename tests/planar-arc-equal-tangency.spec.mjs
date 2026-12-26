import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

// Every trim box in one group overlaps every box in the other group.
// Only the closest pair of centers can be at or inside the sum of radii.
// Its (6n,8n) displacement puts the shared tip of the two disks at (3n,4n),
// strictly inside both quarter arcs. No auxiliary tangent line is involved.
test('equal-radius translation groups retain external tangency and both one-ulp neighbors',async t=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?16384:64
  const step=2**(Math.log2(n)-50) // 6n is inside the binade [4n,8n)
  const quarter=(x,y,a,b,clockwise)=>({center:[x,y,0],radius:5*n,
    startAngle:clockwise?b:a,endAngle:clockwise?a:b,clockwise})
  // Count pairs in real native event requests without changing the payload.
  let pairs=0
  const encode=TextEncoder.prototype.encode
  t.mock.method(TextEncoder.prototype,'encode',function(text){
    if (typeof text==='string' && text.includes('"pairs":[')) {
      const request=JSON.parse(text)
      if (Array.isArray(request.edges) && Array.isArray(request.pairs)) pairs+=request.pairs.length
    }
    return encode.call(this,text)
  })
  for (const k of [-1,0,1]) for (const reverse of [false,true]) {
    const rows=[]
    for (let i=0;i<n;i++) {
      const h=37*i%n
      rows.push(quarter(h?-h:0,0,0,Math.PI/2,!!(i%2)!==reverse),
        quarter(6*n+k*step,8*n+h,Math.PI,3*Math.PI/2,!!(i%2)===reverse))
    }
    if (reverse) rows.reverse()
    pairs=0
    const g=await computeAlgebraicNetwork(rows),hits=1-k
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
      [4*n+hits,2*n+2*hits,2*n-Number(!k),1+Number(k<0)])
    assert.equal(pairs,Number(k<=0))
    const uses=new Uint32Array(2*n),degree=new Uint32Array(g.points.length)
    for (const e of g.edges) {
      degree[e.from]++
      degree[e.to]++
      assert.equal(e.uses.length,1)
      uses[e.uses[0].source]++
    }
    assert.equal(degree.filter(d=>d===4).length,hits)
    for (const [i,count] of uses.entries()) assert.equal(count,1+((reverse?2*n-1-i:i)<2?hits:0))
    if (!k) {
      const p=g.points[degree.indexOf(4)]
      assert.equal(BigInt(p.r),0n)
      const scale=BigInt(p.w)<<BigInt(-g.exponent)
      assert.equal(BigInt(p.x),3n*BigInt(n)*scale)
      assert.equal(BigInt(p.y),4n*BigInt(n)*scale)
    }
    if (n===64) for (const verify of [checkNetwork,auditNetwork]) verify(rows,structuredClone(g))
  }
})
