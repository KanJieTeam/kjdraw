import assert from 'node:assert/strict'
import {test} from 'node:test'
import {bearingPlans} from './algebraic-audit-sweep-bearings.mjs'

const dot=([x,y],[u,v])=>x*u+y*v
const negate=([x,y])=>[-x,-y]

function sameRay([x,y],[u,v],at) {
  assert.equal(x*v-y*u,0n,'broken tangent '+at)
  assert.ok(x*u+y*v>0n,'reversed tangent '+at)
}

// For chord AB=d and arc midpoint M, the sagitta is -k Jd/2.
// Reflect d about AM and MB to obtain the forward tangents at A and B
// (tangent-chord theorem). Clear only positive denominators.
function tangents(d,k) {
  let q=1n
  while (!Number.isInteger(k)) {
    k*=2
    q*=2n
  }
  const p=BigInt(k),[x,y]=d
  function reflect(axis) {
    const a=2n*dot(d,axis),b=dot(axis,axis)
    return [a*axis[0]-b*x,a*axis[1]-b*y]
  }
  return [reflect([q*x+p*y,q*y-p*x]),reflect([q*x-p*y,q*y+p*x])]
}

function inspect(chords,bulges,sign) {
  const rays=[]
  for (const [i,d] of chords.entries()) {
    const k=bulges[i]
    assert.ok(Number.isFinite(k) && sign*k>0,'invalid bulge '+i)
    assert.ok(d[0] || d[1],'collapsed chord '+i)
    const [start,end]=tangents(d,k)
    if (i) sameRay(rays.at(-1),start,'at join '+i)
    rays.push(start,end)
  }
  return rays
}

function adjacentBulge(k) {
  const value=Float64Array.of(k)
  new BigUint64Array(value.buffer)[0]+=k===Number.MAX_VALUE?-1n:1n
  return value[0]
}

function checkPlan({chords,bulges},n) {
  assert.ok(Array.isArray(chords) && chords.length===n,'chord count')
  assert.ok(Array.isArray(bulges) && bulges.length===n,'bulge count')
  const vectors=Array.from(chords,d=>{
    assert.ok(Array.isArray(d) && d.length===2 &&
      Number.isSafeInteger(d[0]) && Number.isSafeInteger(d[1]),'integer bearing')
    return d.map(BigInt)
  })
  const rays=inspect(vectors,bulges,1)
  function compare(actual,expected,name) {
    for (const [i,ray] of expected.entries()) sameRay(actual[i],ray,name+' endpoint '+i)
  }

  const rotate=([x,y])=>[-y,x]
  const mirror=([x,y])=>[x,-y]
  const oblique=([x,y])=>[3n*x-4n*y,4n*x+3n*y]
  const negative=bulges.map(k=>-k)
  compare(inspect(vectors.map(rotate),bulges,1),rays.map(rotate),'rotation')
  compare(inspect(vectors.map(mirror),negative,-1),rays.map(mirror),'reflection')
  // Independent positive factors can change every radius. Only directions matter.
  const scaled=vectors.map((d,i)=>oblique(d).map(x=>x*BigInt(2*i+3)))
  compare(inspect(scaled,bulges,1),rays.map(oblique),'rescaling')
  const back=vectors.toReversed().map(negate)
  compare(inspect(back,negative.toReversed(),-1),rays.toReversed().map(negate),'reversal')

  // Each internal join must detect damage even if all other arcs are intact.
  for (let i=1;i<n;i++) {
    const flipped=vectors.with(i,negate(vectors[i]))
    const changed=bulges.with(i,adjacentBulge(bulges[i]))
    assert.throws(()=>inspect(flipped,bulges,1),new RegExp('reversed tangent at join '+i))
    assert.throws(()=>inspect(vectors,changed,1),new RegExp('broken tangent at join '+i))
  }
}

for (let n=1;n<=8;n++) test('all open bearing plans of length '+n+' preserve directed tangency',()=>{
  let count=0
  for (const plan of bearingPlans(n)) {
    count++
    try {
      checkPlan(plan,n)
    } catch (error) {
      error.message+=' (length '+n+', candidate '+count+')'
      throw error
    }
  }
  assert.ok(count>0,'no bearing plan for length '+n)
})

// Unequal radii and unequal turns, with an eastbound join. Both free
// endpoint rays are known independently of the generated directions.
const chords=[[3,-4],[15,8]],bulges=[1/2,1/4]
const check=(d=chords,k=bulges)=>checkPlan({chords:d,bulges:k},2)

test('an open pair with unequal radii has the expected free tangents',()=>{
  check()
  const rays=inspect(chords.map(d=>d.map(BigInt)),bulges,1)
  sameRay(rays[0],[-7n,-24n],'start')
  sameRay(rays[1],[1n,0n],'join')
  sameRay(rays[3],[161n,240n],'end')
})

test('a unit displacement, one ULP on either side or a parallel reversal breaks the join',()=>{
  for (const [i,[x,y]] of chords.entries()) {
    assert.throws(()=>check(chords.with(i,[x+1,y])),/broken tangent at join 1/)
    assert.throws(()=>check(chords.with(i,[-x,-y])),/reversed tangent at join 1/)
    const k=bulges[i]
    for (const changed of [k+k*2**-52,k-k*2**-53])
      assert.throws(()=>check(chords,bulges.with(i,changed)),/broken tangent at join 1/)
  }
})

test('a unit determinant between semicircle directions survives binary64 cancellation',()=>{
  // At a smooth join the two semicircle chords point in opposite directions.
  const m=2**51,d=[m,m-1]
  check([d,[-2*m,-2*(m-1)]],[1,1])
  assert.equal(m*m,(m-1)*(m+1))
  assert.throws(()=>check([d,[-m-1,-m]],[1,1]),/broken tangent at join 1/)
})

test('bearing plans require complete nonzero integer directions and finite positive turns',()=>{
  assert.throws(()=>check(chords.slice(1)),/chord count/)
  assert.throws(()=>check(chords,bulges.slice(1)),/bulge count/)
  assert.throws(()=>check(chords.with(0,[0,0])),/collapsed chord/)
  for (const d of [[1],[1,2,3],[1,.5],[NaN,1],[1,Infinity],[2**53,0]])
    assert.throws(()=>check(chords.with(0,d)),/integer bearing/)
  for (const k of [0,-0,-1/2,NaN,Infinity,-Infinity])
    assert.throws(()=>check(chords,bulges.with(0,k)),/invalid bulge/)
})
