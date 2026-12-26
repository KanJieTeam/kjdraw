import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fitTranslation} from './algebraic-audit-sweep-fit.mjs'

const graph={points:[0,1,2],edges:[{from:0,to:1},{from:1,to:2},{from:2,to:0}]}
const triangle=(points,k=0.5)=>({points,bulges:[k,0,0]})
const tiny=Number.MIN_VALUE,huge=Number.MAX_VALUE,M=2**53-1
const abs=n=>n<0n?-n:n
const larger=(a,b)=>a>b?a:b
const dyadic=(m,exponent)=>({mantissa:String(m),exponent})

// Exact multiples of MIN_VALUE, even when a difference exceeds MAX_VALUE.
function ticks(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}

function run(base,candidate,e) {
  const before=structuredClone({base,candidate})
  const result=fitTranslation(graph,base,candidate,e)
  assert.deepEqual({base,candidate},before)
  return result
}

function fitted(base,candidate,e) {
  const result=run(base,candidate,e)
  assert.ok(result)
  const {image,extra,gridExponent}=result
  assert.equal(gridExponent,e)
  assert.deepEqual(image.bulges,candidate.bulges)
  assert.equal(image.points.length,candidate.points.length)
  const step=1n<<BigInt(e+1074)
  const points=image.points.map(p=>{
    assert.equal(p.length,2)
    return p.map(x=>{
      const n=ticks(x)
      assert.equal(n%step,0n)
      assert.ok(abs(n/step)<=BigInt(M))
      return n
    })
  })
  assert.equal(new Set(points.map(p=>p.join())).size,points.length)
  const shifts=points.map((p,i)=>p.map((n,j)=>n-ticks(candidate.points[i][j])))
  for (const shift of shifts) assert.deepEqual(shift,shifts[0])
  return {points,extra}
}

test('a one-tick chord retains a bulge change worth half a squared subnormal',()=>{
  for (const s of [-1,1]) {
    const base=triangle([[0,0],[tiny,0],[0,tiny]],s*tiny)
    const candidate=triangle([[tiny,-tiny],[2*tiny,-tiny],[tiny,0]],s*2*tiny)
    const {points,extra}=fitted(base,candidate,-1074)
    // The fixed chord costs |delta bulge| * length / 2 plus the common shift.
    assert.deepEqual(points,base.points.map(p=>p.map(ticks)))
    assert.deepEqual(extra,dyadic(1,-2149))
  }
})

test('a MAX_VALUE bulge still resolves one subnormal step at the optimal boundary',()=>{
  const last=BigInt(M)-1n
  for (const s of [-1,1]) {
    const shape=width=>triangle([[0,0],[s*width,0],[0,tiny]],s*huge)
    const {points,extra}=fitted(shape(huge),shape(tiny),-1074)
    // In ticks let d be the chord loss and t the shift toward the old tip.
    // The arc dominates both lines. Its cost in half-ticks is
    // d * MAX_VALUE + |d-2t| + 2|y|. Even the largest legal t is below d/2.
    const d=ticks(huge)-1n
    assert.deepEqual(points[0],[BigInt(s)*last,0n])
    assert.deepEqual(extra,dyadic(d*(BigInt(huge)+1n)-2n*last,-1075))
  }
})

test('the nearest legal corner preserves the low bit of a translation larger than 53 bits',()=>{
  for (const e of [-1074,-1022,0,970,971]) {
    const u=2**e,a=(M-1)*u,b=M*u,c=e===971?huge:2**53*u
    const candidate=triangle([[-a,a],[-b,a],[-a,b]])
    const base=triangle([[c,-c],[c-u,-c],[c,-c+u]])
    const {points,extra}=fitted(base,candidate,e)
    // Equal shapes make the bound the L1 distance between first vertices.
    // At e=971 the exact shift itself overflows binary64 in both axes.
    assert.deepEqual(points[0],[ticks(b),-ticks(b)])
    assert.deepEqual(extra,e===971?dyadic(0,0):dyadic(1,e+1))
  }
})

test('a span of twice the mantissa limit fits exactly and one more step cannot fit',()=>{
  for (const e of [-1074,0,970]) {
    const u=2**e,a=2**53*u,b=M*u
    const candidate=triangle([[-a,0],[a-2*u,0],[-a,u]])
    const {points,extra}=fitted(structuredClone(candidate),candidate,e)
    assert.deepEqual(points[0],[-ticks(b),0n])
    assert.deepEqual(extra,dyadic(1,e))
    const wide=triangle([[-a,0],[b,0],[-a,u]])
    assert.equal(run(candidate,wide,e),null)
  }
})

// For an unchanged minor arc AB, (|u+v|+|u-v|)/2 = max(|u|,|v|)
// per axis of endpoint displacement. The lines add only the L1 cost at C.
// Exhaust all finite placements of A, B=A+(h,h), C=A+(0,h).
function exhaustive(base,h) {
  const [[x,y],[u,v],[p,q]]=base.points.map(row=>row.map(ticks))
  const limit=ticks(huge)/h
  function cost(a,b) {
    const arc=larger(abs(a-x),abs(a+h-u))+larger(abs(b-y),abs(b+h-v))
    return larger(arc,abs(a-p)+abs(b+h-q))
  }
  let best
  for (let i=-limit;i<limit;i++) for (let j=-limit;j<limit;j++) {
    const value=cost(i*h,j*h)
    if (best===undefined || value<best) best=value
  }
  return {best,cost}
}

test('finite exponent bounds and subnormal tie breakers agree with exhaustive grid search',()=>{
  const prev=huge-2**971
  for (const e of [1021,1022,1023]) {
    const h=2**e,r=h/2
    // The vertices share a half-step residue. Only differences must align.
    const candidate=triangle([[-r,r],[r,3*r],[-r,3*r]])
    for (const base of [
      triangle([[prev,-huge],[huge,-prev],[prev,-prev]]),
      triangle([[0,-huge],[tiny,0],[-huge,huge]]),
      triangle([[tiny,tiny],[2*tiny,2*tiny],[tiny,2*tiny]]),
      triangle([[-2*tiny,-2*tiny],[-tiny,-tiny],[-2*tiny,-tiny]])
    ]) {
      const {best,cost}=exhaustive(base,ticks(h))
      const {points,extra}=fitted(base,candidate,e)
      assert.equal(cost(...points[0]),best)
      const low=best & -best
      assert.deepEqual(extra,dyadic(best/low,low.toString(2).length-1075))
    }
  }
})

test('at exponent 1023 a two-step chord overflows subtraction but fits, three steps do not',()=>{
  const h=2**1023
  const base=triangle([[-h,0],[h,0],[-h,h]])
  assert.deepEqual(fitted(base,structuredClone(base),1023).extra,dyadic(0,0))
  assert.equal(run(base,triangle([[-1.5*h,0],[1.5*h,0],[-1.5*h,h]]),1023),null)
  // A floating subtraction would hide the single off-grid tick.
  assert.equal(run(base,triangle([[tiny,0],[h,0],[tiny,h]]),1023),null)
  assert.equal(run(base,triangle([[0,0],[h,0],[0,tiny]]),1023),null)
})

test('invalid exponents, restored underflows, flattened arcs and opposite turns are refused',()=>{
  const shape=k=>triangle([[0,0],[1,0],[0,1]],k)
  assert.deepEqual(fitted(shape(0),shape(0),0).extra,dyadic(0,0))
  for (const e of [-1075,1024,-0.5,NaN,Infinity,-Infinity,'0',null,undefined])
    assert.equal(run(shape(0),shape(0),e),null,String(e))
  for (const k of [tiny,-tiny]) {
    const underflow=k/2
    assert.equal(run(shape(underflow),shape(k),0),null)
    assert.equal(run(shape(k),shape(underflow),0),null)
    assert.equal(run(shape(k),shape(-k),0),null)
  }
})
