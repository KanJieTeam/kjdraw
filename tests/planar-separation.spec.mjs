import test from 'node:test'
import assert from 'node:assert/strict'
import {between} from '../packages/kjdraw-sdk/src/geometry/arc-certificate.js'

// Integer square-root brackets by digit extraction, independent of the
// production Newton iteration. Make different representations of √2.
function binaryRoot(r,bits){
  let root=0n, rem=r
  for (let i=0;i<=bits;i++){
    const trial=4n*root+1n
    root*=2n
    if (rem>=trial){ rem-=trial; root++ }
    rem*=4n
  }
  const n=r<<(2n*BigInt(bits))
  assert.ok(root*root<n && (root+1n)**2n>n)
  return root
}

test('rational probes separate quadratic bounds beyond 16,384 bits in both signs',()=>{
  const bits=17002, w=1n<<BigInt(bits), a=binaryRoot(2n,bits)
  const root={a:0n,b:1n,r:2n,w:1n}
  const lower={a,b:0n,r:0n,w}, upper={...lower,a:a+1n}
  for (const sign of [1n,-1n]){
    const neg=p=>({...p,a:p.a*sign,b:p.b*sign})
    const probe=(l,h)=>sign===1n?between(l,h):between(neg(h),neg(l))
    const lo=probe(lower,root), hi=probe(root,upper)
    assert.ok(lo && hi && lo.d>0n && hi.d>0n)
    assert.ok(lo.x*sign*w>a*lo.d && lo.x**2n<2n*lo.d**2n)
    assert.ok(hi.x*sign*w<(a+1n)*hi.d && hi.x**2n>2n*hi.d**2n)
  }
  const b=binaryRoot(3n,bits)
  // √3+(a-b+2)/w lies strictly above √2, by less than 3/w.
  const probe=between(root,{a:a-b+2n,b:w,w,r:3n})
  assert.ok(probe && probe.x>0n && probe.x**2n>2n*probe.d**2n)
  const numerator=probe.x*w-(a-b+2n)*probe.d
  assert.ok(numerator>0n && numerator**2n<3n*(probe.d*w)**2n)
})

test('equal quadratic endpoints and reversed bounds have no probe',()=>{
  const a={a:3n,b:1n,r:2n,w:2n}
  assert.equal(between(a,{a:6n,b:1n,r:8n,w:4n}),undefined)
  assert.equal(between(a,{...a,a:2n}),undefined)
  // Two endpoints agree for one choice of conjugate signs only.
  const p=between({...a,b:-1n},a)
  assert.ok(p && (2n*p.x-3n*p.d)**2n<2n*p.d**2n)
})
