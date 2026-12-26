import assert from 'node:assert/strict'
import {test} from 'node:test'
import {decideSweepDrift} from './algebraic-audit-sweep-sign.mjs'

// Leave a stationary segment in front of the moving edge.
const graph={points:[0,1,2,3],edges:[{from:0,to:1},{from:2,to:3}]}
function arc(h,k,x=0,y=0) {
  return {points:[[0,10],[1,10],[x-h,y],[x+h,y]],bulges:[0,k]}
}

function check(before,after,n,exponent,expected) {
  const extra={mantissa:String(n),exponent}
  assert.equal(decideSweepDrift(graph,before,after,extra).status,expected,
    `bound ${n} * 2^${exponent}`)
}

function contact(before,after,peak) {
  const ticks=BigInt(peak)<<96n
  check(before,after,ticks-1n,-96,'violated')
  check(before,after,peak,0,'certified')
  check(before,after,ticks+1n,-96,'certified')
}

// For t=2u-1 the centered arc is h(t-ik)/(1-ikt) in complex form.
// Subtract the fractions for (h,k)=(1,K) and (2,K/2). With x=(Kt)^2
// and A=K^2-2 this gives K^2 drift^2 = (A^2 x + 9 x^2) / ((1+x)(4+x)).
test('the depth-16 grid misses both violating flanks at bulge 2^1023',()=>{
  const k=2**1023,K=1n<<1023n
  // Both midpoints coincide. Elsewhere the modulus is <= h/|t|, so
  // every depth-16 sample has drift <= 3*2^15. At t=+/-1/K, x=1.
  assert.ok((K*K-2n)**2n+9n>10n*K*K*(1n<<200n))
  check(arc(1,k),arc(2,k/2),1,100,'violated')
})

test('adjacent 2^-128 bounds straddle the maximum of two hidden peaks',()=>{
  const k=2**128,K=1n<<128n
  const before=arc(1,k),after=arc(2,k/2)
  // The denominator is 9x+(x-2)^2 and exceeds x^2. Thus the maximum
  // of K^2 drift^2 lies between A^2/9+2 (at x=2) and A^2/9+9.
  const a=K*K-2n,lower=a/3n
  assert.ok(9n*lower**2n<a*a+18n)
  assert.ok(a*a+81n<9n*(lower+1n)**2n)
  check(before,after,lower,-128,'violated')
  check(before,after,lower+1n,-128,'certified')
})

// Write P(z)=(2z,z^2-1)/(1+z^2), a unit vector. For a common bulge
// k>0, increasing the half-chord by H adds a circle of radius
// R=H(k+1/k)/2 with center shifted by (0,R-Hk) from the new midpoint
// displacement. The drift vector is C+R P(kt), t=2u-1. The triangle
// bound |C|+R is attained exactly when P(kt) points along C.
for (const s of [-1,1]) {
  test(`non-dyadic semicircle contacts and bound perturbations on side ${s}`,()=>{
    for (const [p,q] of [[s,3],[2*s,5]]) {
      // C=R P(p/q) gives equality only at u=(q+p)/(2q).
      const peak=p*p+q*q
      contact(arc(1,1),arc(1+peak/2,1,p*q,(p*p-q*q)/2),peak)
    }
  })

  test(`one binary64 step of the center breaks semicircle contact on side ${s}`,()=>{
    // C=(3s,-4), R=5. Moving up decreases |C|. Moving down increases
    // the distance already at the original farthest point (6s,-8).
    const before=arc(1,1)
    check(before,arc(6,1,3*s,-4+2**-51),10,0,'certified')
    check(before,arc(6,1,3*s,-4-2**-50),10,0,'violated')
  })

  test(`major arc flank contact and bound perturbations on side ${s}`,()=>{
    // H=2k gives R=k^2+1 and C=(3s,0). The pole kt=s is at the last
    // depth-16 split for k=32768 and off every dyadic grid for 3*2^23.
    for (const k of [32768,3*2**23]) {
      contact(arc(2,k),arc(2+2*k,k,3*s,k*k-1),k*k+4)
    }
  })
}
