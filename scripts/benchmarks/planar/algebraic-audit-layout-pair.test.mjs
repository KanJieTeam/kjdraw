import assert from 'node:assert/strict'
import test from 'node:test'
import {localDomains,blockedPair} from './algebraic-audit-layout-pair.mjs'
import {blockedGrid,scaleBound} from './algebraic-audit-layout-grid.mjs'
import {blockedCircuit} from './algebraic-audit-layout-cycle.mjs'
import {verifyBlockedPair,verifyBlockedGrid,verifyBlockedCircuit,verifyScaleBound}
  from './algebraic-audit-layout-pair-proof.mjs'

const O=99e6,u=2**-26,min=Number.MIN_VALUE
const graph={edges:[{from:0,to:1},{from:0,to:2}]}
const pair=[0,2],same=[1,2,1,4],opposite=[1,2,-1,4]
function inputs(coords,bulges,labels=opposite,initial=bulges) {
  const base={points:coords.map(p=>p.map(t=>O+t*u)),bulges}
  return [graph,base,initial,labels]
}

function check(args,expected) {
  assert.deepEqual(blockedPair(localDomains(...args)),expected?pair:null)
  if (expected) assert.equal(verifyBlockedPair(...args,pair),true)
  else assert.throws(()=>verifyBlockedPair(...args,pair),/feasible layout pair/)
}

test('the two ends of a chord must use the same distinct sites in both atoms',()=>{
  const shared={edges:[{from:0,to:1},{from:0,to:1}]}
  const args=inputs([[0,0],[0,0],[0,0]],[0,0])
  // Distinct tips can occupy opposite sides or different distances on
  // one side. Identifying them makes the opposite sense impossible.
  check(args,false)
  args[0]=shared
  check(args,true)
  args[3]=same
  check(args,false)
  args[3]=opposite
  args[1].bulges=args[2]=[1,-1]
  check(args,false)
  for (const bad of [[0,0],[2,0],[0,1],[0,3],[0,4],[0,2,3],[0,2.1],null])
    assert.throws(()=>verifyBlockedPair(...args,bad))
  assert.throws(()=>verifyBlockedPair(...args,pair,0))
})

test('one fixed minimum bulge is not a line, even across signed zero',()=>{
  const args=inputs([[0,0],[1,0],[-1,0]],[0,0])
  for (const scale of [u,min]) {
    args[1].points=[[0,0],[scale,0],[-scale,0]].map(p=>p.map(x=>scale===u?O+x:x))
    check(args,false)
    for (const sign of [-1,1]) {
      const adjusted=[graph,args[1],[0,sign*min],opposite]
      check(adjusted,true)
      const proof=blockedGrid(...adjusted.slice(0,3),pair)
      assert.ok(proof.radius>=1000)
      assert.ok(verifyBlockedGrid(...adjusted,pair,proof.radius))
      assert.throws(()=>verifyBlockedGrid(...args,pair,proof.radius))
    }
  }
})

test('signed line compatibility agrees with a direct nine-site integer oracle',()=>{
  function sites([x,y]) {
    return [-1,0,1].flatMap(i=>[-1,0,1].map(j=>[x+i,y+j]))
  }
  function feasible([o,left,right],sign) {
    for (const [x,y] of sites(o)) for (const [a,b] of sites(left)) for (const [c,d] of sites(right)) {
      if (a===c && b===d) continue
      const dot=(a-x)*(c-x)+(b-y)*(d-y),det=(a-x)*(d-y)-(b-y)*(c-x)
      if (det===0 && dot*sign>0) return true
    }
    return false
  }
  const counts=[0,0]
  for (const x of [-6,-3,0,2,4]) for (const y of [-4,0,2,5])
    for (const labels of [same,opposite]) {
      const coords=[[0,0],[3,1],[x,y]]
      const ok=feasible(coords,Math.sign(labels[2]))
      counts[Number(ok)]++
      check(inputs(coords,[0,0],labels),!ok)
    }
  assert.ok(counts.every(Boolean))
})

test('a circuit of four near-quarter arcs cannot close its tangent at any coordinates',()=>{
  const edges=Array.from({length:4},(_,from)=>({from,to:(from+1)%4}))
  const labels=[1,2,-2,4,-4,6,-6,-1],path=[0,2,4,6]
  const k=0.41421356237309503,base={bulges:Array(4).fill(k)}
  const args=[{edges},base,base.bulges,labels]
  assert.deepEqual(blockedCircuit(...args.slice(1)),path)
  assert.equal(verifyBlockedCircuit(...args,path),81)
  assert.equal(verifyBlockedCircuit(...args,[7,5,3,1]),81)
  // Independent polynomial check. For 0<k_i<1 the four positive
  // atan(k_i) sum to less than pi, so closure forces sum=pi/2.
  // The real part of the product of (1+i k_i) must then vanish.
  const d=2n**54n,p=BigInt(k*2**54),ks=[p-1n,p,p+1n]
  for (const a of ks) for (const b of ks) for (const c of ks) for (const e of ks)
    assert.notEqual(d**4n-(a*b+a*c+a*e+b*c+b*e+c*e)*d*d+a*b*c*e,0n)
  for (const bad of [[0,2,4],[0,4,2,6],[0,2,4,7],[0,2,4,6,0],[0,2,4,8]])
    assert.throws(()=>verifyBlockedCircuit(...args,bad))
  // The identity tuple must be rejected, even if two or three other
  // magnitudes in the same tested domain fail the rotation condition.
  base.bulges.fill(1)
  assert.equal(blockedCircuit(...args.slice(1)),null)
  assert.throws(()=>verifyBlockedCircuit(...args,path),/admits a closed ray/)
})

test('integer grid bounds handle unequal binades, finite clipping and absent witnesses',()=>{
  for (const o of [0,-0,2**29,-(2**29),Number.MAX_VALUE,-Number.MAX_VALUE]) {
    const args=inputs([[0,0],[1,0],[-1,0]],[.25,-.25])
    args[1].points=[[o,o],[o,o],[o,o]]
    const bound=blockedGrid(...args.slice(0,3),pair)
    check(args,true)
    if (bound) {
      assert.ok(verifyBlockedGrid(...args,pair,bound.radius))
      if (bound.radius<2**52)
        assert.throws(()=>verifyBlockedGrid(...args,pair,bound.radius+1))
    }
    assert.throws(()=>verifyBlockedGrid(...args,pair,2**52+1))
    assert.throws(()=>verifyBlockedGrid(...args,pair,0))
  }
})

test('trimming a zero coordinate requires a strict residual gap and nonzero chords',()=>{
  // Every x coordinate stays at the same nominal site. The outer
  // zero y coordinates can separate even when both coarse chords vanish.
  const bulges=[1,-1],base={points:[[1,0],[1,0],[1,0]],bulges}
  const args=[graph,base,bulges,opposite]
  assert.equal(scaleBound(graph,base,bulges,pair),null)
  assert.throws(()=>verifyScaleBound(...args,pair,1),/trimmed chord collapse/)
  base.points=[[0,0],[min,1],[-min,1]]
  assert.throws(()=>verifyScaleBound(...args,pair,1),/scale separation/)
  // A coarse collinear option makes the signed pair feasible.
  base.points=[[0,1],[1,1],[2,1]]
  assert.throws(()=>verifyScaleBound(...args,pair,1),/insufficient scale bound/)
  check(args,false)
})

test('a tangent-end arc and a horizontal line fall strictly between multiples',()=>{
  const k=0.198912367379658,bulges=[-k,0],r=2**40
  const base={points:[[0,5],[3.5355339059327378,3.5355339059327378],[-6,5]],bulges}
  const args=[graph,base,bulges,opposite]
  assert.equal(scaleBound(graph,base,bulges,pair),r)
  assert.ok(verifyScaleBound(...args,pair,r))
  assert.throws(()=>verifyScaleBound(...args,pair,2**52),/insufficient scale bound/)
  // In units of 2^-51, the real component q²-p² is primitive because
  // q is a power of two and p is odd. Even perturbing each positive
  // coordinate by 1/512, the trimmed absolute dot product lies strictly
  // between five and six multiples. Each component perturbation is
  // smaller than 1/512 since 2^40 steps here are at most 2^-10.
  const q=2n**52n,p=BigInt(k*2**52),d=q*q-p*p
  const U=2n**51n,e=U/512n,X=BigInt(base.points[1][0]*2**51)
  assert.equal(p%2n,1n)
  const lower=(X-e)*(6n*U-e)-2n*e*(5n*U-X+2n*e)
  const upper=(X+e)*(6n*U+e)+2n*e*(5n*U-X+2n*e)
  assert.ok(lower>5n*d && upper<6n*d)
})
