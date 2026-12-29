import type { KJNetworkSource } from './algebraic-boundary.js'
import type { Piece, Point } from './arc-certificate.js'
import type { Trim } from './angular-cuts.js'
import { KJValidationError } from '../errors.js'

function fail(reason:string):never {
  throw new KJValidationError('Network source refused: '+reason,{status:'refused',code:'validation_failed',reason})
}

// Use exact power-of-two scaling, independent of the builder's bit decoder.
// The largest scaled value in the upward loop is strictly below 2^512.
export function binaryFraction(value:number):[bigint,number] {
  if (!Number.isFinite(value)) fail('nonfinite source number')
  if (!value) return [0n,0]
  let x=Math.abs(value),e=0
  while (x<1) { x*=2**512; e-=512 }
  for (let k=512;k>=1;k/=2) {
    const factor=2**k
    if (x>=factor) { x/=factor; e+=k }
  }
  const m=BigInt(x*2**52)
  const zeros=(m&-m).toString(2).length-1
  return [(value<0?-m:m)>>BigInt(zeros),e+zeros-52]
}

type BoundPiece = Piece & {index:number;disk?:boolean;raw:number[];trim?:Trim}

// In the 2^-1074 lattice, 2*Math.PI = 884279719003555 * 2^1027
// units, while a degree turn is 360 * 2^1074 units. Their gcd is
// 5 * 2^1027. This uses the SDK turn convention, not true radians.
const turn=884279719003555n*72n<<1074n, half=turn/2n
function phase(angle:number,degrees:number|undefined) {
  const [m,e]=binaryFraction(degrees??angle)
  const multiplier=degrees===undefined ? 72n<<47n : 884279719003555n/5n
  const v=((m*multiplier)<<BigInt(e+1074))%turn
  return v<0n?v+turn:v
}

function carrier(s:BoundPiece,m:bigint,n:bigint) {
  const {a,b,dx,dy,circle:c}=s
  if (dx!==b.x-a.x || dy!==b.y-a.y || (!dx && !dy)) fail('source direction')
  if (s.m!==m || s.n!==n) fail('source bulge')
  if (!m) {
    if (c!==undefined) fail('unexpected circular support')
    return
  }
  if (!c || c.w<=0n || c.rr<=0n) fail('missing circular support')
  // Resolve the proposed center relative to A in the chord basis D, JD.
  // These two scalar constraints determine both coordinates uniquely.
  const {w,x,y,rr}=c,vx=x-w*a.x,vy=y-w*a.y,dd=dx*dx+dy*dy
  if (2n*(dx*vx+dy*vy)!==w*dd ||
      4n*m*n*(dx*vy-dy*vx)!==w*(n*n-m*m)*dd) fail('source circle center')
  if (vx*vx+vy*vy!==rr || x*x+y*y-w*c.c!==rr) fail('source circle equation')
}

function seam(p:Point,a:Piece['a']) {
  if (p.w<=0n || p.u || p.v || p.r || p.x!==p.w*a.x || p.y!==p.w*a.y)
    fail('wrong angular seam')
}

// Check the records actually consumed by both the builder and the sweep.
// The input array is the normalized, unsplit snapshot of the public call.
export function checkSourceBinding(curves:readonly KJNetworkSource[],exponent:number,all:readonly BoundPiece[]) {
  if (!Number.isInteger(exponent) || exponent>0 || exponent< -1074) fail('source lattice')
  let least=0,cursor=0
  const lift=(x:number)=>{
    const [m,e]=binaryFraction(x)
    if (e<exponent) fail('lossy source lattice')
    if (e<least) least=e
    return m<<BigInt(e-exponent)
  }
  const groups=new Map<string,{owner:Trim['owner'];next:number}>()
  for (const [i,src] of curves.entries()) {
    const take=(index:number)=>{
      const s=all[cursor++]
      if (!s || s.ring!==i || s.index!==index || !Array.isArray(s.raw) || s.raw.length!==5) fail('source row binding')
      return s
    }
    if (!('center' in src)) {
      const s=take(0),{start:a,end:b,bulge}=src
      if (s.disk || s.trim || s.a.x!==lift(a[0]) || s.a.y!==lift(a[1]) ||
          s.b.x!==lift(b[0]) || s.b.y!==lift(b[1])) fail('chord binding')
      const [k,e]=binaryFraction(bulge)
      carrier(s,k<<BigInt(Math.max(e,0)),1n<<BigInt(Math.max(-e,0)))
      const row=s.raw
      if (row[0]!==a[0] || row[1]!==a[1] || row[2]!==bulge || row[3]!==b[0] || row[4]!==b[1])
        fail('native chord row')
      continue
    }

    const [cx,cy]=src.center,radius=src.radius,x=lift(cx),y=lift(cy),r=lift(radius)
    const direction=src.clockwise?-1n:1n
    function diameter(index:number) {
      const s=take(index),offset=index?r:-r
      if (!s.disk || s.a.x!==x+offset || s.b.x!==x-offset || s.a.y!==y || s.b.y!==y)
        fail('diameter binding')
      carrier(s,direction,1n)
      const row=s.raw
      if (row[0]!==cx || row[1]!==cy || row[2]!==radius || row[3]!==Number(direction) || row[4]!==index)
        fail('native circle row')
      return s
    }
    if (!('startAngle' in src)) {
      if (diameter(0).trim || diameter(1).trim) fail('trimmed full circle')
      continue
    }

    // Measure positive travel from the left seam in the requested
    // direction. Boundaries of the two bases are multiples of half.
    const a=phase(src.startAngle,src.startAngleDegrees)
    const b=phase(src.endAngle,src.endAngleDegrees)
    let remaining=(turn+direction*(b-a))%turn,from=a
    if (!remaining) fail('empty angular binding')
    const key=[cx,cy,src.radius].join(',')
    let group=groups.get(key)
    let previous:Point|undefined
    while (remaining>0n) {
      const distance=(turn+half+direction*from)%turn
      const index=Number(distance>=half)
      const limit=half-distance%half,step=limit<remaining?limit:remaining
      const to=(turn+from+direction*step)%turn
      const s=diameter(index),t=s.trim
      if (!t?.owner || !Array.isArray(t.owner.ends) || t.index!==index || t.fromPhase!==from || t.toPhase!==to)
        fail('angular phase binding')
      if (!group) {
        if (t.owner.group!==i) fail('angular group binding')
        group={owner:t.owner,next:0}
        groups.set(key,group)
      }
      const occurrence=group.owner.ends[group.next]
      if (t.owner!==group.owner || !occurrence || occurrence.source!==i ||
          t.start!==(previous??occurrence.start) || (step===remaining && t.end!==occurrence.end))
        fail('angular endpoint binding')
      if (!(from%half)) seam(t.start,s.a)
      if (!(to%half)) seam(t.end,s.b)
      previous=t.end
      from=to
      remaining-=step
    }
    group!.next++
  }
  for (const {owner,next} of groups.values()) if (next!==owner.ends.length) fail('spare angular endpoint')
  if (cursor!==all.length || least!==exponent) fail('source lattice or count')
}

// Verify the exact identity partition after the builder has used it.
// A replacement with a valid ring ID is not a source occurrence.
export function checkRepresentatives(curves:readonly KJNetworkSource[],exponent:number,
    all:readonly BoundPiece[],unique:readonly BoundPiece[],
    copies:ReadonlyMap<BoundPiece,readonly {curve:BoundPiece;flipped:boolean}[]>) {
  checkSourceBinding(curves,exponent,all)
  const remaining=new Set(all)
  if (remaining.size!==all.length) fail('aliased source occurrences')
  let groups=0
  const take=(s:BoundPiece)=>{
    if (!remaining.delete(s)) fail('foreign or repeated representative')
  }
  // For an untrimmed chord the endpoint phases are only meaningful
  // when its duplicate is a horizontal diameter of a native ARC.
  const ends=(s:BoundPiece)=>s.trim ? [s.trim.fromPhase,s.trim.toPhase]
    : s.dx>0n ? [half,0n] : [0n,half]
  for (const s of unique) {
    take(s)
    const rows=copies.get(s)
    if (!rows) continue
    groups++
    for (const {curve:t,flipped} of rows) {
      take(t)
      const a=flipped?t.b:t.a,b=flipped?t.a:t.b
      if (a.x!==s.a.x || a.y!==s.a.y || b.x!==s.b.x || b.y!==s.b.y ||
          s.m!==(flipped?-t.m:t.m) || s.n!==t.n) fail('wrong representative geometry')
      if (s.trim || t.trim) {
        const [p,q]=ends(s),v=ends(t)
        if (p!==v[Number(flipped)] || q!==v[Number(!flipped)]) fail('wrong representative interval')
      }
    }
  }
  if (remaining.size || groups!==copies.size) fail('incomplete source partition')
}
