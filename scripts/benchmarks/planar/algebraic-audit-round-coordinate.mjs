// Exact binary64 projection of one point on the network's power-of-two grid.
import {surd} from './algebraic-audit-geometry.mjs'

function floorSqrt(n) {
  if (!n) return 0n
  // Integer Newton iteration from an upper bound stops at floor(sqrt(n)).
  let x=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  for (;;) {
    const next=(x+n/x)>>1n
    if (next>=x) return x
    x=next
  }
}

function coordinate(a,b,r,w,shift) {
  const direction=surd(a,b,r)
  if (!direction) return 0
  if (direction<0) { a=-a; b=-b }

  // Every rounding midpoint is integral in units of 2^-1075. Work on the
  // positive magnitude, scaling before taking the root even under cancellation.
  if (shift<0n) w<<=-shift
  else { a<<=shift; b<<=shift }
  const square=b*b*r, root=floorSqrt(square)
  const irrational=root*root!==square
  // For a negative radical, floor(-sqrt(square)) = -ceil(sqrt(square)).
  const n=a+(b<0n ? -root-BigInt(irrational) : root)
  const units=n/w

  // Keep 53 significant bits, with a minimum spacing of two units for
  // subnormals. Compare before division by w to retain its exact remainder.
  const drop=BigInt(Math.max(1,units.toString(2).length-53))
  let m=units>>drop
  const midpoint=((2n*m+1n)*w)<<(drop-1n)
  if (n>midpoint || (n===midpoint && (irrational || (m&1n)))) m++
  if (!m) return 0

  // Even a carry into 2^53 is exact. At the top binade it rounds to infinity.
  const value=Number(m)*2**(Number(drop)-1075)
  if (!Number.isFinite(value)) throw new Error('coordinate overflow')
  return direction*value
}

export function roundPoint(p,exponent) {
  const w=BigInt(p.w), r=BigInt(p.r)
  if (w<=0n || r<0n || !Number.isSafeInteger(exponent)) throw new Error('invalid point grid')
  const shift=BigInt(exponent)+1075n
  return [
    coordinate(BigInt(p.x),BigInt(p.u),r,w,shift),
    coordinate(BigInt(p.y),BigInt(p.v),r,w,shift),
  ]
}
