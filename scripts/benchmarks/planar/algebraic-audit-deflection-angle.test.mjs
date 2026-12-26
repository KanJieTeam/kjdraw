import assert from 'node:assert/strict'
import {test} from 'node:test'
import {boundDeflection} from './algebraic-audit-deflection-angle.mjs'
import {verifyDeflection} from './algebraic-audit-deflection-angle-proof.mjs'

const zero={lo:'0',hi:'0',exponent:0}
const interval=(lo,hi,exponent=-68)=>({lo:String(lo),hi:String(hi),exponent})
const ticks=1n<<68n, high=1n<<16383n, max=2n*high-1n

// In units of 2^-68, pi is in (piTicks+.193, piTicks+.194) and
// 2 atan(1/2) is in (doubleTicks+.993, doubleTicks+.994). These rational
// brackets follow from 48 and 49 terms of the alternating atan series
// with pi = 16 atan(1/5) - 4 atan(1/239).
const piTicks=927234490633871723825n, doubleTicks=273689241076007154774n
const right=piTicks/2n, diagonal=piTicks/4n

// Each nonzero reference is strictly between floor and floor+1 ticks.
// Check both guard ticks independently of the verifier's acceptance.
function check(cross,dot,exponent,floor) {
  const bound=boundDeflection(cross,dot)
  const {lo,hi}=bound
  assert.deepEqual(bound,{lo,hi,exponent})
  assert.match(lo,/^[1-9][0-9]*$/)
  assert.match(hi,/^[1-9][0-9]*$/)
  assert.ok(BigInt(lo)<=floor-1n,'missing lower guard tick')
  assert.ok(BigInt(hi)>=floor+2n,'missing upper guard tick')
  assert.ok(BigInt(hi)-BigInt(lo)<=6n,'interval wider than six ticks')
  verifyDeflection(cross,dot,JSON.parse(JSON.stringify(bound)))
}

test('parallel, antiparallel, perpendicular and diagonal directions at both sizes',()=>{
  for (const k of [1n,max]) {
    const bound=boundDeflection(0n,k)
    assert.deepEqual(bound,zero)
    verifyDeflection(0n,k,bound)
    check(0n,-k,-68,piTicks)
    check(k,0n,-68,right)
    check(k,k,-68,diagonal)
    check(k,-k,-68,3n*piTicks/4n)
  }
})

test('double-angle and complement identities distinguish acute and obtuse slopes',()=>{
  // For a = atan(1/2), tan(2a) = 4/3 and tan(pi/4-a) = 1/3.
  for (const k of [1n,(1n<<16381n)+7n]) {
    check(k,2n*k,-69,doubleTicks)
    check(4n*k,3n*k,-68,doubleTicks)
    check(4n*k,-3n*k,-68,piTicks-doubleTicks-1n)
    check(k,3n*k,-70,piTicks-2n*doubleTicks-2n)
    check(3n*k,4n*k,-69,piTicks-2n*doubleTicks-2n)
  }
})

test('both sides of a right angle and the approach to pi retain the dot sign',()=>{
  // 0 < x - atan(x) < x^3/3. At x = 2^-60 the offset is just
  // under 256 ticks. At x = 2^-16383 it is below .001 tick.
  for (const [q,offset] of [[1n<<60n,256n],[high,0n]]) {
    check(q,1n,-68,right-offset)
    check(q,-1n,-68,right+offset)
    check(1n,-q,-68,piTicks-offset)
  }
})

test('one-unit changes in 16384-bit ratios select the exact binary scale',()=>{
  // Each perturbation moves the angle by less than .001 tick on either grid.
  check(high-1n,high,-69,right)
  check(high+1n,high,-68,diagonal)
  check(high-1n,max,-70,2n*doubleTicks+1n)
  check(high,max,-69,doubleTicks)
})

test('tiny angles retain the cubic correction and the smallest allowed scale',()=>{
  // At x = 2^-32 the first correction costs 16/3 ticks and the next
  // term restores less than .001 tick. At x = 1/high the loss is in (0,1).
  check(1n,1n<<32n,-100,ticks-6n)
  check(1n,high,-16451,ticks-1n)
  check(1n,high+1n,-16452,2n*ticks-1n)
  // For q = 2^k-1, 1/q - 1/(3q^3) > 2^-k, just above the tick.
  check(1n,high-1n,-16451,ticks)
  check(1n,max,-16452,ticks)
})

test('independent pi brackets accept different widths and reject equivalent wrong scales',()=>{
  const verify=bound=>verifyDeflection(0n,-1n,bound)
  const f=piTicks
  verify(interval(f-1n,f+2n))
  verify(interval(f-3n,f+3n))
  // Preserve the exact physical intervals above, including their guard ticks.
  assert.throws(()=>verify(interval(2n*(f-1n),2n*(f+2n),-69)))
  assert.throws(()=>verify(interval((f-3n)/2n,(f+3n)/2n,-67)))
  assert.throws(()=>verify(interval(f-3n,f+4n)),'seven ticks')
  assert.throws(()=>verify(interval(f+1n,f)),'reversed endpoints')
  assert.throws(()=>verify(interval(f,f)),'collapsed interval')
  assert.throws(()=>verify(interval(f-3n,f)),'just below pi')
  assert.throws(()=>verify(interval(f+1n,f+4n)),'just above pi')
})

test('containing the angle still requires a full guard tick at each end',()=>{
  const f=piTicks
  for (const bad of [interval(f-1n,f+1n),interval(f,f+3n),interval(f-2n,f+1n)])
    assert.throws(()=>verifyDeflection(0n,-1n,bad))

  // In 2^-196 units, atan(1/q) and atan(1/(q-1)) straddle 2^68 by
  // less than 2^-59 tick. Both intervals contain both angles, but each
  // interval has sufficient margin for only one of them.
  const q=1n<<128n
  const lower=interval(ticks-2n,ticks+1n,-196), upper=interval(ticks-1n,ticks+2n,-196)
  verifyDeflection(1n,q,lower)
  verifyDeflection(1n,q-1n,upper)
  assert.throws(()=>verifyDeflection(1n,q,upper))
  assert.throws(()=>verifyDeflection(1n,q-1n,lower))
})

test('narrow intervals cannot be replayed across the right angle or shifted past a tiny angle',()=>{
  const q=1n<<60n
  const acute=interval(right-258n,right-254n)
  verifyDeflection(q,1n,acute)
  assert.throws(()=>verifyDeflection(q,-1n,acute))
  verifyDeflection(1n,high,interval(ticks-3n,ticks+3n,-16451))
  assert.throws(()=>verifyDeflection(1n,high,interval(ticks,ticks+3n,-16451)))
  assert.throws(()=>verifyDeflection(1n,high,interval(ticks-4n,ticks-1n,-16451)))
  assert.throws(()=>verifyDeflection(1n,high,zero))
})

test('proof rejects noncanonical zero and malformed decimal endpoints or exponents',()=>{
  for (const bad of [interval(0n,1n,0),interval(0n,0n),{...zero,lo:'-0'}])
    assert.throws(()=>verifyDeflection(0n,1n,bad))
  const valid=interval(right-2n,right+2n)
  verifyDeflection(1n,0n,valid)
  for (const key of ['lo','hi']) {
    const s=valid[key]
    for (const bad of [BigInt(s),Number(s),'0'+s,'+'+s,'-'+s,' '+s,s+'.0',s+'e0','0x'+BigInt(s).toString(16)])
      assert.throws(()=>verifyDeflection(1n,0n,{...valid,[key]:bad}),key+' = '+String(bad))
  }
  for (const exponent of ['-68',-68n,-68.5,null,undefined])
    assert.throws(()=>verifyDeflection(1n,0n,{...valid,exponent}))
  for (const bad of [null,[],{},{...valid,extra:0},{lo:valid.lo,exponent:-68},{hi:valid.hi,exponent:-68}])
    assert.throws(()=>verifyDeflection(1n,0n,bad))
})

test('both entry points reject undefined directions, wrong types and out-of-range inputs',()=>{
  const tooBig=max+1n
  for (const [cross,dot,bound] of [
    [0,1n,zero],[0n,'1',zero],
    [0n,0n,zero],[-1n,1n,interval(diagonal-2n,diagonal+2n)],
    [tooBig,0n,interval(right-2n,right+2n)],[0n,tooBig,zero],
    [0n,-tooBig,interval(piTicks-2n,piTicks+2n)],
  ]) {
    assert.throws(()=>boundDeflection(cross,dot))
    assert.throws(()=>verifyDeflection(cross,dot,bound))
  }
})
