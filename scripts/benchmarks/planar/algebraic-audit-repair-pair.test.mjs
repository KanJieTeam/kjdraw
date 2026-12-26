import assert from 'node:assert/strict'
import test from 'node:test'
import {pairObstruction,verifyPairObstruction} from './algebraic-audit-repair-pair.mjs'

const chord=(x,y,turn)=>({x,y,turn})
const opposite={kind:'opposite half-planes'}
const irrational=m=>({kind:'irrational chord ratio',floor:String(m)})
const parity=(u,v)=>({kind:'dyadic parity',u:String(u),v:String(v)})

function check(a,b,expected) {
  const proof=pairObstruction(a,b)
  assert.deepEqual(proof,expected)
  if (expected) assert.equal(verifyPairObstruction(a,b,JSON.parse(JSON.stringify(proof))),true)
}

function reject(a,b,proof) {
  assert.throws(()=>verifyPairObstruction(a,b,proof))
}

// Complex multiplication rotates both chords. Independent positive scales
// change the length product by the indicated factor. Reflection flips turns.
function* variants(a,b) {
  for (const [c,s,i,j] of [
    [1n,0n,1n,1n],[0n,1n,3n,5n],[-3n,4n,7n,2n],
    [5n,-12n,1n<<127n,(1n<<251n)+1n],
  ]) {
    const factor=(c*c+s*s)*i*j
    for (const sign of [1,-1]) {
      const move=({x,y,turn},k)=>chord(k*(c*x-s*y),BigInt(sign)*k*(s*x+c*y),sign*turn)
      const p=move(a,i),q=move(b,j)
      yield [p,q,factor]
      yield [q,p,factor]
    }
  }
}

test('collinear aligned chords exclude exactly the disjoint open half-planes',()=>{
  // In both compatible cases bulges of magnitude one give a common ray.
  const first=chord(3n,-4n,1)
  for (const [second,expected] of [
    [chord(6n,-8n,-1),opposite],[chord(-6n,8n,1),opposite],
    [chord(6n,-8n,1),null],[chord(-6n,8n,-1),null],
  ]) for (const [a,b,factor] of variants(first,second)) {
    check(a,b,expected)
    if (!expected) reject(a,b,opposite)
    // A perfect square cannot lie strictly inside either neighboring bracket.
    reject(a,b,irrational(50n*factor))
    reject(a,b,irrational(50n*factor-1n))
  }
})

function checkBracket(a,b,floor) {
  const square=(a.x*a.x+a.y*a.y)*(b.x*b.x+b.y*b.y)
  assert.ok(floor*floor<square && square<(floor+1n)**2n)
  check(a,b,irrational(floor))
  reject(a,b,irrational(floor-1n))
  reject(a,b,irrational(floor+1n))
  reject(a,b,opposite)
}

test('unit determinant gives irrational lengths even one unit above a huge square',()=>{
  const m=1n<<540n
  // (m,m-1) and (m+1,m) have squared length product (2m²)²+1.
  for (const turn of [1,-1]) for (const direction of [1n,-1n]) {
    const p=chord(m,m-1n,1),q=chord(direction*(m+1n),direction*m,turn)
    for (const [a,b,factor] of variants(p,q)) checkBracket(a,b,2n*m*m*factor)
  }
})

test('scaling an irrational length just below an integer requires a fresh floor',()=>{
  const m=1n<<220n,ceiling=2n*m*m+1n
  // |q|² = ceiling² - 1. Every scale used here is smaller than ceiling.
  const p=chord(1n,0n,-1),q=chord(2n*m,ceiling-1n,1)
  for (const [a,b,factor] of variants(p,q)) {
    checkBracket(a,b,ceiling*factor-1n)
    if (factor>1n) reject(a,b,irrational((ceiling-1n)*factor))
  }
})

// The two chords are reflections across the x axis. Their angle is
// 2 atan(u/v), so the reduced half-angle is known before any transform.
const reflected=(u,v)=>[chord(v,-u,-1),chord(v,u,1)]

test('dyadic parity retains the reduced half-angle through rotations, scales and swaps',()=>{
  for (const [u,v] of [[1n,1n],[1n,2n],[1n,3n],[3n,4n],[6n,13n],[1n,1n<<1074n]]) {
    const proof=parity(u,v)
    for (const [a,b] of variants(...reflected(u,v))) {
      check(a,b,proof)
      reject(a,b,opposite)
      reject(a,b,parity(3n*u,3n*v))
      reject(a,b,parity(u,v+1n))
      // A single turn change or both changes preserve the unsigned angle.
      for (const other of [b,{...b,turn:-b.turn}]) {
        const flipped={...a,turn:-a.turn}
        check(flipped,other,null)
        reject(flipped,other,proof)
      }
    }
  }
})

test('adjacent odd denominators straddle the dyadic obstruction threshold',()=>{
  for (const u of [2n,4n,1n<<27n,1n<<358n]) {
    // For t=u/(u²+1), both magnitudes must be below 1/u. Clearing
    // their dyadic denominators forces a factor 2u in the numerator.
    const above=u*u+1n,below=u*u-1n
    for (const [a,b] of variants(...reflected(u,above))) check(a,b,parity(u,above))
    // On the other side, tan(atan(1/u)+atan(1/u³)) = u/(u²-1).
    // Both bulges are binary64, down to 1/u³ = 2^-1074 in the last case.
    for (const [a,b] of variants(...reflected(u,below))) {
      check(a,b,null)
      reject(a,b,parity(u,below))
    }
  }
})

test('known common rays exclude false parity claims for major arcs and obtuse angles',()=>{
  // For k=n/d the chord (d+in)² has argument 2 atan(k), so its
  // outgoing tangent points east. All denominators below are powers of two.
  const east=(n,d)=>chord(d*d-n*n,2n*d*n,n<0n?-1:1)
  for (const [p,q,wrong] of [
    [east(-2n,1n),east(3n,1n),parity(1n,1n)], // 270 degrees
    [east(-1n,2n),east(1n,1n),parity(1n,3n)], // supplementary angle
    [east(1n,4n),east(1n,2n),parity(2n,9n)], // equal turns
  ]) for (const [a,b] of variants(p,q)) {
    check(a,b,null)
    reject(a,b,wrong)
  }
})

test('replay requires canonical positive decimals, exact fields and the correct claim',()=>{
  const p=chord(1n,0n,-1),q=chord(2n,2n,1)
  check(p,q,irrational(2n)) // squared length product 8, just below 9
  const [a,b]=reflected(1n,3n)
  const half=parity(1n,3n),bracket=irrational(2n)
  for (const [x,y,valid] of [[p,q,bracket],[a,b,half],[p,{...p,turn:1},opposite]]) {
    check(x,y,valid)
    for (const bad of [null,{},[],{...valid,extra:0},{...valid,kind:'unknown'}]) reject(x,y,bad)
    for (const key of Object.keys(valid)) {
      const incomplete={...valid}
      delete incomplete[key]
      reject(x,y,incomplete)
      if (key==='kind') continue
      const n=valid[key]
      for (const value of [Number(n),BigInt(n),'0','-'+n,'+'+n,'0'+n,' '+n,n+' ',n+'.0',n+'e0','0x'+n])
        reject(x,y,{...valid,[key]:value})
    }
  }
  reject(p,q,half)
  reject(a,b,bracket)
  reject(a,b,parity(2n,6n))
  reject(a,b,parity(3n,1n))
})

test('both entry points require nonzero integer chords and signed arc turns on either side',()=>{
  const p=chord(1n,0n,1)
  for (const bad of [null,chord(0n,0n,-1),chord(1,0n,-1),chord(1n,'0',-1),
    ...[0,2,-2,-1n,'-1',true,undefined].map(turn=>chord(1n,0n,turn))]) {
    for (const [a,b] of [[p,bad],[bad,p]]) {
      assert.throws(()=>pairObstruction(a,b),/invalid repair chord/)
      assert.throws(()=>verifyPairObstruction(a,b,opposite),/invalid repair chord/)
    }
  }
})
