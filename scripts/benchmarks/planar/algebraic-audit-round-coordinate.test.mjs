import assert from 'node:assert/strict'
import test from 'node:test'
import {roundPoint} from './algebraic-audit-round-coordinate.mjs'

const point=(x,y,w=1,u=0,v=0,r=0)=>Object.freeze({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})
const d=1n<<53n, eps=Number.EPSILON, tiny=Number.MIN_VALUE

test('both midpoint parities at every normal binary64 exponent',()=>{
  const p=point(d+1n,-(d+3n))
  for (let e=-1022;e<=1023;e++) {
    const base=2**e
    assert.deepEqual(roundPoint(p,e-53),[base,-base*(1+2*eps)],`exponent ${e}`)
  }
  // The spacing immediately below 1 is half the spacing above it.
  assert.deepEqual(roundPoint(point(2n*d-1n,2n*d-3n),-54),[1,1-eps])
})

test('the last decimal digit at the network size limit breaks a tie',()=>{
  const w=10n**16368n+1n, mid=(d+1n)*w
  const p=point(mid-1n,mid+1n,w)
  assert.equal(p.x.length,16384)
  assert.deepEqual(roundPoint(p,-53),[1,1+eps])
  assert.deepEqual(roundPoint(point(1,-2,3),0),[1/3,-2/3])
})

test('irrational coordinates round after addition and scaling',()=>{
  assert.deepEqual(roundPoint(point(0,0,3,3,-6,2),-1),[Math.SQRT2/2,-Math.SQRT2])
  const delta=0.41421356237309503 // correctly rounded sqrt(2) - 1
  assert.deepEqual(roundPoint(point(-1,1,1,1,-1,2),0),[delta,-delta])
})

test('irrational perturbations far below one ULP decide opposite sides of a tie',()=>{
  const h=1n<<24000n, mid=d+1n
  // Magnitudes are mid +/- (sqrt(h^2 + offset) - h), in units of 2^-53.
  const sample=offset=>roundPoint(point(mid-h,-mid-h,1,1,1,h*h+offset),-53)
  assert.deepEqual(sample(1n),[1+eps,-1])
  assert.deepEqual(sample(0n),[1,-1])
  assert.deepEqual(sample(-1n),[1,-1-eps])
})

test('extreme grid shifts preserve cancellation, exact zero and both finite limits',()=>{
  const h=1n<<4095n
  const sample=offset=>roundPoint(point(-h,h,1,1,-1,h*h+offset),4096)
  assert.deepEqual(sample(1n),[1,-1])
  assert.deepEqual(sample(-1n),[-1,1])
  assert.deepEqual(sample(0n),[0,0])
  assert.deepEqual(roundPoint(point(1,-1,2n*h),4096),[1,-1])
  const p=point(1n<<3022n,-((d-1n)<<5067n))
  assert.deepEqual(roundPoint(p,-4096),[tiny,-Number.MAX_VALUE])
})

test('subnormal ties, positive zero and carry into the smallest normal',()=>{
  assert.deepEqual(roundPoint(point(-1,1),-1075),[0,0])
  assert.deepEqual(roundPoint(point(3,-5),-1075),[2*tiny,-2*tiny])
  assert.deepEqual(roundPoint(point(2,-3,5),-1074),[0,-tiny])
  const p=point(0,0,1,1,-1,2)
  assert.deepEqual(roundPoint(p,-1075),[tiny,-tiny])
  assert.deepEqual(roundPoint(p,-1076),[0,0])
  const normal=2**-1022
  assert.deepEqual(roundPoint(point(d-1n,3n-d),-1075),[normal,2*tiny-normal])
})

test('overflow starts exactly at the midpoint beyond the largest finite value',()=>{
  const mid=(2n*d-1n)<<970n, max=Number.MAX_VALUE
  assert.deepEqual(roundPoint(point(mid-1n,1n-mid),0),[max,-max])
  assert.deepEqual(roundPoint(point(0,0,1,1,-1,mid*mid-1n),0),[max,-max])
  for (const p of [point(mid,0),point(0,-mid),point(mid+1n,0),point(0,0,1,0,-1,mid*mid+1n)])
    assert.throws(()=>roundPoint(p,0),/overflow/)
  assert.throws(()=>roundPoint(point(0,-1),4096),/overflow/)
})
