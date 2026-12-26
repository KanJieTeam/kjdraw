import {halfAngleInterval as interval} from '../packages/kjdraw-sdk/src/geometry/angular-interval.js'
import assert from 'node:assert/strict'
import test from 'node:test'

const precisions=[96,192,384,768,1536,3072,6144]
const bounds=(p,q,bits)=>{
  const {lo,hi}=interval(p,q,bits)
  assert(0n<=lo&&lo<=hi&&hi<=1n<<BigInt(bits))
  assert(hi-lo<=4n)
  return {lo,hi}
}
test('exact endpoints and three angles with independent algebraic bounds',()=>{
  for(const bits of precisions){
    const s=1n<<BigInt(bits)
    assert.deepEqual(bounds(0n,1n,bits),{lo:0n,hi:0n})
    assert.deepEqual(bounds(7n,7n,bits),{lo:s,hi:s})
    // Increasing polynomials on [0,1] with the required unique roots.
    for(const [p,q,F] of [
      [1n,3n,x=>4n*s*x-x*x-s*s],        // tan(pi/12) = 2-sqrt(3)
      [1n,2n,x=>(x+s)**2n-2n*s*s],      // tan(pi/8) = sqrt(2)-1
      [2n,3n,x=>3n*x*x-s*s],            // tan(pi/6) = 1/sqrt(3)
    ]){
      const {lo,hi}=bounds(p,q,bits)
      assert(F(lo)<0n&&F(hi)>0n)
    }
  }
})

test('complementary angles, extreme rational inputs and precision refinement',()=>{
  for(const bits of precisions){
    const s=1n<<BigInt(bits),q=7n*(s<<120n)+17n
    for(const n of [1n,q/11n,q/2n,q-1n]){
      const a=bounds(n,q,bits),b=bounds(q-n,q,bits)
      // v=(1-u)/(1+u) on this whole domain.
      assert(b.lo*(s+a.lo)<=s*(s-a.lo))
      assert(b.hi*(s+a.hi)>=s*(s-a.hi))
      const c=bounds(31n*n,31n*q,bits)
      assert.deepEqual(a,c)
      if(bits>96){
        const d=bounds(n,q,bits/2),shift=BigInt(bits/2)
        assert(a.lo<=(d.hi<<shift)&&a.hi>=(d.lo<<shift))
      }
    }
    assert.equal(bounds(1n,q,bits).lo,0n)
    assert.equal(bounds(q-1n,q,bits).hi,s)
  }
})

test('bad domain and unsupported precisions fail explicitly',()=>{
  for(const args of [[1n,0n,96],[-1n,2n,96],[2n,1n,96],[0n,-1n,96],[1,2,96],
      [1n,2n,0],[1n,2n,6145],[1n,2n,96.5],[1n,2n,NaN]]){
    assert.throws(()=>interval(...args),RangeError)
  }
})
