import assert from 'node:assert/strict'
import {test} from 'node:test'

// A simple smooth CCW ring turns once. The three positive quarter
// angles atan(a), atan(b), atan(c) add to pi/2 iff ab+bc+ca=1.
// Indeed the cosine has numerator 1-ab-bc-ca and the sum is in
// (0,3pi/2). No bound on the chord lengths or arc radii is needed.
const unit=2**52
const quarter=0.41421356237309503
const short=[quarter-2**-54,quarter,quarter+2**-54]
const long=[1-2**-53,1,1+2**-52]

function ratio(x) {
  assert.ok(Number.isFinite(x) && x>0)
  let q=1n
  while (!Number.isInteger(x)) {
    q*=2n
    x*=2
  }
  return [BigInt(x),q]
}

test('fixing any two one-step bulges rules out even a positive dyadic third',()=>{
  // Check the two rounding midpoints without rounding sqrt(2) first.
  const Q=1n<<54n,P=BigInt(quarter*2**54)
  assert.ok((2n*(Q+P)-1n)**2n<8n*Q*Q)
  assert.ok((2n*(Q+P)+1n)**2n>8n*Q*Q)
  assert.deepEqual(short.map(k=>BigInt(k*2**54)),[P-1n,P,P+1n])
  assert.deepEqual(long.map(k=>BigInt(k*2**54)),[Q-2n,Q,Q+4n])
  for (const a of short) for (const b of [...short,...long]) {
    const [p,q]=ratio(a),[r,s]=ratio(b)
    // c=(1-ab)/(a+b). Its denominator has an uncancelled odd factor.
    const n=q*s-p*r,d=p*s+q*r
    assert.ok(n>0n)
    assert.notEqual(n%(d/(d&-d)),0n)
  }
})

// Exact divisibility evidence for the five constants p²+q² below.
// Each row gives a base and all prime factors of n-1 with multiplicity.
// Verify by integer arithmetic alone. If the first positive power of
// the base giving remainder 1 is n-1, the preceding n-1 powers (from
// power zero) have distinct nonzero remainders, each with an inverse.
// They exhaust 1..n-1, so no proper divisor >1 of n can exist.
const evidence=new Map([
  [1783313719155573351983468773n,[5n,2n,2n,3n,19n,9478627n,825177676028938187n]],
  [825177676028938187n,[2n,2n,251n,472711n,3477347113n]],
  [244271032694816969115613n,[2n,2n,2n,3n,3n,3n,13n,173982217019100405353n]],
  [173982217019100405353n,[3n,2n,2n,2n,373n,2171899n,26845185947n]],
  [259520228657208738409592023537n,[5n,2n,2n,2n,2n,3n,461n,44207n,709777n,373780023258583n]],
  [373780023258583n,[3n,2n,3n,3n,1231n,2833n,5954413n]],
  [37866809061660057264219253397n,[3n,2n,2n,19n,107n,353n,91813n,143675413657196977n]],
  [143675413657196977n,[5n,2n,2n,2n,2n,3n,3n,547n,1103n,1653701519n]]
])
const product=factors=>factors.reduce((a,b)=>a*b,1n)

function checkPrime(n) {
  assert.ok(n>=2n)
  if (!evidence.has(n)) {
    assert.ok(n<150000000000n)
    for (let d=2n;d*d<=n;d++) assert.notEqual(n%d,0n)
    return
  }
  const [base,...factors]=evidence.get(n)
  assert.equal(product(factors),n-1n)
  function remainder(k) {
    let r=1n,b=base
    for (;k;k>>=1n) {
      if (k&1n) r=r*b%n
      b=b*b%n
    }
    return r
  }
  assert.equal(remainder(n-1n),1n)
  // The first return divides n-1 by division with remainder. Any
  // smaller return would divide (n-1)/f for some prime factor f.
  for (const f of new Set(factors)) {
    checkPrime(f)
    assert.notEqual(remainder((n-1n)/f),1n)
  }
}

// For a=p/q in lowest terms with q even, N=p²+q² is odd.
// (p+qb)(p+qc)=N. Each positive dyadic factor is an odd integer
// times a power of two. The powers cancel, so up to swapping b,c
// the factors are d*s and e/s, de=N and s=1,2,4,... .
function completions(a,factors) {
  const [p,q]=ratio(a),N=p*p+q*q
  assert.equal(q%2n,0n)
  assert.equal(product(factors),N)
  let divisors=[1n]
  for (const f of factors) {
    checkPrime(f)
    divisors=divisors.concat(divisors.map(d=>d*f))
  }
  const found=[]
  for (const d of new Set(divisors)) {
    const e=N/d
    // Only s=1 admits a swap without inverting s. Remove all
    // trailing zeros before testing the 53 significant bits.
    for (let s=1n;p*s<e;s*=2n) {
      if (s===1n && d>e) continue
      const u=d*s-p,v=e-p*s
      if (u<=0n || u/(u&-u)>=2n**53n || v/(v&-v)>=2n**53n) continue
      const b=Number(u)/Number(q),c=Number(v)/Number(q*s)
      const [r,t]=ratio(b),[m,l]=ratio(c)
      assert.equal(r*q,u*t)
      assert.equal(m*q*s,v*l)
      assert.equal(p*r*l+p*m*t+q*r*m,q*t*l)
      found.push([b,c])
    }
  }
  return found
}

test('only the upper neighbor of the semicircle admits two positive binary64 companions',()=>{
  // For a=1 both b,c must be <1. Write b=r/s,c=t/u in lowest
  // terms. Then ru+ts+rt=su is impossible (odd versus even).
  assert.deepEqual(ratio(long[1]),[1n,1n])
  assert.deepEqual(completions(short[0],[17n,12541n,1783313719155573351983468773n]),[])
  assert.deepEqual(completions(short[1],[241n,457n,3533n,244271032694816969115613n]),[])
  assert.deepEqual(completions(short[2],[5n,293n,259520228657208738409592023537n]),[])
  assert.deepEqual(completions(long[0],[5n,857n,37866809061660057264219253397n]),[])
  const pairs=completions(long[2],[5n,5n,29n,421n,1321n,14449n,47392381n,146919792181n])
  assert.equal(pairs.length,10)
  assert.equal(new Set(pairs.map(([b,c])=>[Math.min(b,c),Math.max(b,c)].join())).size,10)
  assert.ok(pairs.some(([b,c])=>b===1-1/unit && c===2**-105))
})

test('one pair closes on one circle with three exact binary64 vertices',()=>{
  // a=1+h, b=1-h, c=h²/2. Floating ab loses the deficit h².
  const a=long[2],b=1-1/unit,c=2**-105
  assert.equal(a*b,1)
  const D=BigInt(unit)
  // Both adjacent choices of c also appear to close in floating
  // arithmetic. The exact residual changes sign across the witness.
  for (const k of [c-2**-158,c,c+2**-157]) {
    assert.equal(a*b+(a+b)*k,1)
    const [p,q]=ratio(k)
    const residual=((D+1n)*(D-1n)-D*D)*q+2n*p*D*D
    assert.equal(Math.sign(Number(residual)),Math.sign(k-c))
  }
  // Put the short chord along +x. Translate both its ends so the
  // far vertex also fits in 53 bits. Work in units of 2^-53.
  const points=[[-(2**-53),1],[1-2**-53,1],[-unit+0.5,unit**2]]
    .map(pair=>pair.map(t=>BigInt(t*2**53)))
  const [[x,y],[u,v],[w,z]]=points
  assert.ok((u-x)*(z-y)>(v-y)*(w-x))
  // The signed center offset along the left chord normal is
  // (1-k²)/(4k) times chord length, negative for the major arc.
  // Equal centers at shared tips imply equal radii and directed
  // tangents. CCW cyclic vertex order makes this a simple circle.
  const centers=[c,a,b].map((k,i)=>{
    const [p,q]=ratio(k),[x,y]=points[i],[u,v]=points[(i+1)%3]
    const m=2n*p*q,n=q*q-p*p
    return [m*(x+u)-n*(v-y),m*(y+v)+n*(u-x),2n*m]
  })
  const [X,Y,W]=centers[0]
  for (const [r,s,t] of centers.slice(1)) {
    assert.equal(r*W,X*t)
    assert.equal(s*W,Y*t)
  }
})
