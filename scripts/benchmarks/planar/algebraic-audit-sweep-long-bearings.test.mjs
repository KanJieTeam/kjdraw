import assert from 'node:assert/strict'
import {test} from 'node:test'

const abs=x=>x<0n?-x:x
const negate=([x,y])=>[-x,-y]
const bits=x=>new BigUint64Array(Float64Array.of(x).buffer)[0]
const number=b=>new Float64Array(BigUint64Array.of(b).buffer)[0]

function dyadic(k) {
  // Binary64 has a 52-bit fraction. Subnormals share the exponent
  // of the smallest normal but have no implicit leading one.
  const raw=bits(Math.abs(k)),e=raw>>52n,hidden=1n<<52n
  const m=(raw%hidden)+(e?hidden:0n),shift=(e || 1n)-1075n
  const p=k<0?-m:m
  return shift<0n?[p,1n<<-shift]:[p<<shift,1n]
}

// For an oriented circle F=0 the forward tangent is J grad F.
// Divide by a positive factor only, retaining the direction of travel.
function tangent(fx,fy) {
  let a=abs(fx),b=abs(fy)
  while (b) [a,b]=[b,a%b]
  assert.ok(a>0n)
  return [-fy/a,fx/a]
}

function endpoints(chord,k,sign) {
  assert.ok(Array.isArray(chord) && chord.length===2 &&
    Number.isSafeInteger(chord[0]) && Number.isSafeInteger(chord[1]),'invalid bearing')
  assert.ok(Number.isFinite(k) && sign*k>0,'invalid turn')
  const [x,y]=chord.map(BigInt),[p,q]=dyadic(k)
  assert.ok(x || y,'zero chord')

  // In units of 1/(2q), put A at the origin. The signed sagitta
  // places the arc midpoint M to the right of AB for a positive turn.
  const mx=q*x+p*y,my=q*y-p*x,bx=2n*q*x,by=2n*q*y
  // Fit F(X,Y)=D(X²+Y²)+U X+V Y through A,M,B by cofactors.
  // D carries the orientation, also for a major arc or reversed path.
  const mm=mx*mx+my*my,bb=bx*bx+by*by
  const D=mx*by-my*bx,U=my*bb-by*mm,V=bx*mm-mx*bb
  assert.ok(D*BigInt(sign)>0n)
  return [tangent(U,V),tangent(U+2n*D*bx,V+2n*D*by)]
}

function trace(chords,bulges,n,sign=1) {
  assert.ok(Array.isArray(chords) && chords.length===n,'chord count')
  assert.ok(Array.isArray(bulges) && bulges.length===n,'bulge count')
  const rays=[],faults=[]
  for (const [i,d] of chords.entries()) {
    const [start,end]=endpoints(d,bulges[i],sign)
    if (i) {
      const [x,y]=rays.at(-1),[u,v]=start
      if (x!==u || y!==v) faults.push([i,x===-u && y===-v?'opposite':'split'])
    }
    rays.push(start,end)
  }
  return {rays,faults}
}

function verify({chords,bulges},n) {
  const forward=trace(chords,bulges,n)
  assert.deepEqual(forward.faults,[])
  const negative=bulges.map(k=>-k),mirror=([x,y])=>[x,-y]
  const reflected=trace(chords.map(mirror),negative,n,-1)
  assert.deepEqual(reflected.faults,[])
  assert.deepEqual(reflected.rays,forward.rays.map(mirror))
  const back=trace(chords.toReversed().map(negate),negative.toReversed(),n,-1)
  assert.deepEqual(back.faults,[])
  assert.deepEqual(back.rays,forward.rays.toReversed().map(negate))

  // Damage one arc at a time. Exactly the incident internal joins
  // must fail, including the single joins at the two free ends.
  for (const [i,d] of chords.entries()) {
    const joins=[i,i+1].filter(j=>j>0 && j<n)
    const flipped=chords.with(i,negate(d))
    assert.deepEqual(trace(flipped,bulges,n).faults,joins.map(j=>[j,'opposite']))
    // Change one coordinate by a unit, keeping the other nonzero.
    const [x,y]=d,tilted=chords.with(i,y?[x+(x>0?-1:1),y]:[x,1])
    const split=joins.map(j=>[j,'split'])
    assert.deepEqual(trace(tilted,bulges,n).faults,split)
    for (const step of [-1n,1n]) {
      const changed=bulges.with(i,number(bits(bulges[i])+step))
      assert.deepEqual(trace(chords,changed,n).faults,split)
    }
  }
  return forward.rays
}

for (const n of [9,10]) {
  test(`all length-${n} bearing plans have positive turns and exact directed joins`,async t=>{
    const {longBearingPlans}=await import('./algebraic-audit-sweep-long-bearings.mjs')
    let count=0
    for (const plan of longBearingPlans(n)) {
      count++
      try {
        verify(plan,n)
      } catch (error) {
        error.message+=' (candidate '+count+')'
        throw error
      }
    }
    assert.ok(count>0,'empty long bearing generator')
    t.diagnostic(`${count} plans, ${count*(n-1)} internal joins`)
  })

  test(`length-${n} detects a deflection below 2^-76 at an eastbound join`,()=>{
    // Tiny end arcs bracket alternating semicircles of different radii.
    // The first join is eastbound, each semicircle reverses that ray.
    const q=2**26,x=q*q-1,y=2*q,k=1/q,s=n%2?-1:1
    const middle=Array.from({length:n-2},(_,i)=>[0,(i%2?-1:1)*(i+1)])
    const chords=[[x,-y],...middle,[s*x,s*y]],bulges=[k,...middle.map(()=>1),k]
    const rays=verify({chords,bulges},n)
    assert.deepEqual(rays[1],[1n,0n])
    assert.deepEqual(rays.at(-2),[BigInt(s),0n])
    for (const step of [-1,1]) {
      const bad=trace(chords.with(0,[x+step,-y]),bulges,n)
      const [u,v]=bad.rays[1]
      assert.ok(v*BigInt(step)>0n && (abs(v)<<76n)<u)
      assert.deepEqual(bad.faults,[[1,'split']])
    }
  })
}

test('even subnormal positive turns split coincident chord bearings',()=>{
  for (const k of [2**-60,2**-500,Number.MIN_VALUE]) {
    assert.equal(1+2*k,1)
    assert.equal(1-2*k,1)
    const {faults}=trace([[1,1],[2,2]],[k,k],2)
    assert.deepEqual(faults,[[1,'split']])
  }
})

test('a minor arc and a major arc share a known eastbound tangent',()=>{
  const chords=[[63,-16],[-3,4]],bulges=[1/8,2]
  assert.deepEqual(verify({chords,bulges},2),[[3713n,-2016n],[1n,0n],[1n,0n],[-7n,-24n]])
})

test('incomplete, degenerate and wrongly oriented input is rejected',()=>{
  const chords=[[63,-16],[-3,4]],bulges=[1/8,2]
  assert.throws(()=>trace(chords.slice(1),bulges,2),/chord count/)
  assert.throws(()=>trace(chords,bulges.slice(1),2),/bulge count/)
  for (const k of [0,-1/8,NaN,Infinity])
    assert.throws(()=>trace(chords,[k,2],2),/invalid turn/)
  for (const d of [[0,0],[1],[1,.5],[2**53,0],[1,Infinity]])
    assert.throws(()=>trace([d,chords[1]],bulges,2),/zero chord|invalid bearing/)
})
