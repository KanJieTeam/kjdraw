import { adaptiveHalfAngleInterval as halfAngleInterval, witnessHalfAngleInterval, contactHalfAngleInterval } from './angular-interval.js'
import { compare, radical, type Point, type Value } from './arc-certificate.js'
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

// At tier k below the single-contact ceiling, charge two initial
// placements, at most 10-k window doublings, and four candidate
// exclusions (including a terminal failure). See adaptive-packing.
export function contactCapacity(bits:number) {
  if (bits===24576) return 1
  // Public tiers are 96 * 2^k. Keep the bottom allowance for smaller
  // internal grids without relying on a floating-point logarithm.
  return 16-Math.max(0,31-Math.clz32(bits/96))
}

type Obstacle = Value & {readonly extra?:readonly Value[]}
type Enclosure = {phase: bigint; bits: number; low: Value; high: Value; axis?:number; axisWindow?:{low:Value;high:Value;work:number}; joint?:symbol; obstacle?:Obstacle|undefined}
export type Trim = {owner: AngularCuts; start: Point; end: Point; index: number; fromPhase: bigint; toPhase: bigint}
// Raised only on an ambiguous 96-bit order in the first dyadic pass.
// It must not be mistaken for a request to change a proxy or its bits.
export class RetryDyadicOrder extends Error {}

export class RefineAngle extends Error {
  constructor(readonly group: number,readonly bits: number,readonly phase?:bigint,readonly obstacle?:Obstacle) { super() }
}

// A convergent is only a proposal. The caller checks the complete hull
// of the chosen rational and a certified fine interval before comparing it.
function convergent(a:bigint,b:bigint,limit:bigint) {
  let u=0n,v=1n,p=1n,q=0n
  while (b) {
    const k=a/b, next=v+k*q
    if (next>limit) break
    ;[u,p]=[p,u+k*p]
    ;[v,q]=[q,next]
    ;[a,b]=[b,a%b]
  }
  return {p,q}
}

// The two Farey neighbours of x/y at order D, or x/y itself.
// Each step keeps bc-ad=1 and removes whole runs of mediants on
// the same side. When b+d>D no admissible fraction lies between.
function neighbours(x:bigint,y:bigint,D:bigint):[bigint,bigint][] {
  let a=0n,b=1n,c=1n,d=1n
  let M=x,N=y-x
  while (M && N && b+d<=D) {
    if (M>=N) {
      const limit=(D-b)/d, k=M/N<limit ? M/N : limit
      a+=k*c
      b+=k*d
      M-=k*N
    } else {
      const limit=(D-d)/b, k=N/M<limit ? N/M : limit
      c+=k*a
      d+=k*b
      N-=k*M
    }
  }
  if (!M) return [[a,b]]
  if (!N) return [[c,d]]
  return [[a,b],[c,d]]
}

// First positive reduced fraction of order D passing a monotone test.
// 0/1 is excluded, 1/1 is the sentinel for an empty interior. The two
// bounds remain Farey neighbours. Jump whole runs of equal decisions
// so a tiny angle does not cost one iteration per denominator.
function firstFraction(D:bigint,accept:(n:bigint,q:bigint)=>boolean) {
  let a=0n,b=1n,c=1n,d=1n
  while (b+d<=D) {
    const right=accept(a+c,b+d)
    const cap=right ? (D-d)/b : (D-b)/d
    const same=(k:bigint)=>right ? accept(c+k*a,d+k*b) : !accept(a+k*c,b+k*d)
    let lo=1n,hi=2n
    while (hi<=cap && same(hi)) { lo=hi; hi*=2n }
    if (hi>cap) hi=cap+1n
    while (lo+1n<hi) {
      const k=(lo+hi)>>1n
      if (same(k)) lo=k
      else hi=k
    }
    if (right) { c+=lo*a; d+=lo*b }
    else { a+=lo*c; b+=lo*d }
  }
  return {n:c,q:d}
}

function rotateAt(q:number,a:bigint,b:bigint):[bigint,bigint] {
  switch(q) {
    case 0: return [a,b]
    case 1: return [-b,a]
    case 2: return [-a,-b]
    default: return [b,-a]
  }
}
function projectAt(x:bigint,y:bigint,radius:bigint,q:number,t:bigint,scale:bigint):Point {
  const w=scale*scale+t*t
  const [dx,dy]=rotateAt(q,scale*scale-t*t,2n*scale*t)
  return {x:x*w+dx*radius,y:y*w+dy*radius,w,u:0n,v:0n,r:0n}
}

// A coarse interval can straddle the first interior grid point. The
// finer grid may certify that neither axis is reachable. Round outward
// back to the original denominator before changing the classification.
function compactCell(rem:bigint,bits:number,d:bigint,cell:{lo:bigint;hi:bigint}) {
  if ((cell.lo!==0n && cell.hi!==d) || cell.hi-cell.lo<2n) return cell
  const fine=witnessHalfAngleInterval(rem,quarter,2*bits)
  if (fine.lo<d || fine.hi>d*(d-1n)) return cell
  const lo=fine.lo/d, hi=(fine.hi+d-1n)/d
  return {lo:lo>cell.lo ? lo : cell.lo,hi:hi<cell.hi ? hi : cell.hi}
}

// Only comparison precision grows. Each step intersects the prior
// enclosure exactly on the finer grid. An event at either endpoint
// still requires refinement, even when a proxy is already on one side.
function contactWindow(lo:bigint,hi:bigint,d:bigint,rem:bigint,bits:number,
    fine:{lo:bigint;hi:bigint},events:readonly Value[],project:(n:bigint,q:bigint)=>Point,
    joint:boolean) {
  let left=fine.lo>lo*d?fine.lo:lo*d
  let right=fine.hi<hi*d?fine.hi:hi*d
  let grid=d*d,work=2*bits
  function separated(a:bigint,b:bigint) {
    const l=xOf(project(a,grid)),r=xOf(project(b,grid))
    if (events.every(e=>{
      const side=compare(l,e)
      return side!==0 && side===compare(r,e)
    })) return {left:a,right:b,grid,l,r}
  }
  let fallback:ReturnType<typeof separated>
  for (;;) {
    if (left>right) return
    if (!joint || work>=4*bits) {
      // Only the top compact tier has the single-event guarantee. Keep
      // the original strict window if the extra guard cannot be cleared.
      // Never feed padding back into the next intersection.
      if (!joint && bits===24576) {
        const guarded=separated(left-2n,right+2n)
        if (guarded) return guarded
        fallback??=separated(left,right)
      } else {
        const raw=separated(left,right)
        if (raw) return raw
      }
    }
    if (work>=393216) return fallback
    const next=work<49152 ? witnessHalfAngleInterval(rem,quarter,2*work)
                          : contactHalfAngleInterval(rem,quarter,2*work)
    left*=grid
    right*=grid
    if (left<next.lo) left=next.lo
    if (right>next.hi) right=next.hi
    grid*=grid
    work*=2
  }
}

// Search the original output cell with fixed or moving neighbours
// around the midpoint of the tightest permitted enclosure. A feasible
// interval containing the enclosure also contains that midpoint. If
// it contains any fraction of order D, it contains a neighbour.
function bracket(lo:bigint,hi:bigint,d:bigint,rem:bigint,bits:number,
    fine:{lo:bigint;hi:bigint},obstacle:Obstacle|undefined,project:(n:bigint,q:bigint)=>Point,
    previous?:Value,upper=false,next?:Value) {
  const events=obstacle ? [obstacle,...(obstacle.extra??[])] : []
  const window=contactWindow(lo,hi,d,rem,bits,fine,events,project,true)
  if (!window) return
  const {left,right,grid,l,r}=window
  for (const [n,q] of neighbours(left+right,2n*grid,d)) {
    if (n<=0n || n>=q || n*d<lo*q || n*d>hi*q) continue
    const point=project(n,q)
    const start=n*grid<left*q ? xOf(point) : l
    const end=n*grid>right*q ? xOf(point) : r
    if (previous && compare(start,previous)!==(upper ? -1 : 1)) continue
    if (next && compare(end,next)!==(upper ? 1 : -1)) continue
    if (events.every(e=>{
      const side=compare(start,e)
      return side!==0 && side===compare(end,e)
    })) return {point,start,end}
  }
}

// Any two tips on the same directed semicircle are ordered by x.
// All comparisons against support events require strict separation.
// Jointly ranked tips may share motion intervals if their true and
// represented orders on this same quadrant coincide.
export class AngularCuts {
  private readonly bounds=new WeakMap<Point,Enclosure>()
  readonly ends: {source:number;start:Point;end:Point}[]=[]
  private readonly points=new Map<string,Point>()
  constructor(readonly group:number,readonly bits:number,private readonly x:bigint,
      private readonly y:bigint,private readonly radius:bigint,
      private readonly precision?:ReadonlyMap<string,number>,private readonly limit=6144,
      readonly compact=false,private readonly ranks?:ReadonlyMap<string,number>,
      private readonly obstacles?:ReadonlyMap<string,Obstacle>,readonly occupied=false,
      private readonly deferDyadic=false,readonly adjacent=false,readonly grid=false) {}

  // Full dyadic recovery runs only on a fresh, unindexed family. A
  // stationary barrier must be strictly outside the closed movement.
  // Two moving tips may overlap if their orders agree at both ends.
  schedule(events:readonly Point[]) {
    const bits=this.limit,D=1n<<BigInt(bits),joint=Symbol()
    const halves:Value[][]=[[],[]]
    for (const p of [...events,...this.points.values()]) {
      if (this.bounds.has(p)) continue
      const side=radical(p.y-this.y*p.w,p.v,p.r)
      if (side) halves[side>0 ? 0 : 1]!.push(xOf(p))
    }
    for (const list of halves) list.sort(compare)
    const byPhase=[...this.points.values()].flatMap(p=>{
      const e=this.bounds.get(p)
      return e ? [{p,e}] : []
    }).sort((a,b)=>a.e.phase<b.e.phase ? -1 : a.e.phase>b.e.phase ? 1 : 0)
    const pick=(phase:bigint,previous:bigint,isolated:boolean)=>{
      const q=Number(phase/quarter),rem=phase%quarter
      const list=halves[q<2 ? 0 : 1]!
      const raw=halfAngleInterval(rem,quarter,bits)
      const axis=raw.lo===0n ? 2*q : raw.hi===D ? 2*q+1 : undefined
      const near=rem<quarter-rem ? rem : quarter-rem
      const depth=quarter.toString(2).length-near.toString(2).length
      const preferred=(raw.lo+raw.hi)>>1n
      const startWork=Math.min(49152,Math.max(4*bits,axis===undefined ? 0 : depth+384))
      // If the whole first enclosure is clear, it already proves motion
      // and displacement. A seam still needs its dedicated window.
      let work=isolated && axis===undefined && raw.lo<raw.hi ? bits : startWork
      let {lo,hi}=work===bits ? raw : witnessHalfAngleInterval(rem,quarter,work)
      const project=(n:bigint,d:bigint)=>projectAt(this.x,this.y,this.radius,q,n,d)
      const stop=(reason:string):never=>{
        throw new KJValidationError(reason,{status:'refused',code:'precision_exhausted',reason})
      }
      for (;;) {
        const S=1n<<BigInt(work)
        const low=xOf(project(q<2?hi:lo,S)),high=xOf(project(q<2?lo:hi,S))
        let l=0,r=list.length
        while (l<r) {
          const i=(l+r)>>>1
          if (compare(list[i]!,low)<0) l=i+1
          else r=i
        }
        const before=list[l-1],after=list[l]
        let unresolved=lo<=0n || hi>=S || (after!==undefined && compare(after,high)<=0)
        if (work===bits) {
          if (!unresolved && preferred>previous)
            return {q,low,high,axis,work,sites:[preferred],preferred}
          work=startWork
          ;({lo,hi}=witnessHalfAngleInterval(rem,quarter,work))
          continue
        }
        // An isolated tip cannot displace a neighbour. The full interval
        // spans at most four grid units, so each of its sites passes the
        // strict chord test. Prefer the same winner as the reverse pass.
        if (!unresolved && isolated) {
          let choice:bigint|undefined
          for (let m=raw.lo;m<=raw.hi;m++) {
            if (m<=previous || m>=D) continue
            const x=xOf(project(m,D))
            if ((before && compare(x,before)<=0) || (after && compare(x,after)>=0)) continue
            if (choice===undefined || m<=preferred) choice=m
            if (m>=preferred) break
          }
          if (choice!==undefined)
            return {q,low,high,axis,work,sites:[choice],preferred}
        }
        const sites:bigint[]=[]
        // Chord length is 2R |t-m/D| / sqrt((1+t^2)(1+(m/D)^2)).
        // Every admissible integer satisfies |m-Dt|<8. Do not infer
        // distance from the chart width alone near its upper pole.
        if (!unresolved) for (let m=raw.lo-7n;m<=raw.hi+7n;m++) {
          if (m<=previous || m>=D) continue
          const x=xOf(project(m,D))
          if ((before && compare(x,before)<=0) || (after && compare(x,after)>=0)) continue
          const gap=(n:bigint)=>(m*S-D*n)**2n*D*D-16n*(S*S+n*n)*(D*D+m*m)
          const left=gap(lo),right=gap(hi)
          if (left<0n && right<0n) sites.push(m)
          else if (left<=0n || right<=0n || (m*S>=D*lo && m*S<=D*hi)) {
            unresolved=true
            break
          }
        }
        if (!unresolved) {
          if (!sites.length) return stop('no ordered dyadic site on angular support')
          return {q,low,high,axis,work,sites,preferred}
        }
        if (work>=393216) return stop('undecided dyadic site at comparison limit')
        const next=Math.min(2*work,393216)
        const fine=next>49152 ? contactHalfAngleInterval(rem,quarter,next)
                               : witnessHalfAngleInterval(rem,quarter,next)
        const shift=BigInt(next-work)
        lo<<=shift
        hi<<=shift
        if (fine.lo>lo) lo=fine.lo
        if (fine.hi<hi) hi=fine.hi
        if (lo>=hi) return stop('inconsistent angular isolation bounds')
        work=next
      }
    }
    // Greedy prefix minima leave the largest possible suffix. The reverse
    // pass moves each tip toward the previous midpoint while preserving
    // the prefix minima and the next already chosen site.
    let last=-1,previous=0n
    // dt/dphase >= pi/(4*quarter). A gap of 22*quarter/D
    // separates even the two open eight-site candidate windows.
    // At 1536 bits a single phase step is already sufficient.
    const separated=(gap:bigint)=>bits>=1536 || gap*D>=22n*quarter
    const rows=byPhase.map(({p,e},i)=>{
      const q=Number(e.phase/quarter)
      const isolated=(!i || separated(e.phase-byPhase[i-1]!.e.phase)) &&
        (i+1===byPhase.length || separated(byPhase[i+1]!.e.phase-e.phase))
      const row=pick(e.phase,q===last ? previous : 0n,isolated)
      last=q
      previous=row.sites[0]!
      return {p,e,...row}
    })
    let next=D
    last=-1
    for (let i=rows.length-1;i>=0;i--) {
      const {p,e,q,low,high,axis,work,sites,preferred}=rows[i]!
      if (q!==last) next=D
      let m=sites[0]!
      for (const s of sites) if (s<next && s<=preferred) m=s
      if (m>=next) throw new RefineAngle(this.group,bits,e.phase)
      next=m
      last=q
      Object.assign(p,projectAt(this.x,this.y,this.radius,q,m,D))
      const x=xOf(p)
      this.bounds.set(p,{phase:e.phase,bits,joint,
        low:compare(low,x)<0 ? low : x,high:compare(high,x)>0 ? high : x,
        ...(axis===undefined ? {} : {axis,axisWindow:{work,low,high}})})
    }
  }

  // The first pass collects distinct phases because split() interns by
  // exact phase. A second pass is needed only where multiple tips would
  // take the same innermost grid point. Rank outwards from each axis.
  private axisGroups?:Map<number,bigint[]>
  axisRanks() {
    if (this.ranks || !this.axisGroups) return
    let result:Map<string,number>|undefined
    for (const [group,phases] of this.axisGroups) {
      if (phases.length<2) continue
      result??=new Map<string,number>()
      const direction=group%2 ? -1 : 1
      phases.sort((a,b)=>a===b?0:a<b?-direction:direction)
      for (const [rank,phase] of phases.entries()) result.set(phase.toString(16),rank)
    }
    return result
  }

  // All trims (including reversed uses) still reference these unindexed
  // points. Keep the true-angle window and extend only the proxy end
  // of each hull. A false result discards this entire trial before use.
  applyAxisRanks(plan:ReadonlyMap<string,number>) {
    if (this.ranks || !this.axisGroups || !plan.size) return false
    const d=1n<<BigInt(this.limit)
    for (const [key,rank] of plan) {
      if (rank===0) continue
      const p=this.points.get(key),e=p && this.bounds.get(p)
      if (!p || !e || e.axis===undefined || !e.axisWindow || e.bits!==this.limit) return false
      const den=d-BigInt(rank)
      if (2n*den<d || den>=d) return false
      const start=e.axis%2===0,q=e.axis>>1
      const decreasing=(q<2)===start
      // The rank-zero proxy must already lie beyond the comparison
      // window, away from the pole. Otherwise use the two-pass builder.
      const old=xOf(p)
      if (decreasing ? compare(old,e.axisWindow.low)>=0 : compare(old,e.axisWindow.high)<=0) return false
      const next=projectAt(this.x,this.y,this.radius,q,start ? 1n : den-1n,den)
      const v=xOf(next)
      if (compare(v,old)!==(decreasing ? -1 : 1)) return false
      Object.assign(p,next)
      if (decreasing) e.low=v
      else e.high=v
    }
    delete this.axisGroups
    return true
  }

  // Disjoint motion hulls can be impossible even when a simultaneous
  // order-preserving motion exists. Only use this fallback within one
  // quadrant at the compact ceiling. All external obstacles stay fixed.
  private synchronize(at:(i:number)=>Point,first:number,last:number,upper:boolean,
      before:Value|undefined,after:Value|undefined) {
    const bits=this.limit,d=1n<<BigInt(bits)
    const dir=upper ? -1 : 1
    const quadrant=Number(this.bounds.get(at(first))!.phase/quarter)
    const project=(n:bigint,q:bigint)=>projectAt(this.x,this.y,this.radius,quadrant,n,q)
    const rows:{p:Point;e:Enclosure;left:bigint;right:bigint;grid:bigint;n:bigint;q:bigint}[]=[]
    // A leftmost assignment leaves at least as much room for each
    // suffix as every other assignment. Test upper bounds afterwards.
    for (let j=first;j<last;j++) {
      const p=at(j),e=this.bounds.get(p)!,rem=e.phase%quarter
      const {lo,hi}=compactCell(rem,bits,d,halfAngleInterval(rem,quarter,bits))
      const fine=witnessHalfAngleInterval(rem,quarter,2*bits)
      const events=e.obstacle ? [e.obstacle,...(e.obstacle.extra??[])] : []
      const window=contactWindow(lo,hi,d,rem,bits,fine,events,project,true)
      if (!window) throw new RefineAngle(this.group,bits,e.phase)
      const {left,right,grid,l,r}=window
      let lower=before,higher=after
      for (const event of events) {
        if (compare(l,event)===dir) {
          if (!lower || compare(event,lower)===dir) lower=event
        } else if (compare(event,r)===dir) {
          if (!higher || compare(higher,event)===dir) higher=event
        } else throw new RefineAngle(this.group,bits,e.phase)
      }
      if ((lower && compare(l,lower)!==dir) || (higher && compare(higher,r)!==dir))
        throw new RefineAngle(this.group,bits,e.phase)
      const prev=rows[rows.length-1]
      const {n,q}=firstFraction(d,(a,b)=>a*d>=lo*b && (!prev || a*prev.q>prev.n*b) &&
        (!lower || compare(xOf(project(a,b)),lower)===dir))
      if (n>=q || n*d>hi*q || (higher && compare(higher,xOf(project(n,q)))!==dir))
        throw new RefineAngle(this.group,bits,e.phase)
      rows.push({p,e,left,right,grid,n,q})
    }
    // Moving a chosen fraction toward the enclosed midpoint can only
    // shrink its motion. Stay strictly below the final successor.
    const joint=Symbol()
    for (let j=rows.length-1;j>=0;j--) {
      const row=rows[j]!,next=rows[j+1]
      const {p,e,left,right,grid}=row
      const sum=left+right
      if (2n*row.n*grid<sum*row.q) {
        const back=firstFraction(d,(a,b)=>2n*(b-a)*grid<=sum*b &&
          (!next || (b-a)*next.q<next.n*b))
        row.n=back.q-back.n
        row.q=back.q
      }
      const {n,q}=row
      Object.assign(p,project(n,q))
      const start=n*grid<left*q ? xOf(p) : xOf(project(left,grid))
      const end=n*grid>right*q ? xOf(p) : xOf(project(right,grid))
      e.low=upper?end:start
      e.high=upper?start:end
      e.joint=joint
    }
  }

  // Before indexing the points, jointly resolve overlapping interior
  // hulls at the compact limit. Walk in increasing local parameter order.
  // A gap > 16*quarter/D separates even the original cells: dt/dphase
  // is at least pi/(4*quarter) and each cell has width at most 4/D.
  resolveJoint(points:readonly Point[],upper:boolean) {
    if (!this.compact || this.limit>=24576 || points.length<2) return
    const bits=this.limit,d=1n<<BigInt(bits)
    const at=(i:number)=>points[upper ? points.length-1-i : i]!
    const eligible=(i:number)=>{
      const e=this.bounds.get(at(i))
      return e?.bits===bits && e.axis===undefined ? e : undefined
    }
    // Exact cuts and ranked axis tips stay fixed in this pass. Respect
    // the facing end of their motion hull even for a singleton cluster.
    // A coarser non-axis neighbour can still move. Let orderedHalf
    // request its refinement if the final intervals overlap.
    const frontier=(i:number,before:boolean)=>{
      if (i<0 || i>=points.length) return
      const p=at(i),e=this.bounds.get(p)
      if (!e) return xOf(p)
      if (e.axis!==undefined) return upper===before ? e.low : e.high
    }
    for (let i=0;i<points.length;) {
      const first=i,head=eligible(i++)
      if (!head) continue
      let tail=head, conflict=false
      while (i<points.length) {
        const next=eligible(i)
        if (!next || next.phase/quarter!==head.phase/quarter ||
            (next.phase-tail.phase)*d>16n*quarter) break
        if (upper ? compare(tail.low,next.high)<=0 : compare(tail.high,next.low)>=0)
          conflict=true
        tail=next
        i++
      }
      let previous=frontier(first-1,true)
      const next=frontier(i,false)
      if (previous && compare(upper ? head.high : head.low,previous)!==(upper ? -1 : 1))
        conflict=true
      if (next && compare(upper ? tail.low : tail.high,next)!==(upper ? 1 : -1))
        conflict=true
      if (!conflict) continue
      // Shrinking any feasible placement toward the certified midpoint
      // to its nearest bounded neighbour can only shrink its hull. Taking
      // the first feasible neighbour leaves maximal room for the suffix.
      for (let j=first;j<i;j++) {
        const p=at(j),e=this.bounds.get(p)!,rem=e.phase%quarter
        const {lo,hi}=compactCell(rem,bits,d,halfAngleInterval(rem,quarter,bits))
        const fine=witnessHalfAngleInterval(rem,quarter,2*bits)
        const q=Number(e.phase/quarter)
        const choice=bracket(lo,hi,d,rem,bits,fine,e.obstacle,
          (n,s)=>projectAt(this.x,this.y,this.radius,q,n,s),previous,upper,j===i-1 ? next : undefined)
        if (!choice) {
          if (i-first<2) throw new RefineAngle(this.group,bits,e.phase)
          this.synchronize(at,first,i,upper,frontier(first-1,true),next)
          break
        }
        // No graph keys have been created yet. Trims and reversed copies
        // already share this interned point, so preserve its identity.
        Object.assign(p,choice.point)
        e.low=upper ? choice.end : choice.start
        e.high=upper ? choice.start : choice.end
        previous=choice.end
      }
    }
  }

  /** @internal Build a proposal for one already interned non-axis tip.
   * v increases with decreasing x on every quadrant. The two lower
   * quadrants therefore use the complemented local tangent parameter. */
  rankedSite(p:Point) {
    const e=this.bounds.get(p)
    if (!e || e.axis!==undefined || !this.compact || !this.occupied) return
    const q=Number(e.phase/quarter),bits=this.limit
    const work=Math.min(4*bits,49152),grid=1n<<BigInt(work),D=1n<<BigInt(bits)
    const fine=witnessHalfAngleInterval(e.phase%quarter,quarter,work)
    const left=q<2 ? fine.lo : grid-fine.hi
    const right=q<2 ? fine.hi : grid-fine.lo
    const lo=left*D/grid,hi=(right*D+grid-1n)/grid
    if (left>right || lo<=0n || hi>=D || hi-lo>4n) return
    const project=(n:bigint,d:bigint)=>projectAt(this.x,this.y,this.radius,q,q<2?n:d-n,d)
    const high=xOf(project(left,grid)),low=xOf(project(right,grid))
    return {
      q,low,high,lo,hi,
      cellLow:xOf(project(hi,D)),cellHigh:xOf(project(lo,D)),
      x:(n:bigint,d:bigint)=>xOf(project(n,d)),
      place:(n:bigint,d:bigint,joint:symbol)=>{
        if (d<1n || d>D || n*D<lo*d || n*D>hi*d) return false
        const next=project(n,d),x=xOf(next)
        const a=compare(x,low)<0 ? x : low,b=compare(x,high)>0 ? x : high
        if (compare(a,b)>=0) return false
        Object.assign(p,next)
        this.bounds.set(p,{phase:e.phase,bits,low:a,high:b,joint})
        return true
      }
    }
  }

  motionBounds(p:Point):Readonly<Enclosure>|undefined { return this.bounds.get(p) }
  proxyBits(p:Point) { return this.bounds.get(p)?.bits }

  order(a: Point,b: Point,cmp=compare) {
    const l=this.bounds.get(a), r=this.bounds.get(b)
    if (!l && !r) return cmp(xOf(a),xOf(b))
    if (l && r && l.phase===r.phase) return 0
    if (l && r && ((l.axis!==undefined && l.axis===r.axis) ||
        (l.joint!==undefined && l.joint===r.joint))) {
      const actual=(l.phase<r.phase)===(l.phase<half) ? 1 : -1
      if (cmp(xOf(a),xOf(b))===actual) return actual
      throw new RefineAngle(this.group,l.bits,l.phase)
    }
    if (cmp(l?.high??xOf(a),r?.low??xOf(b))<0) return -1
    if (cmp(l?.low??xOf(a),r?.high??xOf(b))>0) return 1
    // Either comparison interval may already have been refined to
    // isolate an endpoint close to a quadrant. A smaller retry would
    // reproduce both intervals. Refine the coarser uncertain endpoint.
    const tip=l && r ? (l.bits<=r.bits ? l : r) : (l??r)!
    if (this.deferDyadic && !this.compact && tip.bits===96 && this.limit===96)
      throw new RetryDyadicOrder()
    // A conflict with a stationary event permits one rebuild on the
    // opposite adjacent site. Never change an already indexed endpoint.
    if (this.adjacent && !this.compact && !this.occupied && tip.bits===this.limit &&
        !(l && r) && tip.axis===undefined && !tip.obstacle)
      throw new RefineAngle(this.group,tip.bits,tip.phase,xOf(l?b:a))
    // Two crowded phases on a chart may need the same lower site.
    // Try advancing the later phase, then reconstruct and check all pairs.
    if (this.adjacent && !this.compact && !this.occupied && tip.bits===this.limit &&
        l && r && l.phase/quarter===r.phase/quarter) {
      const later=l.phase>r.phase ? l : r
      if (later.axis===undefined && !later.obstacle)
        throw new RefineAngle(this.group,later.bits,later.phase,xOf(later===l?b:a))
    }
    // Use only the constraints actually applied to this point. A retry
    // scan may already have queued more constraints for the next pass.
    if (this.compact && tip.bits===this.limit && !(l && r)) {
      const prior=tip.obstacle,event=xOf(l?b:a)
      const axis=tip.axisWindow
      if (tip.axis!==undefined && (!axis || cmp(event,axis.low)<0 || cmp(event,axis.high)>0 ||
          cmp(event,xOf(l?a:b))===0)) throw new RefineAngle(this.group,tip.bits,tip.phase)
      if (!prior) throw new RefineAngle(this.group,tip.bits,tip.phase,event)
      // A contact can narrow the certified window without eliminating
      // the proxy. Keep prior events even when the proxy stays fixed.
      const extra=prior.extra??[]
      if (1+extra.length<contactCapacity(tip.bits) && [prior,...extra].every(e=>cmp(e,event)!==0))
        throw new RefineAngle(this.group,tip.bits,tip.phase,{...prior,extra:[...extra,event]})
    }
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
      const rotate=(a:bigint,b:bigint)=>rotateAt(q,a,b)
      if (!rem) {
        const [dx,dy]=rotate(radius,0n)
        return {x:x+dx,y:y+dy,w:1n,u:0n,v:0n,r:0n}
      }
      if (rem*2n===quarter) {
        const [u,v]=rotate(radius,radius)
        return {x:2n*x,y:2n*y,w:2n,u,v,r:2n}
      }
      if (3n*rem===quarter || 3n*rem===2n*quarter) {
        // cos(30掳) and sin(60掳) are sqrt(3)/2. A line through
        // the rational coordinate must cut at this exact endpoint.
        const first=3n*rem===quarter
        const [dx,dy]=rotate(first?0n:radius,first?radius:0n)
        const [u,v]=rotate(first?radius:0n,first?0n:radius)
        return {x:2n*x+dx,y:2n*y+dy,w:2n,u,v,r:3n}
      }
      if (this.grid) {
        // Distinct placeholders keep all original uses by identity.
        // No order, coordinate or index is consumed until schedule().
        const p=projectAt(this.x,this.y,this.radius,q,1n,2n)
        this.bounds.set(p,{phase,bits:this.limit,low:xOf(p),high:xOf(p)})
        return p
      }
      // A near-quadrant tip may need thousands of bits even if every
      // other tip is well separated. Isolate only this phase first.
      let bits=Math.max(this.bits,this.precision?.get(key)??0)
      let d=1n<<BigInt(bits)
      let {lo,hi}=halfAngleInterval(rem,quarter,bits)
      while (lo<=0n || hi>=d) {
        if (bits>=this.limit) {
          if (this.compact) {
            ;({lo,hi}=compactCell(rem,bits,d,{lo,hi}))
            break
          }
          // At the cap a boundary cell can still have an interior dyadic
          // midpoint. Opt-in recovery may also use the first interior site.
          const midpoint=(lo+hi)>>1n
          if (bits===this.limit && !this.ranks &&
              (midpoint===(lo===0n ? 1n : d-1n) ||
               (this.adjacent && lo===0n && hi===1n))) break
          throw new RefineAngle(this.group,bits,phase)
        }
        bits*=2
        d=1n<<BigInt(bits)
        ;({lo,hi}=halfAngleInterval(rem,quarter,bits))
      }
      const project=(t:bigint,scale=d)=>projectAt(x,y,radius,q,t,scale)
      if (lo===0n || hi===d) {
        // Keep the selected interior grid point and enclose the true tip
        // strictly off the axis. tan(z) >= z. At the other end use
        // tan(pi/4-z) = (1-tan(z))/(1+tan(z)). The certified lower
        // bound for pi/4 is checked by algebraic-compact-proof.py.
        const start=lo===0n, scale=quarter<<256n
        const axis=2*q+Number(!start)
        if (this.compact && !this.ranks) {
          const groups=this.axisGroups??=new Map<number,bigint[]>()
          const members=groups.get(axis)
          if (members) members.push(phase)
          else groups.set(axis,[phase])
        }
        const den=d-BigInt(this.ranks?.get(key)??0)
        if (2n*den<d || den>d) throw new RefineAngle(this.group,bits,phase)
        const m=(start?rem:quarter-rem)*0xc90fdaa22168c234c4c6628b80dc1cd129024e088a67cc74020bbea63b139b22n
        const p=project(start?1n:den-1n,den)
        const a=xOf(start?(m*den<scale?project(m,scale):p):
            (lo*den>d*(den-1n)?p:project(lo)))
        const b=xOf(start?(hi*den<d?p:project(hi)):
            (2n*m*den<scale+m?project(scale-m,scale+m):p))
        // Intersect the coarse motion with a finer enclosure enlarged
        // to include the same ranked proxy. Never round onto the axis.
        const depth=quarter.toString(2).length-(start?rem:quarter-rem).toString(2).length
        let work=Math.min(Math.max(4*bits,depth+384),49152)
        const obstacle=this.obstacles?.get(key)
        const events=obstacle ? [obstacle,...(obstacle.extra??[])] : []
        const increasing=q===2 || q===3
        let grid=1n<<BigInt(work)
        let {lo:left,hi:right}=witnessHalfAngleInterval(rem,quarter,work)
        for (;;) {
          if (left>right) throw new RefineAngle(this.group,bits,phase)
          const u=xOf(project(increasing?left:right,grid))
          const v=xOf(project(increasing?right:left,grid))
          // Resolve only uncertainty about the true endpoint. An event
          // on the motion to the ranked proxy still fails in order().
          if (events.every(z=>compare(z,u)<0 || compare(z,v)>0)) {
            const proxy=xOf(p)
            const l=increasing?a:b,h=increasing?b:a
            const min=compare(proxy,u)<0?proxy:u,max=compare(proxy,v)>0?proxy:v
            const low=compare(l,min)>0?l:min,high=compare(h,max)<0?h:max
            if (compare(low,high)>=0) throw new RefineAngle(this.group,bits,phase)
            this.bounds.set(p,{phase,bits,axis,low,high,obstacle,axisWindow:{low:u,high:v,work}})
            break
          }
          if (work>=393216) throw new RefineAngle(this.group,bits,phase)
          const more=Math.min(2*work,393216),shift=BigInt(more-work)
          const next=more<=49152 ? witnessHalfAngleInterval(rem,quarter,more)
                                 : contactHalfAngleInterval(rem,quarter,more)
          left<<=shift
          right<<=shift
          if (left<next.lo) left=next.lo
          if (right>next.hi) right=next.hi
          grid<<=shift
          work=more
        }
        return p
      }
      // Stereographic parameter t = tan(local_angle/2). The derivative
      // of the unit vector has norm 2/(1+t虏). Width <= 4/2^bits implies
      // a positional error <= radius * 2^(3-bits), with no world rounding.
      let midpoint=(lo+hi)>>1n
      const redirect=this.adjacent && !this.compact && bits===this.limit && this.obstacles?.has(key)
      if (redirect) {
        if (hi-lo===1n) midpoint=hi
        else if (hi-lo===2n) {
          const work=Math.min(4*bits,49152)
          const fine=witnessHalfAngleInterval(rem,quarter,work)
          const center=midpoint<<BigInt(work-bits)
          if (fine.hi<=center) midpoint=lo
          else if (fine.lo>=center) midpoint=hi
          else throw new RefineAngle(this.group,bits,phase)
        } else throw new RefineAngle(this.group,bits,phase)
        if (midpoint<=0n || midpoint>=d) throw new RefineAngle(this.group,bits,phase)
      }
      let p=project(midpoint), a=xOf(project(lo)), b=xOf(project(hi))
      if (!this.compact && !this.deferDyadic && bits===this.limit) {
        // The proxy stays on its original grid. At 96 bits the extra
        // pass is on demand, so resolve close contacts on a 384-bit
        // grid. Its padded interval is inside the padded 192-bit one.
        const work=this.adjacent ? Math.min(4*bits,49152) : bits===96 ? 384 : 2*bits
        const fine=witnessHalfAngleInterval(rem,quarter,work)
        const scale=1n<<BigInt(work), factor=scale/d, center=midpoint*factor
        const left=fine.lo-2n, right=fine.hi+2n
        if (left>lo*factor) a=left>=center ? xOf(p) : xOf(project(left,scale))
        if (right<hi*factor) b=right<=center ? xOf(p) : xOf(project(right,scale))
      }
      if (this.compact) {
        const fine=witnessHalfAngleInterval(rem,quarter,2*bits), scale=d*d
        const {p:n,q:den}=convergent(fine.lo+fine.hi,2n*scale,d)
        const obstacle=this.obstacles?.get(key)
        if (obstacle?.extra) {
          const choice=bracket(lo,hi,d,rem,bits,fine,obstacle,project)
          if (!choice) throw new RefineAngle(this.group,bits,phase)
          p=choice.point
          a=choice.start
          b=choice.end
        } else if (obstacle) {
          const window=contactWindow(lo,hi,d,rem,bits,fine,[obstacle],project,false)
          if (!window) throw new RefineAngle(this.group,bits,phase)
          // In quadrants 0 and 1 the abscissa decreases with t.
          const towardHigh=(compare(window.l,obstacle)<0)===(q<2)
          p=project(towardHigh?hi:lo)
          // The guard can extend past the selected cell endpoint.
          a=lo*window.grid<window.left*d && !towardHigh ? xOf(p) : window.l
          b=hi*window.grid>window.right*d && towardHigh ? xOf(p) : window.r
        }
        // Require containment in the original open-quadrant enclosure.
        // The finer enclosure and the rational need not contain each other.
        else {
          const use=den>0n && den<=d && lo*den<=n*d && n*d<=hi*den &&
            lo*d<=fine.lo && fine.hi<=hi*d
          if (use) p=project(n,den)
          if (this.limit===24576 || use) {
            // Give a second, independently rounded interval room on both
            // sides of the true direction, including the midpoint fallback.
            const pad=this.limit===24576 ? 2n : 0n
            const left=(fine.lo>lo*d ? fine.lo : lo*d)-pad
            const right=(fine.hi<hi*d ? fine.hi : hi*d)+pad
            if (left>=right || left<=0n || right>=scale) throw new RefineAngle(this.group,bits,phase)
            const u=use ? n : (lo+hi)>>1n,v=use ? den : d
            a=xOf(u*scale<left*v?p:project(left,scale))
            b=xOf(u*scale>right*v?p:project(right,scale))
          }
        }
      }
      const obstacle=this.obstacles?.get(key)
      this.bounds.set(p,compare(a,b)<0 ? {phase,bits,low:a,high:b,obstacle} : {phase,bits,low:b,high:a,obstacle})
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
