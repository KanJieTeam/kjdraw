import { auditRadians } from './algebraic-audit-degrees.mjs'
// Replay after network validation. The trigonometric proof establishes that
// each given disk encloses its direction. Only the displacement disk is used
// here, even if ordering a cut required a separate, finer disk.
import {isDeepStrictEqual} from 'node:util'

function check(ok,why) {
  if (!ok) throw new Error('displacement: '+why)
}

// One tick is the smallest positive binary64. The base-2 expansion is
// finite, including for subnormals. Never materialize a physical error as
// a floating-point number or use the grid exponent reported in evidence.
const tickExponent=-1074, maxBits=6144
function ticks(value) {
  check(Number.isFinite(value),'non-finite input')
  const [whole,fraction='']=Math.abs(value).toString(2).split('.')
  const n=BigInt('0b'+whole+fraction)<<BigInt(-tickExponent-fraction.length)
  return value<0 ? -n : n
}

// Check which raw angle the supplied direction describes, including
// degree annotations that differ in phase from their rounded radians.
function phase(row,name,proof,degreeMode) {
  const degrees=row[name+'AngleDegrees']
  const radians=row[name+'Angle']
  check(Number.isFinite(radians) && (degrees===undefined ||
    (Number.isFinite(degrees) && auditRadians(degrees,degreeMode)===radians)),'degree/radian mismatch')
  check(proof.degrees===degrees,'endpoint degrees')
  const period=ticks(degrees===undefined ? 2*Math.PI : 360)
  const angle=ticks(degrees??radians)
  const remainder=(angle%period+period)%period
  let a=period,b=remainder
  while (b) [a,b]=[b,a%b]
  const n=remainder/a,d=period/a
  check(isDeepStrictEqual(proof.turn,[String(n),String(d)]),'endpoint turn')
  return {n,d,exact:8n%d===0n || 12n%d===0n}
}

// Translate the graph point to the raw center and express the offsets and
// radius in ticks with the same denominator. Fold perfect squares before
// deciding whether an endpoint really has an irrational component.
function offset(p,exponent,center,radius) {
  const shift=exponent-tickExponent
  const lift=s=>BigInt(s)<<BigInt(Math.max(0,shift))
  const w=BigInt(p.w)<<BigInt(Math.max(0,-shift)), r=BigInt(p.r)
  check(w>0n && r>=0n,'invalid point')
  let x=lift(p.x)-ticks(center[0])*w,y=lift(p.y)-ticks(center[1])*w
  let u=r && lift(p.u),v=r && lift(p.v)
  if (u || v) {
    let t=1n<<BigInt(Math.ceil(r.toString(2).length/2))
    while (t*t>r) t=(t+r/t)/2n
    if (t*t===r) {
      x+=u*t
      y+=v*t
      u=v=0n
    }
  }
  return {x,y,u,v,r,R:radius*w}
}

// Entries give sign(cos) * 4 cos². A quarter-turn shift gives sine.
// With nonsquare r, (a+b sqrt(r))² is rational only if a*b vanishes.
const octants=[4,2,0,-2,-4,-2,0,2]
const twelfths=[4,3,1,0,-1,-3,-4,-3,-1,0,1,3]
function verifyZero({x,y,u,v,r,R},{n,d},proof) {
  const octant=8n%d===0n
  const table=octant ? octants : twelfths, m=table.length
  const i=Number(n*BigInt(m)/d)
  check((octant ? proof.octant===i && proof.twelfth===undefined :
    proof.twelfth===i && proof.octant===undefined) && proof.disk===undefined &&
    proof.orderDisk===undefined,'exact endpoint evidence')
  function matches(a,b,k) {
    if (a && b) return false
    const square=4n*(a*a+b*b*r)
    return ((a || b)<0n ? -square : square)===BigInt(k)*R*R
  }
  check(matches(x,u,table[i]) && matches(y,v,table[(i+3*m/4)%m]),'nonzero exact endpoint error')
}

function verifyProxy({x,y,u,v,R},bits,proof) {
  check(!u && !v,'irrational proxy')
  check(proof.disk && proof.octant===undefined && proof.twelfth===undefined,'proxy evidence')
  const {precision,cos,sin,radius}=proof.disk
  check(Number.isInteger(precision) && precision>=bits && precision<=24576 &&
    Number.isSafeInteger(radius) && radius>0,'disk scale')
  const coordinate=s=>{
    check(typeof s==='string' && s.length<=16384 && /^-?\d+$/.test(s),'disk coordinate')
    return BigInt(s)
  }
  // Clear the point denominator and 2^precision from
  // |P - (C + R * direction)| + R * diskRadius < 8 R / 2^bits.
  // The remaining budget must be positive before it can be squared.
  const dx=(x<<BigInt(precision))-R*coordinate(cos)
  const dy=(y<<BigInt(precision))-R*coordinate(sin)
  const budget=(R<<BigInt(precision+3-bits))-R*BigInt(radius)
  check(budget>0n && dx*dx+dy*dy<budget*budget,'strict proxy distance')
}

// Compare all upper bounds on one fixed grid of 8 * 2^-maxBits ticks.
// Normalize only when matching the serialized per-arc and union bounds.
function upper(units) {
  if (!units) return {mantissa:'0',exponent:0}
  const factor=units & -units
  const shift=factor.toString(2).length-1
  return {mantissa:String(units/factor),exponent:tickExponent+3-maxBits+shift}
}

const validBits=n=>[96,192,384,768,1536,3072,maxBits].includes(n)
export function verifyDisplacement(raw,graph,{angles,displacement},{degreeMode}={}) {
  const {exponent,points,angleBounds=[]}=graph
  check(Number.isInteger(exponent) && Math.abs(exponent)<=4096,'graph exponent')
  check(Array.isArray(angleBounds) && Array.isArray(angles) &&
    angles.length===2*angleBounds.length,'endpoint count')
  const arcs=[]
  let union=0n
  for (const [source,row] of raw.entries()) {
    if (Array.isArray(row) || !('startAngle' in row)) continue
    const bound=angleBounds[arcs.length],radius=ticks(row.radius)
    check(bound?.source===source && radius>0n && validBits(bound.bits),'arc source or precision')
    if ('startBits' in bound || 'endBits' in bound) {
      const {startBits,endBits}=bound
      check(!bound.startExact && !bound.endExact && validBits(startBits) && validBits(endBits) &&
        startBits!==endBits && Math.min(startBits,endBits)===bound.bits,'mixed precision')
    }
    let maximum=0n
    for (const endpoint of ['start','end']) {
      const entry=angles[2*arcs.length+Number(endpoint==='end')]
      const id=bound[endpoint],bits=bound[endpoint+'Bits']??bound.bits
      check(entry?.source===source && entry.endpoint===endpoint && entry.id===id &&
        Number.isInteger(id) && id>=0 && id<points.length,'endpoint reference')
      const proof=entry.evidence
      const turn=phase(row,endpoint,proof,degreeMode)
      check(proof.bits===bits && proof.exact===turn.exact &&
        bound[endpoint+'Exact']===turn.exact,'endpoint precision or exactness')
      const p=offset(points[id],exponent,row.center,radius)
      if (turn.exact) verifyZero(p,turn,proof)
      else {
        verifyProxy(p,bits,proof)
        const units=radius<<BigInt(maxBits-bits)
        if (units>maximum) maximum=units
      }
    }
    arcs.push({source,upper:upper(maximum)})
    if (maximum>union) union=maximum
  }
  check(arcs.length===angleBounds.length,'arc count')
  check(isDeepStrictEqual(displacement,{arcs,unionUpper:upper(union)}),'physical bounds')
}
