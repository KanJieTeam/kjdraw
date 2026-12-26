import assert from 'node:assert/strict'
import {test} from 'node:test'
import {verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'

// Synthetic integer vertices. A pair denotes an exact rational control case.
// Repeated doubling is exact even for the smallest positive binary64.
function fraction(k) {
  if (Array.isArray(k)) return k
  assert.ok(Number.isFinite(k))
  let q=1n
  while (!Number.isInteger(k)) {
    k*=2
    q*=2n
  }
  return [BigInt(k),q]
}

// (q,p) points at atan(p/q), one quarter of the directed tangent turn.
// For four CCW minor arcs the sum lies strictly between 0 and pi. The
// only possible return is pi/2, so x must vanish and y must be positive.
function quarterSum(bulges) {
  let x=1n,y=0n
  for (const k of bulges) {
    const [p,q]=fraction(k),next=q*x-p*y
    y=p*x+q*y
    x=next
  }
  return [x,y]
}

const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v
const delta=([x,y],[u,v])=>[BigInt(u-x),BigInt(v-y)]

// Independently check every directed join. At the two ends the chord
// direction is rotated by -/+ twice the quarter angle, also for a major arc.
function smooth(points,bulges) {
  assert.equal(points.length,bulges.length)
  const rays=bulges.map((k,i)=>{
    const [x,y]=delta(points[i],points[(i+1)%points.length])
    assert.ok(x || y)
    const [p,q]=fraction(k),a=q*q-p*p,b=2n*p*q
    return {start:[a*x+b*y,a*y-b*x],end:[a*x-b*y,a*y+b*x]}
  })
  return rays.every(({end},i)=>{
    const {start}=rays[(i+1)%rays.length]
    return cross(end,start)===0n && dot(end,start)>0n
  })
}

// The audit verifier is only a subject. Opposite outward half-edge rays
// must carry opposite signs of the least half-edge index plus one.
function checkJoins(points,bulges,expected) {
  const n=points.length,edges=points.map((_,from)=>({from,to:(from+1)%n}))
  const labels=edges.flatMap(({from,to})=>[from?-2*from:1,to?2*to:-1])
  for (const sense of [1,-1]) {
    const image={points:points.map(([x,y])=>[x,sense*y]),bulges:bulges.map(k=>sense*k)}
    assert.equal(smooth(image.points,image.bulges),expected)
    const check=()=>verifyProjectedLabels({points,edges},image,labels)
    if (expected) check()
    else assert.throws(check,/tangent label mismatch/)
  }
}

function oneTurn(points,bulges) {
  assert.ok(bulges.length<=4 && bulges.every(k=>k>=0))
  const [x,y]=quarterSum(bulges)
  assert.equal(x,0n)
  assert.ok(y>0n)
  checkJoins(points,bulges,true)
}

test('four strict dyadic minor arcs miss a full turn on either side of exact closure',()=>{
  // Every reduced p is odd and every q even. In the four-factor x
  // coordinate only p1*p2*p3*p4 is odd, regardless of the denominators.
  const k=0.41421356237309503,tiny=Number.MIN_VALUE,near=1-2**-53
  for (const row of [[k,k,k,k],[tiny,2**-500,k,near],[tiny,tiny,tiny,tiny],
    [near,near,near,near],[1/8,3/16,7/32,5/8]]) {
    const [x,y]=quarterSum(row)
    assert.equal(x&1n,1n)
    assert.ok(y>0n)
  }

  // A circle of radius 25 split into two identical pairs. The missing
  // denominator 3 matters even with exactly representable vertices.
  const points=[[25,0],[-7,24],[-25,0],[7,-24]],third=[1n,3n]
  const exact=[0.5,third,0.5,third]
  assert.deepEqual(quarterSum(exact),[0n,50n])
  assert.ok(smooth(points,exact))
  for (const b of [1/3,1/3+2**-54]) {
    const row=[0.5,b,0.5,b],[x,y]=quarterSum(row)
    assert.ok(y>0n && (b===1/3?x>0n:x<0n))
    checkJoins(points,row,false)
  }
})

test('three dyadic minors cannot take any positive dyadic fourth arc, even a major, in one turn',()=>{
  // In one turn at most one of four positive arcs can reach a semicircle.
  // Put it last. After three minors the only possible fourth bulge is x/y.
  // Every term of x contains a q divisible by the least denominator d,
  // while y is odd. A dyadic x/y would be an integer multiple of d.
  // But for a positive completion x/y = cot(sum atan(k)) is strictly
  // below each 1/k and thus below d. The argument also holds after any
  // odd number >=3 of minors with quarter sum strictly below pi/2.
  const counts={past:0,line:0,minor:0,major:0}
  function completion(row) {
    const [x,y]=quarterSum(row)
    const d=row.map(k=>fraction(k)[1]).reduce((a,b)=>a<b?a:b)
    assert.ok(y>0n && (y&1n)===1n)
    assert.equal(x%d,0n)
    if (x<0n) return 'past'
    if (x===0n) return 'line'
    assert.ok(x<d*y)
    assert.notEqual(x%y,0n)
    return x<y?'minor':'major'
  }
  // Enumerate triples only. The fourth value has no grid or exponent cap.
  for (let a=1;a<32;a++) for (let b=a;b<32;b++) for (let c=b;c<32;c++)
    counts[completion([a/32,b/32,c/32])]++
  assert.deepEqual(counts,{past:1517,line:3,minor:3411,major:525})
  const tiny=Number.MIN_VALUE,near=1-2**-53
  assert.equal(completion([tiny,tiny,tiny]),'major')
  // The complement of atan(near) to pi/4 has tangent 1/(2^54-1).
  // Adding atan(tiny) leaves that threshold between the same two doubles.
  assert.equal(completion([tiny,2**-54,near]),'major')
  assert.equal(completion([tiny,2**-54+2**-106,near]),'minor')
})

test('two arcs need reciprocal bulges and three can use a noninteger major',()=>{
  // For two positive arcs the condition is exactly 1-k1*k2=0.
  // Dyadics with dyadic reciprocals are powers of two, including 1.
  for (const e of [0,1,53,1023]) oneTurn([[0,0],[4,0]],[2**-e,2**e])
  oneTurn([[0,0],[15,8],[-15,8]],[0.25,15/8,0.25])
  const almost=[1-2**-52,1+2**-52]
  assert.equal(almost[0]*almost[1],1) // float multiplication loses the deficit
  assert.equal(quarterSum(almost)[0],1n)
  checkJoins([[0,0],[4,0]],almost,false)
})

test('four arcs with one major can close smoothly after two turns and cross',()=>{
  const points=[[-25,0],[25,0],[-119,192],[119,192]],bulges=[0.5,0.75,5.5,0.75]
  const [x,y]=quarterSum(bulges)
  assert.ok(x<0n)
  assert.equal(y,0n) // quarter sum pi, total tangent turn 4*pi
  checkJoins(points,bulges,true)

  // Both 3/4 arcs contain (0,175) strictly on the right of their chords.
  // Their centers are midpoints plus (7/48) times the left chord normal.
  const cut=[0,175],radii=[]
  for (const [i,center] of [[1,[-75,75]],[3,[75,75]]]) {
    const a=points[i],b=points[(i+1)%4],[dx,dy]=delta(a,b)
    const mid=a.map((v,j)=>(v+b[j])/2)
    assert.deepEqual(delta(mid,center).map(t=>48n*t),[-7n*dy,7n*dx])
    for (const p of [a,b,cut]) {
      const r=delta(center,p)
      assert.equal(dot(r,r),125n**2n)
    }
    assert.ok(cross([dx,dy],delta(a,cut))<0n)
    radii.push(delta(center,cut))
  }
  assert.notEqual(cross(...radii),0n)
})

test('a nonzero line can complete three minor arcs without adding any turn',()=>{
  oneTurn([[0,0],[3,4],[-3,4]],[0.5,0.75,0.5])
  const points=[[0,0],[3,4],[-5,4],[-2,0]],row=[0.5,0.75,0.5,0]
  oneTurn(points,row)
  const bent=row.with(3,Number.MIN_VALUE)
  assert.ok(quarterSum(bent)[0]<0n)
  checkJoins(points,bent,false)
})

test('one semicircle cannot share one turn with strict dyadic minors alone',()=>{
  // (1,1) followed by any number of (even,odd) rotations stays odd
  // in BOTH components. Again the exact third is a rational control.
  const points=[[25,0],[-25,0],[7,-24]],exact=[1,0.5,[1n,3n]]
  assert.deepEqual(quarterSum(exact),[0n,10n])
  assert.ok(smooth(points,exact))
  for (const row of [[1,0.5,1/3],[1,0.25,0.25,0.25],[1,Number.MIN_VALUE]]) {
    const [x,y]=quarterSum(row)
    assert.deepEqual([x&1n,y&1n],[1n,1n])
  }
  checkJoins(points,[1,0.5,1/3],false)
})

test('two semicircles exhaust one turn but the straight runs must also balance',()=>{
  oneTurn([[0,0],[4,2]],[1,1])
  oneTurn([[0,0],[0,4],[-6,4],[-6,0]],[1,0,1,0])
  // Both diameters are normal to the straight run. A single nonzero
  // line leaves a displacement along its own direction that cannot cancel.
  assert.deepEqual(quarterSum([1,0,1]),[0n,2n])
  checkJoins([[0,0],[0,4],[-6,4]],[1,0,1],false)
  assert.ok(quarterSum([1,1,Number.MIN_VALUE])[0]<0n)
  // Collinearity alone accepts this backtrack. Directed tangency rejects it.
  checkJoins([[0,0],[4,2]],[0,0],false)
})
