// Bracket the maximum Euclidean displacement of corresponding parameters
// of two drawings. This interval concerns the extra movement only. Its
// lower end is NOT a lower bound for Hausdorff distance, for the original
// exact network, or for a different choice of binary64 embedding.
import assert from 'node:assert/strict'
import {decideSweepDrift} from './algebraic-audit-sweep-sign.mjs'

function normalize(n,exponent) {
  if (!n) return {mantissa:'0',exponent:0}
  while (!(n&1n)) { n>>=1n; exponent++ }
  return {mantissa:String(n),exponent}
}

function validate(d) {
  assert.ok(typeof d?.mantissa==='string' && /^(0|[1-9][0-9]*)$/.test(d.mantissa) &&
    Number.isSafeInteger(d.exponent) && Math.abs(d.exponent)<=4096,'invalid drift dyadic')
  assert.deepEqual(normalize(BigInt(d.mantissa),d.exponent),d,'noncanonical drift dyadic')
}

// Never interpret an inconclusive subdivision as a lower bound. Both
// endpoints of the last successful bracket can be independently replayed.
export function refineDrift(graph,before,after,extra,steps=8) {
  validate(extra)
  assert.ok(Number.isInteger(steps) && steps>=0 && steps<=32,'invalid refinement steps')
  const check=d=>decideSweepDrift(graph,before,after,d)
  assert.equal(check(extra).status,'certified','unverified initial upper')
  let lower=0n,upper=BigInt(extra.mantissa),exponent=extra.exponent,witness=null
  for (let j=0;j<steps && upper && exponent> -4096;j++) {
    const mid=lower+upper
    upper*=2n
    lower*=2n
    exponent--
    const report=check(normalize(mid,exponent))
    if (report.status==='certified') upper=mid
    else if (report.status==='violated') {
      lower=mid
      witness=report.witness??{signs:report.signs}
    } else break
  }
  return {lower:normalize(lower,exponent),upper:normalize(upper,exponent),witness}
}

// Independent point evaluation in ticks of 2^-1074, using the signed
// chord parameter t=(2u-1)=m/n, rather than the subdivision coefficients.
const unit=1n<<1074n
function ticks(x) {
  assert.ok(Number.isFinite(x))
  let e=1074n
  while (!Number.isInteger(x)) { x*=2; e-- }
  return BigInt(x)<<e
}

function evaluate({from,to},image,i,m,n) {
  const [x,y]=image.points[from].map(ticks),[X,Y]=image.points[to].map(ticks)
  const k=ticks(image.bulges[i]),s=unit*unit
  const d=s*n*n+k*k*m*m,a=(s+k*k)*m*n,b=unit*k*(n*n-m*m)
  return [(x+X)*d+(X-x)*a+(Y-y)*b,(y+Y)*d+(Y-y)*a-(X-x)*b,2n*d]
}

function exceeds(graph,before,after,lower,witness) {
  const {edge:i,numerator,denominator}=witness
  if (!Number.isSafeInteger(i) || i<0 || i>=graph.edges.length ||
      !Number.isSafeInteger(denominator) || denominator<=0 ||
      !Number.isSafeInteger(numerator) || numerator<0 || numerator>denominator) return false
  assert.deepEqual(witness,{edge:i,numerator,denominator})
  const n=BigInt(denominator),m=2n*BigInt(numerator)-n
  const [x,y,w]=evaluate(graph.edges[i],before,i,m,n)
  const [X,Y,W]=evaluate(graph.edges[i],after,i,m,n)
  const shift=1074+lower.exponent
  const squared=(x*W-X*w)**2n+(y*W-Y*w)**2n
  const limit=(BigInt(lower.mantissa)*w*W)**2n
  return (squared<<BigInt(Math.max(0,-2*shift)))>(limit<<BigInt(Math.max(0,2*shift)))
}

export function replayDrift(graph,before,after,interval) {
  const {lower,upper,witness}=interval
  assert.deepEqual(interval,{lower,upper,witness})
  validate(lower)
  validate(upper)
  assert.equal(decideSweepDrift(graph,before,after,upper).status,'certified','unverified upper')
  if (witness===null) assert.equal(lower.mantissa,'0','missing lower witness')
  else if (witness?.signs) {
    const proof=decideSweepDrift(graph,before,after,lower)
    assert.deepEqual(proof,{status:'violated',signs:witness.signs},'invalid lower witness')
    assert.deepEqual(witness,{signs:proof.signs})
  } else assert.ok(witness && exceeds(graph,before,after,lower,witness),'invalid lower witness')
  return interval
}
