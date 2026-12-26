// A complete seed domain for some pairs of arcs whose outgoing turns
// have opposite signs. In the directed range (0,pi), half the angle
// between the aligned chords is atan(k)+atan(l) for positive magnitudes.
// Thus t = tan(angle/2) = u/v = (k+l)/(1-kl), k,l<t and kl<1.
//
// Write Q for the largest power of two dividing u in lowest terms.
// At least one of k,l is a multiple of 1/Q. Otherwise the two reduced
// denominators are multiples of 2Q and the numerators odd. Clearing
// denominators makes v(k+l) divisible by 2Q but u(1-kl) only by Q.
// This gives a short exhaustive list when Qt is small, even if Q is big.
//
// A second bound applies if u is even, so v is odd. Neither value can
// be integral. If k were an integer, l=(u-vk)/(v+uk) would have odd
// denominator and would also be integral, contradicting kl<1.
// A nonintegral binary64 magnitude is <2^52. Also 1-kl >= 2^-106
// since kl has at most 106 significant bits. Hence t < 2^159.
import {ensure} from './algebraic-audit-geometry.mjs'

const cap=128n
function gcd(x,y) {
  while (y) [x,y]=[y,x%y]
  return x
}

function scalar(n,d) {
  const g=gcd(n,d)
  n/=g
  d/=g
  if (d&(d-1n)) return null
  const unit=n&-n,m=n/unit,e=unit.toString(2).length-d.toString(2).length
  if (m>=(1n<<53n) || e< -1074) return null
  const value=Number(m)*2**e
  return Number.isFinite(value)?value:null
}

function halfAngle(a,b) {
  if (!a.turn || b.turn!==-a.turn) return null
  const dot=a.x*b.x+a.y*b.y,cross=BigInt(b.turn)*(a.x*b.y-a.y*b.x)
  if (cross<=0n) return null
  const n=dot*dot+cross*cross
  let r=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  while (r*r>n) r=(r+n/r)>>1n
  if (r*r!==n) return null
  const g=gcd(cross,r+dot),u=cross/g,v=(r+dot)/g
  return {u,v}
}

export function gridOptions(a,b) {
  const ratio=halfAngle(a,b)
  if (!ratio) return null
  const {u,v}=ratio
  const Q=u&-u,large=Q>1n && u>=(v<<159n)
  const last=large?0n:(u*Q-1n)/v
  if (last>cap) return null
  const values=new Set()
  for (let m=1n;m<=last;m++) {
    const k=scalar(m,Q),l=scalar(u*Q-v*m,v*Q+u*m)
    if (k && l) {
      values.add(k)
      values.add(l)
    }
  }
  return {u:String(u),v:String(v),values:[...values].sort((x,y)=>x-y)}
}

// Replay with no square root or rational-to-float conversion. Construct
// an independent set of integer ticks, checking *both* orientations of
// every solution. Every supplied magnitude must consume one exact tick.
function ticks(n,d=1n) {
  const scaled=n<<1074n
  if (scaled%d) return null
  const value=scaled/d
  if (value>=1n<<2098n || value/(value&-value)>=1n<<53n) return null
  return value
}

function verifyAngle(a,b,grid) {
  const decimal=x=>typeof x==='string' && x.length<=8192 && /^[1-9][0-9]*$/.test(x)
  ensure(grid && Object.keys(grid).length===3 && decimal(grid.u) && decimal(grid.v),
    'invalid grid evidence')
  const u=BigInt(grid.u),v=BigInt(grid.v),A=a.x*b.x+a.y*b.y,B=a.x*b.y-a.y*b.x
  ensure(a.turn && a.turn===-b.turn && B*BigInt(b.turn)>0n && gcd(u,v)===1n &&
    2n*u*v*A===(v*v-u*u)*B*BigInt(b.turn),'invalid grid angle')
  return {u,v}
}

export function verifyGridOptions(a,b,grid) {
  const {u,v}=verifyAngle(a,b,grid)
  ensure(Array.isArray(grid.values),'invalid grid magnitudes')
  const required=new Set()
  if ((u&1n) || u<(v<<159n)) {
    let step=1n
    while (u%(2n*step)===0n) step*=2n
    ensure((cap+1n)*v>=step*u,'grid search incomplete')
    // With p=k*step, intersect v(k+l)=u(1-kl) directly with the
    // integer tick lattice. A representable partner need not itself
    // be on the coarser lattice.
    for (let p=1n;p*v<step*u;p++) {
      const x=ticks(p,step)
      if (!x) continue
      const y=ticks((u<<1074n)-v*x,(v<<1074n)+u*x)
      if (y) {
        required.add(x)
        required.add(y)
      }
    }
  }
  ensure(required.size===grid.values.length,'grid magnitude count')
  let previous=0
  for (const value of grid.values) {
    ensure(Number.isFinite(value) && value>previous,'unordered grid magnitudes')
    const view=new DataView(new ArrayBuffer(8))
    view.setFloat64(0,value)
    const word=view.getBigUint64(0),field=word>>52n,unit=1n<<52n
    const x=field?((word%unit+unit)<<(field-1n)):word
    ensure(required.delete(x),'wrong grid magnitude')
    previous=value
  }
  return true
}

// In a very wide near-semicircle pair, a complete grid can be huge.
// Try to exclude a closed band about 1 instead. Write delta=2^-bits.
// If t delta² > 2 then k <= 1-delta implies
// l = (t-k)/(1+t k) > 1+delta by monotonicity. So if both k,l <=
// 1+delta, BOTH must be in the band. At least one lies on the grid.
// Ruling out every such grid point forces a major arc above 1+delta.
export function semicircleGap(a,b) {
  const ratio=halfAngle(a,b)
  if (!ratio) return null
  const {u,v}=ratio,Q=u&-u
  const bits=Math.max(1,Q.toString(2).length-16)
  if (u<=(v<<BigInt(2*bits+1))) return null
  const width=Q>>BigInt(bits)
  for (let p=Q-width;p<=Q+width;p++) {
    const d=v*Q+u*p
    if (!((u*Q-v*p)%(d/(d&-d)))) return null
  }
  return {u:String(u),v:String(v),bits}
}

export function verifySemicircleGap(a,b,gap) {
  const {u,v}=verifyAngle(a,b,gap),{bits}=gap
  ensure(Number.isSafeInteger(bits) && bits>=1 && bits<=8192,'invalid semicircle gap')
  const scale=1n<<BigInt(bits)
  ensure(2n*v*scale*scale<u,'insufficient semicircle separation')
  let Q=1n
  while (u%(2n*Q)===0n) Q*=2n
  const first=(Q*(scale-1n)+scale-1n)/scale,last=Q*(scale+1n)/scale
  ensure(last-first<=65536n,'semicircle grid too wide')
  // Independently exclude even a partner on the full subnormal grid.
  for (let p=first;p<=last;p++)
    ensure(((Q*u-p*v)<<1074n)%(Q*v+p*u)!==0n,'possible semicircle partner')
  return true
}
