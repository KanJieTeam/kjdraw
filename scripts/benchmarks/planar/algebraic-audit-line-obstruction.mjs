// A proper crossing of two straight segments is forced by their four
// fixed endpoints. If either coordinate of that unique point is not a
// binary64 value, no choice of binary64 vertices can retain both straight
// segments and the explicit shared vertex. This includes non-nearest
// choices. It says nothing about moving input endpoints or using arcs.
import {binary,ensure} from './algebraic-audit-geometry.mjs'

const abs=n=>n<0n?-n:n
function gcd(x,y) {
  while (y) [x,y]=[y,x%y]
  return abs(x)
}
function impossible(value,divisor,scale) {
  if (!value) return null
  const g=gcd(value,divisor)*(divisor<0n?-1n:1n)
  let n=value/g,d=divisor/g
  const a=(n&-n).toString(2).length-1,b=(d&-d).toString(2).length-1
  n>>=BigInt(a)
  d>>=BigInt(b)
  const exponent=scale+a-b
  const reason=d!==1n?'non-dyadic':exponent< -1074?'below grid':
    abs(n).toString(2).length>53?'significand':null
  return reason && {numerator:String(n),denominator:String(d),exponent,reason}
}

// A and B use a common grid of 2^scale. Intersect A + t*(A'-A)
// with the second line by projection onto its normal.
export function crossingObstruction(a,b,scale,sources) {
  const det=a.dx*b.dy-a.dy*b.dx
  ensure(det,'parallel lines at a crossing')
  const t=(b.x-a.x)*b.dy-(b.y-a.y)*b.dx
  for (const axis of ['x','y']) {
    const c=impossible(a[axis]*det+a['d'+axis]*t,det,scale)
    if (c) return {sources,axis,...c}
  }
  return null
}

// Standalone replay. Read the original endpoints again in subnormal
// ticks, independently of the graph, the selected grid and projection.
// Use implicit equations and strict opposite-side tests here.
function units(x) {
  ensure(Number.isFinite(x) && Math.abs(x)<=1e9,'invalid line coordinate')
  const [whole,part='']=Math.abs(x).toString(2).split('.')
  const n=BigInt('0b'+whole+part)<<BigInt(1074-part.length)
  return x<0?-n:n
}
function implicit(row) {
  ensure(Array.isArray(row) && row.length===5 && row[2]===0,'expected straight segment')
  const x=units(row[0]),y=units(row[1]),u=units(row[3]),v=units(row[4])
  const A=y-v,B=u-x,C=A*x+B*y
  return {A,B,C,x,y,u,v}
}
function straddles({A,B,C},{x,y,u,v}) {
  return (A*x+B*y-C)*(A*u+B*v-C)<0n
}

export function verifyLineObstruction(raw,witness) {
  const {sources,axis,numerator,denominator,exponent,reason}=witness
  ensure(Array.isArray(sources) && sources.length===2 &&
    sources.every(i=>Number.isSafeInteger(i) && i>=0 && i<raw.length) && sources[0]!==sources[1] &&
    (axis==='x' || axis==='y') && Object.keys(witness).length===6,'invalid line witness')
  const [a,b]=sources.map(i=>implicit(raw[i]))
  ensure(straddles(a,b) && straddles(b,a),'not a proper line crossing')
  const integer=s=>typeof s==='string' && s.length<=2048 && /^-?[1-9][0-9]*$/.test(s)
  ensure(integer(numerator) && integer(denominator) && Number.isSafeInteger(exponent) &&
    Math.abs(exponent)<=8192,'invalid crossing scalar')
  const n=BigInt(numerator),d=BigInt(denominator)
  ensure(d>0n && (n&d&1n) && gcd(n,d)===1n,'noncanonical crossing scalar')
  const value=axis==='x'?a.C*b.B-b.C*a.B:a.A*b.C-b.A*a.C
  const det=a.A*b.B-b.A*a.B
  const shift=exponent+1074
  ensure((value*d<<BigInt(Math.max(0,-shift)))===(n*det<<BigInt(Math.max(0,shift))),
    'wrong crossing coordinate')
  // With odd coprime parts, a non-unit denominator cannot divide any
  // power of two. Otherwise the exponent and bit count are exact.
  const expected=d>1n?'non-dyadic':shift<0?'below grid':abs(n)>=1n<<53n?'significand':null
  ensure(expected && expected===reason,'unproved line obstruction')
  return true
}

export function lineGrid(raw,base) {
  const lift=x=>{
    const [n,e]=binary(x)
    ensure(!n || e>=base,'inexact line grid')
    return n<<BigInt(e-base)
  }
  return raw.map(row=>{
    if (!Array.isArray(row) || row[2]) return null
    const x=lift(row[0]),y=lift(row[1])
    return {x,y,dx:lift(row[3])-x,dy:lift(row[4])-y}
  })
}
