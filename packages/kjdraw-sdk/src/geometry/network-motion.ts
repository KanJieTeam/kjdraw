import type { KJNetworkSource, KJArcEndpointBounds } from './algebraic-boundary.js'
import type { Trim } from './angular-cuts.js'
import type { Point, Value } from './arc-certificate.js'
import { witnessHalfAngleInterval, contactHalfAngleInterval } from './angular-interval.js'
import { auditTangent } from './network-tangent.js'
import { binaryFraction } from './network-source.js'
import { KJValidationError } from '../errors.js'

function fail(reason:string):never {
  throw new KJValidationError('Network motion refused: '+reason,{status:'refused',code:'validation_failed',reason})
}

const quarter=884279719003555n*18n<<1074n
const lowerPi4=0xc90fdaa22168c234c4c6628b80dc1cd129024e088a67cc74020bbea63b139b22n

type TangentCache = Map<string,ReturnType<typeof auditTangent>>

// The builder and the first replay both use angular-interval. Require
// a second derivation of the true direction inside every accepted hull.
// The chart is monotone, so two exact endpoint projections suffice.
function independentTip(cache:TangentCache,rem:bigint,q:number,x:bigint,r:bigint,
    scaled:bigint,den:bigint,bound:NonNullable<ReturnType<Trim['owner']['motionBounds']>>,gridMode=false) {
  const {bits,axisWindow}=bound
  const D=1n<<BigInt(bits)
  let work=Math.min(393216,Math.max(bits,axisWindow?.work??0)+32)
  for (;;) {
    const key=work+':'+rem.toString(16)
    let interval=cache.get(key)
    if (!interval) {
      interval=auditTangent(rem,quarter,work)
      // Limit the lifetime and size even on long sequences of distinct tips.
      if (work<=4096 && cache.size<256) cache.set(key,interval)
    }
    const {lo,hi}=interval,S=1n<<BigInt(work)
    const lower=(scaled-4n*den)*S,upper=(scaled+4n*den)*S
    const a=lo*den*D,b=hi*den*D
    let within=a>=lower && b<=upper
    if (gridMode) {
      // Independent continued-fraction enclosure. Use the actual
      // inverse projection and test the squared chord at both ends.
      const test=(n:bigint)=>(scaled*S-D*n*den)**2n-16n*(S*S+n*n)*(den*den+(scaled/D)**2n)
      const l=test(lo),h=test(hi)
      if (l>0n && h>0n && (scaled*S<a || scaled*S>b)) fail('independent angular displacement')
      within=l<0n && h<0n
    } else if (b<lower || a>upper) fail('independent angular displacement')
    function side(t:bigint,{low,high}:{low:Value;high:Value}) {
      const w=S*S+t*t
      const z=q%2 ? 2n*t*S : S*S-t*t
      const u=x*w+((q===1 || q===2)?-r:r)*z
      return u*low.w<low.a*w ? -1 : u*high.w>high.a*w ? 1 : 0
    }
    const fits=(box:{low:Value;high:Value})=>{
      const a=side(lo,box),b=side(hi,box)
      if (a && a===b) fail('independent angular enclosure')
      return !a && !b
    }
    if (fits(bound) && (!axisWindow || fits(axisWindow)) && within) return
    // The last, audit-only grid is finer than the guaranteed interior
    // margin of every construction window on the binary64 phase lattice.
    // It must never affect placement, contact decisions or output bits.
    if (work===397312) {
      const reason='independent angular isolation budget'
      throw new KJValidationError(reason,{status:'refused',code:'precision_exhausted',reason})
    }
    work=work===393216 ? 397312 : Math.min(393216,2*work)
  }
}

// Check that the actual order interval contains the whole motion, not
// just the reported proxy. Both endpoints are rational on proxy rows.
// Projecting t on a single quadrant is monotone in world x.
function verify(cache:TangentCache,owner:Trim['owner'],p:Point,phase:bigint,x:bigint,y:bigint,r:bigint) {
  const bound=owner.motionBounds(p),q=Number(phase/quarter),rem=phase%quarter
  if (!rem || rem*2n===quarter || rem*3n===quarter || rem*3n===2n*quarter) {
    if (bound) fail('unexpected motion for exact endpoint')
    return
  }
  if (!bound || bound.phase!==phase) fail('missing or displaced angular enclosure')
  const {bits,low,high,axis}=bound
  const rational=(v:Value)=>v.w>0n && !v.b && !v.r
  if (![96,192,384,768,1536,3072,6144,12288,24576].includes(bits) ||
      !rational(low) || !rational(high) || p.w<=0n || p.u || p.v || p.r ||
      low.a*high.w>=high.a*low.w) fail('malformed motion interval')
  const window=bound.axisWindow
  if ((axis===undefined)!==(window===undefined) || (window &&
      (!rational(window.low) || !rational(window.high) ||
       window.low.a*window.high.w>=window.high.a*window.low.w))) fail('malformed axis window')
  const inside=(a:bigint,b:bigint)=>low.a*b<=a*low.w && a*high.w<=high.a*b
  if (!inside(p.x,p.w)) fail('proxy outside motion interval')
  // Undo the quadrant rotation. The reduced denominator of the local
  // half-angle Y/(R+X) must fit the reported output grid. Bounding only
  // the wire weight misses denominators just above 2^bits.
  const limit=1n<<BigInt(bits)
  if (p.w>2n*limit*limit) fail('angular witness denominator')
  let X=p.x-x*p.w,Y=p.y-y*p.w
  for (let i=0;i<q;i++) [X,Y]=[Y,-X]
  const den=r*p.w+X
  if (X<=0n || Y<=0n || Y>=den) fail('invalid witness quadrant')
  let a=den,b=Y
  while (b) [a,b]=[b,a%b]
  if (den>a*limit) fail('angular witness denominator')
  const contains=(n:bigint,d:bigint)=>{
    // cos(theta + q*pi/2), using two products for the difference of squares.
    const den=d*d+n*n
    const num=q%2 ? 2n*n*d : (d-n)*(d+n)
    return inside(x*den+((q===0 || q===3)?r:-r)*num,den)
  }
  let {lo,hi}=witnessHalfAngleInterval(rem,quarter,bits)
  // The search uses this internal precision before evidence is emitted.
  // Prove the proxy lies on the circle and its inverse parameter is
  // within four grid units of BOTH enclosure ends. An interval that
  // merely contains both abscissas does not bound their separation.
  if (Y*Y!==(r*p.w-X)*den) fail('off-circle motion proxy')
  const scaled=Y*limit
  if (!owner.compact && scaled%den!==0n) fail('non-dyadic recovery site')
  if (!owner.grid && (scaled<(hi-4n)*den || scaled>(lo+4n)*den)) fail('motion displacement exceeds search radius')
  let scale=limit
  if ((!lo || hi===scale) && axis===undefined) {
    // An interior compact witness can originate in a coarse cell
    // touching the axis. Independently require a full output-grid unit
    // of clearance on both sides, without using the selector's bounds.
    const f=witnessHalfAngleInterval(rem,quarter,2*bits)
    if (f.lo<scale || scale*scale-f.hi<scale) fail('motion axis')
  } else if (!lo || hi===scale) {
    const start=!lo
    if (axis!==2*q+Number(!start)) fail('motion axis')
    // tan(z) >= z, with a certified lower bound on pi/4. At the
    // opposite axis apply tan(pi/4-z)=(1-tan(z))/(1+tan(z)).
    const m=lowerPi4*(start?rem:quarter-rem),d=quarter<<256n
    // On each side it suffices to contain either certified endpoint.
    // Proxy containment was checked separately above.
    const depth=quarter.toString(2).length-(start?rem:quarter-rem).toString(2).length
    let work=Math.min(Math.max(4*bits,depth+384),49152)
    const target=bound.axisWindow?.work
    if (target===undefined || !Number.isInteger(target) || target<work || target>393216)
      fail('invalid axis comparison precision')
    let {lo:left,hi:right}=witnessHalfAngleInterval(rem,quarter,work)
    while (work<target) {
      const bitsNext=Math.min(393216,work*2)
      if (bitsNext>target) fail('invalid axis comparison precision')
      const next=bitsNext>49152 ? contactHalfAngleInterval(rem,quarter,bitsNext)
                               : witnessHalfAngleInterval(rem,quarter,bitsNext)
      const factor=1n<<BigInt(bitsNext-work)
      left*=factor
      right*=factor
      if (next.lo>left) left=next.lo
      if (next.hi<right) right=next.hi
      work=bitsNext
    }
    if (left>right) fail('inconsistent axis intervals')
    const grid=1n<<BigInt(work)
    if (!(start ? contains(m,d) : contains(lo,scale)) && !contains(left,grid))
      fail('short axis motion interval')
    if (!(start ? contains(hi,scale) : contains(d-m,d+m)) && !contains(right,grid))
      fail('short axis motion interval')
    independentTip(cache,rem,q,x,r,scaled,den,bound,owner.grid)
    return bound
  }
  if (axis!==undefined) fail('unexpected motion axis')
  // Redirected compact witnesses may use an intersection of successive
  // enclosures. Refine the check only if the coarser interval does not fit.
  let work=bits
  for (;;) {
    if (lo>hi) fail('inconsistent phase intervals')
    if (contains(lo,scale) && contains(hi,scale)) {
      independentTip(cache,rem,q,x,r,scaled,den,bound,owner.grid)
      return bound
    }
    if (work>=393216) fail('short interior motion interval')
    const f=work<49152 ? witnessHalfAngleInterval(rem,quarter,2*work)
                       : contactHalfAngleInterval(rem,quarter,2*work)
    lo*=scale
    hi*=scale
    if (lo<f.lo) lo=f.lo
    if (hi>f.hi) hi=f.hi
    scale*=scale
    work*=2
  }
}

// checkSourceBinding has already tied the phase of every endpoint to
// the input. Validate shared points once per owner and exact phase.
export function checkSourceMotion(curves:readonly KJNetworkSource[],exponent:number,
    all:readonly {ring:number;trim?:Trim}[]) {
  type Bound=NonNullable<ReturnType<Trim['owner']['motionBounds']>>
  type Snapshot={owner:Trim['owner'];phase:bigint;point:Point;bound:Bound|undefined}
  const cache:TangentCache=new Map()
  const seen=new Map<Point,Snapshot>()
  const pieces:(Trim & {row:number;ring:number;bits:number})[]=[]
  function lift(n:number) {
    const [k,e]=binaryFraction(n)
    return k<<BigInt(e-exponent)
  }
  for (let row=0;row<all.length;row++) {
    const {ring,trim}=all[row]!
    if (!trim) continue
    const src=curves[ring]!
    if (!('startAngle' in src)) fail('unexpected trim')
    const {owner}=trim
    const inspect=(p:Point,phase:bigint)=>{
      const previous=seen.get(p)
      if (previous) {
        if (previous.phase!==phase || previous.owner!==owner) fail('shared motion phase')
        return
      }
      const b=verify(cache,owner,p,phase,lift(src.center[0]),lift(src.center[1]),lift(src.radius))
      const w=b?.axisWindow
      const bound=b && {...b,low:{...b.low},high:{...b.high},
        ...(w ? {axisWindow:{work:w.work,low:{...w.low},high:{...w.high}}} : {})}
      seen.set(p,{phase,owner,point:{...p},bound})
    }
    inspect(trim.start,trim.fromPhase)
    inspect(trim.end,trim.toPhase)
    pieces.push({...trim,row,ring,bits:owner.bits})
  }

  // Candidate placement is finished before this audit. The partition,
  // contact replay and public evidence must all use the accepted witnesses.
  // Copy numeric fields (including nested rationals), never just the keys of
  // the mutable map. Replaying the expensive angle search here is unnecessary.
  function equal(a:Value,b:Value) {
    return a.a===b.a && a.b===b.b && a.r===b.r && a.w===b.w
  }
  return (bounds:readonly KJArcEndpointBounds[]|undefined)=>{
    for (const [p,{point:q,owner,bound:b}] of seen) {
      if (p.x!==q.x || p.y!==q.y || p.u!==q.u || p.v!==q.v || p.r!==q.r || p.w!==q.w)
        fail('changed angular witness')
      const now=owner.motionBounds(p)
      if (!b || !now) {
        if (b!==now) fail('changed angular enclosure')
        continue
      }
      const a=now.axisWindow,w=b.axisWindow
      if (now.phase!==b.phase || now.bits!==b.bits || now.axis!==b.axis || now.joint!==b.joint ||
          !equal(now.low,b.low) || !equal(now.high,b.high) ||
          (a && w ? a.work!==w.work || !equal(a.low,w.low) || !equal(a.high,w.high) : a!==w))
        fail('changed angular enclosure')
    }
    let index=0
    for (let i=0;i<pieces.length;) {
      const first=pieces[i]!,{ring,bits}=first
      let last
      do {
        last=pieces[i++]!
        const row=all[last.row],t=row?.trim
        if (!t || row.ring!==ring || t.start!==last.start || t.end!==last.end ||
            t.owner!==last.owner || t.index!==last.index ||
            t.fromPhase!==last.fromPhase || t.toPhase!==last.toPhase)
          fail('changed angular piece')
      } while (pieces[i]?.ring===ring)
      const a=seen.get(first.start)!.bound,b=seen.get(last.end)!.bound
      const common=a && b ? Math.min(a.bits,b.bits) : a?.bits??b?.bits??bits
      const different=a && b && a.bits!==b.bits
      const row=bounds?.[index++]
      if (!row || row.source!==ring || row.startExact!==!a || row.endExact!==!b ||
          row.bits!==common || row.startBits!==(different?a.bits:undefined) ||
          row.endBits!==(different?b.bits:undefined))
        fail('changed angular evidence')
    }
    if (index!==(bounds?.length??0)) fail('surplus angular evidence')
  }
}
