import assert from 'node:assert/strict'
import {test} from 'node:test'
import {checkSweepDrift} from './algebraic-audit-sweep-envelope.mjs'

// An unchanged segment precedes the lower semicircle to check edge indexing.
function drawing(x,y,r) {
  return {points:[[0,10],[1,10],[x-r,y],[x+r,y]],bulges:[0,1]}
}
const before=drawing(0,0,1)
const graph={points:before.points,edges:[{from:0,to:1},{from:2,to:3}]}

// For t=2u-1, the line from (0,1) through (t,0) meets the unit circle
// again at P=(2t,t²-1)/(1+t²). The paired displacement is (3s,-4)+5P.
// Its square is 10(3+s*t)²/(1+t²). Clear the positive denominators
// directly at u=n/d, independently of the checker's subdivision.
function excess(s,n,d,{mantissa,exponent}) {
  const q=BigInt(d),t=2n*BigInt(n)-q,scale=1n<<BigInt(-exponent)
  return 10n*((3n*q+BigInt(s)*t)*scale)**2n-BigInt(mantissa)**2n*(q*q+t*t)
}

for (const s of [-1,1]) {
  const after=drawing(3*s,-4,6)
  const side=s<0?'left':'right'
  // At the tips and midpoint the squared drift is at most 90. At the
  // nearer quarter it is 98. Raising the bound hides the peak until 1/32.
  for (const [mantissa,exponent,depth,left] of [['19',-1,2,1],['2559',-8,5,11]]) {
    test(`sweep drift exceeds ${mantissa} * 2^${exponent} inside the ${side} half`,()=>{
      const bound={mantissa,exponent},d=2**depth,target=s<0?left:d-left
      // Every coarser grid, including {0,1/2,1}, lies strictly below
      // the claim. Exactly one new grid point exceeds it.
      for (let i=0;i<=d;i++) {
        const gap=excess(s,i,d,bound)
        assert.ok(i===target?gap>0n:gap<0n,`unexpected drift at ${i}/${d}`)
      }
      for (let limit=0;limit<depth;limit++) {
        const pending=checkSweepDrift(graph,before,after,bound,limit)
        assert.equal(pending.status,'unresolved')
        assert.equal(pending.depth,limit)
        assert.equal(pending.witness,undefined)
      }
      const report=checkSweepDrift(graph,before,after,bound,depth)
      assert.equal(report.status,'violated')
      assert.deepEqual(report.witness,{edge:1,numerator:target,denominator:d})
      const {numerator,denominator}=report.witness
      assert.ok(excess(s,numerator,denominator,bound)>0n)
    })
  }

  test(`exact contact in the ${side} half stays unresolved at the split limit`,()=>{
    // 100 - drift² = 10(3t-s)²/(1+t²). The sole zero at u=1/3 or
    // 2/3 stays inside a dyadic cell, so its coefficients cannot all
    // be nonnegative and no dyadic endpoint can witness a violation.
    const bound={mantissa:'10',exponent:0}
    assert.equal(excess(s,s<0?1:2,3,bound),0n)
    const report=checkSweepDrift(graph,before,after,bound,16)
    assert.equal(report.status,'unresolved')
    assert.equal(report.depth,16)
    assert.equal(report.witness,undefined)
  })
}
