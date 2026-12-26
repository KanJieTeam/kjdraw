// Two projected outgoing chords, each multiplied by its original
// tangent label sign. The desired ray is now the same for both.
// The outgoing bulge signs still refer to the unmodified chords.
import {ensure} from './algebraic-audit-geometry.mjs'

const norm=p=>p.x*p.x+p.y*p.y
const abs=n=>n<0n?-n:n
function gcd(x,y) {
  while (y) [x,y]=[y,x%y]
  return x
}
function root(n) {
  let x=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  for (;;) {
    const y=(x+n/x)>>1n
    if (y>=x) return x
    x=y
  }
}

function validate(p) {
  ensure(p && typeof p.x==='bigint' && typeof p.y==='bigint' &&
    (p.x || p.y) && (p.turn===1 || p.turn===-1),'invalid repair chord')
}

// A null result makes no feasibility claim. Every non-null result
// rules out *all* same-sign, nonzero binary64 bulge pairs.
export function pairObstruction(a,b) {
  validate(a)
  validate(b)
  const dot=a.x*b.x+a.y*b.y,det=a.x*b.y-a.y*b.x
  if (!det) {
    // Each permissible tangent lies in an open half-plane. The
    // two half-planes are disjoint if their normals are opposite.
    return dot*BigInt(a.turn*b.turn)<0n?{kind:'opposite half-planes'}:null
  }
  // T = (1-k²)D - 2k JD has length (1+k²)|D|. Parallel rational
  // tangents have rational length ratio, so |D1| |D2| is rational.
  // For integer chords this product can only be an integer.
  const square=norm(a)*norm(b),r=root(square)
  if (r*r!==square) return {kind:'irrational chord ratio',floor:String(r)}
  if (a.turn===b.turn || dot<0n || det*BigInt(b.turn)<0n) return null

  // Here the two half sweeps add to the small angle between the
  // aligned chords, at most pi/2. With positive bulge magnitudes k,l,
  // t = tan(angle/2) = (k+l)/(1-kl) = u/v <= 1. Both k and l are
  // strictly smaller than t. If t <= 2^-s for s = v2(u), then their
  // reduced dyadic denominators are both divisible by 2^(s+1).
  // Clearing them gives a numerator divisible by 2^(s+1) over an
  // odd denominator, contradicting the reduced numerator u.
  const g=gcd(abs(det),dot+r),u=abs(det)/g,v=(dot+r)/g
  return u*(u&-u)<=v?{kind:'dyadic parity',u:String(u),v:String(v)}:null
}

// Direct verification with no root search. The half-angle witness is
// checked by the double-angle identity and its quadrant.
export function verifyPairObstruction(a,b,proof) {
  validate(a)
  validate(b)
  const A=a.x*b.x+a.y*b.y,B=a.x*b.y-a.y*b.x
  const positive=s=>typeof s==='string' && s.length<=8192 && /^[1-9][0-9]*$/.test(s)
  const fields=Object.keys(proof).length
  if (proof.kind==='opposite half-planes') {
    ensure(fields===1 && !B && (A<0n)===(a.turn===b.turn),'compatible half-planes')
  } else if (proof.kind==='irrational chord ratio') {
    ensure(fields===2 && positive(proof.floor),'invalid length bracket')
    const m=BigInt(proof.floor),value=A*A+B*B
    ensure(m*m<value && value<(m+1n)**2n,'invalid length bracket')
  } else {
    ensure(fields===3 && proof.kind==='dyadic parity' && positive(proof.u) &&
      positive(proof.v),'invalid parity witness')
    const u=BigInt(proof.u),v=BigInt(proof.v)
    ensure(a.turn!==b.turn && A>=0n && B*BigInt(a.turn)<0n && u<=v &&
      2n*u*v*A===(v*v-u*u)*abs(B) && gcd(u,v)===1n,'invalid half angle')
    let m=1n
    while (!(u%(2n*m))) m*=2n
    ensure(u*m<=v,'insufficient dyadic divisibility')
  }
  return true
}
