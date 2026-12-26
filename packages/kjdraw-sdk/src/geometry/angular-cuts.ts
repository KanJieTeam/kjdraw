import { halfAngleInterval } from './angular-interval.js'
import { compare, type Point, type Value } from './arc-certificate.js'
import { dyadic } from './planar-certificate.js'
import { KJValidationError } from '../errors.js'

// The SDK encodes one turn as the binary64 value 2*Math.PI. Take the
// remainder on the exact dyadic grid, even for negative subnormal angles.
function units(angle: number) {
  const [m,e]=dyadic(angle)
  return m<<BigInt(e+1074)
}
// Embed both turn conventions in one integral lattice. This lets a
// 45-degree endpoint share its vertex with PI/4 without rounding thirds.
const radianTurn=units(2*Math.PI), degreeTurn=units(360)
function gcd(a: bigint,b: bigint): bigint {
  while (b) [a,b]=[b,a%b]
  return a
}
const common=gcd(radianTurn,degreeTurn)
const radianScale=degreeTurn/common, degreeScale=radianTurn/common
const turn=radianTurn*radianScale, half=turn/2n, quarter=turn/4n
const phaseOf=(radians:number,degrees?:number)=>
  degrees===undefined ? units(radians)*radianScale : units(degrees)*degreeScale
const mod=(x: bigint)=>(x%turn+turn)%turn
const xOf=(p: Point): Value=>({a:p.x,b:p.u,r:p.r,w:p.w})

export const normalizedArcPhase = (radians: number, degrees?: number) => mod(phaseOf(radians,degrees))

type Enclosure = {phase: bigint; bits: number; low: Value; high: Value}
export type Trim = {owner: AngularCuts; start: Point; end: Point; index: number; fromPhase: bigint; toPhase: bigint}
export class RefineAngle extends Error {
  constructor(readonly group: number,readonly bits: number,readonly phase?:bigint) { super() }
}

// Any two tips on the same directed semicircle are ordered by x. A
// proxy is safe only when every order comparison with a support event
// or another tip is strict for the entire enclosing interval.
export class AngularCuts {
  private readonly bounds=new WeakMap<Point,Enclosure>()
  readonly ends: {source:number;start:Point;end:Point}[]=[]
  private readonly points=new Map<string,Point>()
  constructor(readonly group:number,readonly bits:number,private readonly x:bigint,
      private readonly y:bigint,private readonly radius:bigint,
      private readonly precision?:ReadonlyMap<string,number>) {}

  proxyBits(p:Point) { return this.bounds.get(p)?.bits }

  order(a: Point,b: Point) {
    const l=this.bounds.get(a), r=this.bounds.get(b)
    if (!l && !r) return compare(xOf(a),xOf(b))
    if (l && r && l.phase===r.phase) return 0
    if (compare(l?.high??xOf(a),r?.low??xOf(b))<0) return -1
    if (compare(l?.low??xOf(a),r?.high??xOf(b))>0) return 1
    // Either comparison interval may already have been refined to
    // isolate an endpoint close to a quadrant. A smaller retry would
    // reproduce both intervals. Refine the coarser uncertain endpoint.
    const tip=l && r ? (l.bits<=r.bits ? l : r) : (l??r)!
    throw new RefineAngle(this.group,tip.bits,tip.phase)
  }

  split(source:number, startAngle:number, endAngle:number, clockwise:boolean,
      startDegrees?:number, endDegrees?:number): Trim[] {
    const {x,y,radius}=this
    const start=normalizedArcPhase(startAngle,startDegrees), end=normalizedArcPhase(endAngle,endDegrees)
    if (start===end) {
      const reason='ARC requires a nonzero partial sweep'
      throw new KJValidationError(reason,{status:'refused',code:'invalid_input',reason})
    }
    const construct=(phase: bigint,key: string): Point=>{
      const q=Number(phase/quarter), rem=phase%quarter
      const rotate=(a:bigint,b:bigint):[bigint,bigint]=>{
        switch(q) {
          case 0: return [a,b]
          case 1: return [-b,a]
          case 2: return [-a,-b]
          default: return [b,-a]
        }
      }
      if (!rem) {
        const [dx,dy]=rotate(radius,0n)
        return {x:x+dx,y:y+dy,w:1n,u:0n,v:0n,r:0n}
      }
      if (rem*2n===quarter) {
        const [u,v]=rotate(radius,radius)
        return {x:2n*x,y:2n*y,w:2n,u,v,r:2n}
      }
      if (3n*rem===quarter || 3n*rem===2n*quarter) {
        // cos(30°) and sin(60°) are sqrt(3)/2. A line through
        // the rational coordinate must cut at this exact endpoint.
        const first=3n*rem===quarter
        const [dx,dy]=rotate(first?0n:radius,first?radius:0n)
        const [u,v]=rotate(first?radius:0n,first?0n:radius)
        return {x:2n*x+dx,y:2n*y+dy,w:2n,u,v,r:3n}
      }
      // A near-quadrant tip may need thousands of bits even if every
      // other tip is well separated. Isolate only this phase first.
      let bits=Math.max(this.bits,this.precision?.get(key)??0)
      let d=1n<<BigInt(bits)
      let {lo,hi}=halfAngleInterval(rem,quarter,bits)
      while (lo<=0n || hi>=d) {
        if (bits===6144) throw new RefineAngle(this.group,bits)
        bits*=2
        d=1n<<BigInt(bits)
        ;({lo,hi}=halfAngleInterval(rem,quarter,bits))
      }
      const project=(t: bigint): Point=>{
        const w=d*d+t*t
        const [dx,dy]=rotate(d*d-t*t,2n*d*t)
        return {x:x*w+dx*radius,y:y*w+dy*radius,w,u:0n,v:0n,r:0n}
      }
      // Stereographic parameter t = tan(local_angle/2). The derivative
      // of the unit vector has norm 2/(1+t²). Width <= 4/2^bits implies
      // a positional error <= radius * 2^(3-bits), with no world rounding.
      const p=project((lo+hi)>>1n), a=xOf(project(lo)), b=xOf(project(hi))
      this.bounds.set(p,compare(a,b)<0 ? {phase,bits,low:a,high:b} : {phase,bits,low:b,high:a})
      return p
    }
    const point=(angle: bigint): Point=>{
      const phase=mod(angle)
      // Typical phases on the 2^-1074 grid share hundreds of low zero
      // bits. Use all significant digits as the key to avoid pathological
      // BigInt map lookups on long chains. The encoding is lossless.
      const key=phase.toString(16)
      let p=this.points.get(key)
      if (!p) {
        p=construct(phase,key)
        this.points.set(key,p)
      }
      return p
    }
    const a=point(start), b=point(end)
    this.ends.push({source,start:a,end:b})
    // Split at the horizontal diameter only. A major arc can visit
    // the same half twice, so the two disjoint trims share a half ID.
    const finish=clockwise ? start-mod(start-end) : start+mod(end-start)
    let position=start, tip=a
    const parts: Trim[]=[]
    while (position!==finish) {
      const seam=clockwise ? position-(mod(position)%half||half) : position+half-mod(position)%half
      const stop=clockwise ? (seam>finish?seam:finish) : (seam<finish?seam:finish)
      const next=stop===finish ? b : point(stop)
      // The lower unwrapped phase belongs to this piece even at a
      // seam. Decide direction before rounding so the family can
      // certify all neighbouring tips together, including tiny sweeps.
      const upper=mod(clockwise ? stop : position)<half
      const index=Number(upper!==clockwise)
      parts.push({owner:this,start:tip,end:next,index,fromPhase:mod(position),toPhase:mod(stop)})
      position=stop
      tip=next
    }
    return parts
  }

  evidence(find: (p:Point)=>number) {
    return this.ends.map(({source,start,end})=>{
      const a=this.bounds.get(start),b=this.bounds.get(end)
      // Preserve the conservative common bound for existing readers.
      const bits=a && b ? Math.min(a.bits,b.bits) : a?.bits??b?.bits??this.bits
      return {
        source,start:find(start),end:find(end),bits,
        startExact:!a,endExact:!b,
        ...(a && b && a.bits!==b.bits ? {startBits:a.bits,endBits:b.bits} : {}),
      }
    })
  }
}
