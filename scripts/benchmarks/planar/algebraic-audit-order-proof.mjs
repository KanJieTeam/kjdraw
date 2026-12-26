// Independent order check for already validated points, phases and disks.
// The signed parameter t = sin(theta)/(1+cos(theta)) increases strictly
// on each open half. Both seams are exact, even at subnormal radii.
import {axis,binary,ensure,sign,surd} from './algebraic-audit-geometry.mjs'
import {orderEvents} from './algebraic-audit-order-events.mjs'

const scalar=({a,b,r,w})=>({x:a,u:b,r,w})
const phaseOrder=(p,q)=>sign(p.n*q.d-q.n*p.d)

function parameter(point,circle,base,shift,side,n) {
  const lift=s=>BigInt(s)<<shift
  const units=x=>{
    const [m,e]=binary(x)
    ensure(!m || e>=base,'invalid order grid')
    return m<<BigInt(e-base)
  }
  const w=BigInt(point.w),r=BigInt(point.r)
  const x=lift(point.x)-units(circle.center[0])*w,u=lift(point.u)
  const y=lift(point.y)-units(circle.center[1])*w,v=lift(point.v)
  ensure(surd(y,v,r)===side,'endpoint crossed horizontal seam')
  if (!side) {
    ensure(surd(x,u,r)===(n?-1:1),'wrong endpoint seam')
    return null
  }
  // Divide two elements of the same quadratic field by conjugation.
  // Only a rational encoding with a square radicand can have a zero
  // norm denominator despite a strictly positive represented value.
  const d=x+units(circle.radius)*w
  ensure(surd(d,u,r)>0,'undefined half-angle')
  const norm=d*d-u*u*r
  if (!norm) {
    ensure(u && d%u===0n && d/u>0n,'invalid rational half-angle')
    return {x:y+v*(d/u),u:0n,r:0n,w:2n*d}
  }
  const f=BigInt(sign(norm))
  return {x:f*(y*d-v*u*r),u:f*(v*d-y*u),r,w:f*norm}
}

// Compare true t to z=(a+b sqrt(r))/w. The disk center (c,s) and
// radius h are in units of 1/S. Since 1+cos is positive, the sign of
// sin - z(1+cos) suffices. Bound its uncertainty by h(1+|z|).
// Near the left seam use the equivalent reciprocal expression
// (1-cos) - z sin = (t-z) sin, to avoid cancellation in 1+cos.
function fromDisk(disk,{a,b,r,w},side) {
  const S=1n<<BigInt(disk.precision),c=BigInt(disk.cos),s=BigInt(disk.sin)
  const h=BigInt(disk.radius),k=BigInt(side)
  function test(x,y) {
    const compare=(l,m)=>surd(l*w+m*a,m*b,r)
    if (compare(x-h,y-k*h)>0) return 1
    if (compare(x+h,y+k*h)<0) return -1
    return 0
  }
  const result=test(s,-S-c) || side*test(S-c,-s)
  if (result) return result
  // A horizontal projection can still separate when the two rectangular
  // enclosures above straddle zero. cos(z)= (1-z²)/(1+z²).
  const square=a*a+r*b*b
  const delta=x=>surd((x-S)*w*w+(x+S)*square,(x+S)*2n*a*b,r)
  return delta(c-h)>0 ? -side : delta(c+h)<0 ? side : 0
}

// At fifths and tenths the generator may resolve a close cut exactly
// with no refined disk. The four nontrivial squared half-angle tangents
// are 5 +/- 2 sqrt(5) and their reciprocals.
function fromFifth({n,d,side},{a,b,r,w}) {
  const j=Number(10n*(side>0?n:d-n)/d)
  const square={x:5n,u:j<=2?-2n:2n,r:5n,w:j%2?5n:1n}
  return side*axis(square,{x:a*a+b*b*r,u:2n*a*b,r,w:w*w})
}

function compareEvent(tip,z) {
  const {side,proof,t,d}=tip
  const measured=axis(t,scalar(z))
  ensure(measured,'proxy equals a non-endpoint cut')
  const actual=d===5n || d===10n ? fromFifth(tip,z) :
    fromDisk(proof.orderDisk??proof.disk,z,side) ||
    (proof.orderDisk && fromDisk(proof.disk,z,side))
  ensure(actual,'inconclusive: insufficient disk separation for order')
  ensure(actual===measured,'angular proxy crossed a cut')
}

export function verifyOrder(raw,graph,{gridExponent:base,angles}) {
  const groups=new Map()
  const shift=BigInt(graph.exponent-base)
  ensure(shift>=0n && shift<=8192n,'invalid order grid')
  for (const {source,id,evidence:proof} of angles) {
    const row=raw[source],key=[...row.center,row.radius].join('/')
    if (!groups.has(key)) groups.set(key,{row,halves:[[],[]]})
    const [n,d]=proof.turn.map(BigInt),side=n?sign(d-2n*n):0
    const t=parameter(graph.points[id],row,base,shift,side,n)
    if (side) groups.get(key).halves[Number(side<0)].push({n,d,side,t,proof})
  }
  let adjacent=0,againstCuts=0
  for (const {row,halves} of groups.values()) {
    for (const tips of halves) {
      tips.sort(phaseOrder)
      for (let i=1;i<tips.length;i++) {
        const p=tips[i-1],q=tips[i]
        ensure(axis(p.t,q.t)===phaseOrder(p,q),'same-support tip order')
        adjacent++
      }
    }
    // For a shared arc support, comparing all consecutive tips above
    // also checks equal phases, including different angle units. Only
    // the non-exact tips can move with respect to algebraic events.
    const movable=halves.map(tips=>tips.filter(t=>!t.proof.exact))
    if (!movable[0].length && !movable[1].length) continue
    for (const other of raw) {
      if (other===row) continue
      for (const z of orderEvents(row,other,base)) {
        const side=surd(z.a,z.b,z.r)
        ensure(side && z.w>0n,'invalid half-angle cut')
        for (const tip of movable[Number(side<0)]) {
          compareEvent(tip,z)
          againstCuts++
        }
      }
    }
  }
  return {supports:groups.size,adjacent,againstCuts}
}
