import assert from 'node:assert/strict'
import {test} from 'node:test'
import {sweepBound} from './algebraic-audit-sweep-bound.mjs'
import {verifySweepBound} from './algebraic-audit-sweep-proof.mjs'

const point=(x,y,w=1,u=0,v=0,r=0)=>({x,y,w,u,v,r})
const labels=[1,2,-2,4,-4,6,-6,-1]
const square=x=>x*x
const U=1n<<180n

// Four CCW cuts on one synthetic circle. The two routines under test
// receive only the fields needed after support and tangent verification.
function ring(exponent,points,bulges,path,moving=false) {
  const raw=[{radius:2**exponent}]
  const edges=points.map((_,from)=>({from,to:(from+1)%4}))
  const graph={points,edges,exponent},base={bulges}
  const network={
    angles:moving?[{source:0,id:1,evidence:{bits:96}}]:[],
    correspondence:{edges:moving?[{edge:0,tip:0},{edge:1,tip:0}]:[]}
  }
  const proof=sweepBound(raw,graph,network,base,path)
  assert.ok(proof?.lower && proof.circular)
  const verify=changes=>verifySweepBound(raw,graph,network,base,bulges,labels,path,
    {...proof,...changes})
  function claim(m,e) {
    assert.ok(m>0n)
    while (!(m&1n)) { m>>=1n; e++ }
    return {mantissa:String(m),exponent:exponent+e}
  }
  // Express every returned length in units of R * 2^-180, even when
  // R itself is the smallest positive binary64.
  function units(value) {
    const shift=value.exponent-exponent+180
    assert.ok(shift>=0)
    return BigInt(value.mantissa)<<BigInt(shift)
  }
  return {proof,verify,claim,units}
}

// Cuts at 45,120,225,300 degrees alternate sweeps of 75 and 105.
// The two half-chords h and c are complementary sines. In radius
// units 4h² = 2 - sqrt(2-sqrt(3)), 4c² = 2 + sqrt(2-sqrt(3)).
// Certify their brackets by squaring on positive intervals.
const Q=1n<<80n,H=735947409514140491852891n,C=959105337155585278654796n
function checkCap(h,c,k,side) {
  function above(x) {
    const z=side*(4n*x*x-2n*Q*Q)
    assert.ok(z>0n && z<Q*Q)
    return square(2n*Q**4n-z*z)<3n*Q**8n
  }
  assert.equal(above(h),side<0n)
  assert.equal(above(h+1n),side>0n)
  // The exact sagitta / half-chord lies between the two midpoints.
  assert.ok(k>0.25 && k<0.5)
  const p=BigInt(k*2**54)
  assert.ok((2n*p-1n)*(h+1n)<((Q-c-1n)<<55n))
  assert.ok((2n*p+1n)*h>((Q-c)<<55n))
}

for (const exponent of [0,-1074]) {
  test('independent two-field chord and support bounds at radius 2^'+exponent,()=>{
    const a=0.3394542588633758,b=0.4931454260313041
    checkCap(H,C,a,-1n)
    checkCap(C,H,b,1n)
    const points=[point(0,0,2,1,1,2),point(-1,0,2,0,1,3),
      point(0,0,2,-1,-1,2),point(1,0,2,0,-1,3)]
    // A line needs twice the error to span the sagitta. For a
    // semicircle its center and a vertical pole lie in the expanded
    // strip, so (s+3E)^2 >= h²+E². Both caps fail at 141/1024,
    // and both 105-degree caps pass this necessary test at 142/1024.
    const step=Q/1024n,E=141n*step,F=142n*step
    assert.ok(2n*105n*step<Q-C-1n && Q-C<2n*107n*step)
    for (const [h,c] of [[H,C],[C,H]]) {
      assert.ok(square(Q-c+3n*E)<square(h)+square(E))
      // A bulge >= 2 needs width >= 8/5 of the new radius.
      assert.ok(5n*(Q-c+2n*F)<8n*(h-F))
    }
    assert.ok(square(Q-H-1n+3n*F)>square(C+1n)+square(F))
    for (const path of [[0,2,4,6],[7,5,3,1]]) {
      const {proof,verify,claim,units}=ring(exponent,points,[a,b,a,b],path)
      assert.equal(verify().halves,0)
      const line=units(proof.lower),arc=units(proof.circular),scale=U/Q
      assert.ok(line>105n*step*scale && 2n*line<(Q-C)*scale)
      assert.ok(arc>E*scale && arc<F*scale)
      assert.equal(verify({lower:claim(105n,-10),circular:claim(141n,-10)}).halves,0)
      assert.throws(()=>verify({lower:claim(107n,-10)}),/unproved line separation/)
      assert.throws(()=>verify({circular:claim(71n,-9)}),/unproved semicircle separation/)
      for (const [i,t] of path.entries()) {
        const h=(t>>1)%2?C:H
        assert.ok(units(proof.chords[i])<2n*(h+1n)*scale)
        // Round the true chord UP on an independent 2^-49 grid.
        const chords=proof.chords.with(i,claim((h>>30n)+1n,-49))
        assert.throws(()=>verify({chords}),/overstated sweep chord/)
      }
    }
  })

  test('moving tip with sagitta below the displacement budget at radius 2^'+exponent,()=>{
    // Cut at 0, 2 atan(1/T), 120 and 240 degrees. The short cap has
    // h=1/sqrt(T²+1), s=1-T*h. Its rounded bulge is 1/(2T).
    // The next bulge differs from 1/sqrt(3) by less than 1/T.
    const T=1n<<64n,b=0.5773502691896257,p=BigInt(b*2**53)
    // Enclose both near-120-degree bulges in b's rounding cell.
    const mid=T/(1n<<54n)
    assert.ok(3n*square((2n*p-1n)*mid+1n)<T*T)
    assert.ok(3n*square((2n*p+1n)*mid)>T*T)
    const points=[point(1,0),point(T*T-1n,2n*T,T*T+1n),
      point(-1,0,2,0,1,3),point(-1,0,2,0,-1,3)]
    const bulges=[2**-65,b,b,b],path=[0,2,4,6]
    const {proof,verify,claim,units}=ring(exponent,points,bulges,path,true)
    assert.equal(verify().halves,1)
    // In units of R the tip may move by 2^-93, much farther than s.
    // The true half-chord still exceeds 7/(8T), so s_true/2 exceeds
    // (7/8)^2/(4T²). The proxy itself has s/2 < 1/(4T²).
    const line=units(proof.lower),arc=units(proof.circular)
    assert.ok(256n*T*T*line>49n*U && 4n*T*T*line<U)
    // A major replacement needs (8h-5s)/18, close to 4/(9T).
    // At that scale only the short cap could become a semicircle.
    assert.ok(8n*T*arc>3n*U && 2n*T*arc<U)
    // The same lower bound just below 1/(4T²) works with a fixed
    // cut. Subtracting the tip budget before squaring rules it out.
    const lower=claim((1n<<29n)-1n,-159)
    const fixed=ring(exponent,points,bulges,path)
    assert.equal(fixed.verify({lower,chords:proof.chords}).halves,1)
    assert.throws(()=>verify({lower}),/unproved direct line separation/)
    assert.throws(()=>verify({lower:claim(1n,-130)}),/unproved direct line separation/)
    assert.throws(()=>verify({circular:claim(1n,-65)}),/unproved major arc separation/)
    // 2/T exceeds the exact chord despite their identical binary64 rounding.
    const chords=proof.chords.with(0,claim(1n,-63))
    assert.throws(()=>verify({chords}),/overstated sweep chord/)
  })
}
