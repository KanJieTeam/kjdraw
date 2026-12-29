import type { KJAlgebraicNetwork, KJNetworkSource } from './algebraic-boundary.js'
import { compare, radical, sign } from './network-order.js'
import { type Point, type Value } from './arc-certificate.js'
import { adaptiveHalfAngleInterval, witnessHalfAngleInterval, contactHalfAngleInterval } from './angular-interval.js'
import { binaryFraction as dyadic } from './network-source.js'
import { KJValidationError } from '../errors.js'

// This replay starts with the original unsplit source and the wire graph.
// It never receives the builder's pieces, cuts, parameters or copy table.
function fail(reason:string):never {
  throw new KJValidationError('Network cover refused: '+reason,{status:'refused',code:'validation_failed',reason})
}

type Circle = {x:bigint;y:bigint;w:bigint;rr:bigint;cw:boolean}
type Line = {x:bigint;y:bigint;dx:bigint;dy:bigint}
type Position = {half:number;x:Value}

function same(p:Point,x:bigint,y:bigint) {
  return !radical(p.x-p.w*x,p.u,p.r) && !radical(p.y-p.w*y,p.v,p.r)
}

// Independently recover the center from the perpendicular bisector.
// rr is the squared radius multiplied by the square of w.
function support(s:KJNetworkSource,lift:(x:number)=>bigint):Circle|Line {
  if ('center' in s) {
    const r=lift(s.radius)
    return {x:lift(s.center[0]),y:lift(s.center[1]),w:1n,rr:r*r,cw:s.clockwise}
  }
  const x=lift(s.start[0]),y=lift(s.start[1]),dx=lift(s.end[0])-x,dy=lift(s.end[1])-y
  if (!s.bulge) return {x,y,dx,dy}
  const [k,e]=dyadic(Math.abs(s.bulge))
  const m=k<<BigInt(Math.max(e,0)),n=1n<<BigInt(Math.max(-e,0))
  const cw=s.bulge<0, w=4n*m*n,h=(cw?-1n:1n)*(n*n-m*m)
  const a=w*dx/2n-h*dy,b=w*dy/2n+h*dx
  return {x:x*w+a,y:y*w+b,w,rr:a*a+b*b,cw}
}

function position(c:Circle|Line,p:Point):Position {
  if ('dx' in c) {
    const x=p.x-p.w*c.x,y=p.y-p.w*c.y
    if (radical(c.dx*y-c.dy*x,c.dx*p.v-c.dy*p.u,p.r)) fail('off line')
    // The directed dot product is strictly increasing along a line.
    return {half:0,x:{a:c.dx*x+c.dy*y,b:c.dx*p.u+c.dy*p.v,r:p.r,w:p.w}}
  }
  const x=p.x*c.w-p.w*c.x,y=p.y*c.w-p.w*c.y,u=p.u*c.w,v=p.v*c.w
  if (radical(x*x+y*y+(u*u+v*v)*p.r-c.rr*p.w*p.w,2n*(x*u+y*v),p.r)) fail('off circle')
  // Start at the left seam. The right seam belongs to the return half.
  const side=radical(y,v,p.r)
  const half=side ? Number((side<0)===c.cw) : Number(radical(x,u,p.r)>0)
  return {half,x:{a:p.x,b:p.u,r:p.r,w:p.w}}
}

function order(a:Position,b:Position) {
  return a.half-b.half || (a.half?-1:1)*compare(a.x,b.x)
}

// A non-special endpoint is a rational point in its local quadrant.
// Recover the squared parameter denominator from the reduced cosine,
// independently of the motion audit's y/(R+x) calculation. For coprime
// 0<n<q the cosine is (q²-n²)/(q²+n²). The common divisor is 2 if both
// are odd, 1 otherwise. Only the former yields an even reduced numerator.
function checkTipBudget(x:bigint,y:bigint,u:bigint,v:bigint,rad:bigint,R:bigint,D:bigint) {
  // An intersection can give a rational location another encoding.
  // Active radical coefficients require a square radicand. A rational
  // parameter cannot generate either irrational coordinate.
  if (rad && (u || v)) {
    let root=1n<<BigInt(Math.ceil(rad.toString(2).length/2))
    for (;;) {
      const next=(root+rad/root)>>1n
      if (next>=root) break
      root=next
    }
    if (root*root!==rad) fail('irrational angular witness')
    x+=u*root
    y+=v*root
  }
  let a=R,b=x
  while (b) [a,b]=[b,a%b]
  const numerator=x/a,denominator=R/a
  const q2=(numerator+denominator)>>(numerator&1n)
  if (q2>D*D) fail('published angular denominator')
  return {x,y}
}

// Independently reduce the given turn fraction without the phase lattice.
function tip(p:Point,c:Circle,r:bigint,angle:number,degrees:number|undefined,exact:boolean,bits:number) {
  const [a,e]=dyadic(degrees??angle), [b,f]=dyadic(degrees===undefined?2*Math.PI:360)
  const d=b<<BigInt(Math.max(0,f-e)),n=a<<BigInt(Math.max(0,e-f))
  const phase=(n%d+d)%d, q=Number(4n*phase/d), rem=4n*phase%d
  let x=p.x-c.x*p.w,y=p.y-c.y*p.w,u=p.u,v=p.v
  for (let i=0;i<q;i++) {
    ;[x,y]=[y,-x]
    ;[u,v]=[v,-u]
  }
  const R=p.w*r
  const special=!rem || rem*2n===d || rem*3n===d || rem*3n===2n*d
  if (exact!==special || radical(x,u,p.r)<=0 || radical(y,v,p.r)<0) fail('wrong angular quadrant or exactness')
  if (special) {
    const bad=!rem ? radical(y,v,p.r) : rem*2n===d ? radical(x-y,u-v,p.r) :
      rem*3n===d ? radical(2n*y-R,2n*v,p.r) : radical(2n*x-R,2n*u,p.r)
    if (bad) fail('wrong exact angular tip')
  } else {
    // Invert the projection, t = y/(r+x). The entire true enclosure
    // must be within four grid units of the returned point.
    const {lo,hi}=adaptiveHalfAngleInterval(rem,d,bits),D=1n<<BigInt(bits)
    const side=(k:bigint)=>radical(D*y-k*(R+x),D*v-k*u,p.r)
    if (!radical(y,v,p.r)) fail('wrong angular displacement')
    const rational=checkTipBudget(x,y,u,v,p.r,R,D)
    if (side(hi-4n)<0 || side(lo+4n)>0) {
      // The four-site rule is sufficient but not necessary for the
      // public chord bound. For a wider move require a dyadic arc site,
      // then compare the unit dot product with 1-32/D^2.
      // A rational location may have equivalent square-radical
      // encodings. Normalize both coordinates before checking it.
      const {x,y}=rational
      if ((D*y)%(R+x) || x*x+y*y!==R*R) fail('wrong angular displacement')
      let work=2*bits
      for (;;) {
        const z=work>49152 ? contactHalfAngleInterval(rem,d,work)
                           : witnessHalfAngleInterval(rem,d,work)
        const S=1n<<BigInt(work)
        const margin=(t:bigint)=>D*D*(x*(S*S-t*t)+2n*y*S*t)-(D*D-32n)*R*(S*S+t*t)
        const a=margin(z.lo),b=margin(z.hi)
        if (a>0n && b>0n) break
        if (a<0n && b<0n && (y*S<z.lo*(R+x) || y*S>z.hi*(R+x))) fail('wrong angular displacement')
        if (work>=393216) {
          const reason='directed chord comparison budget'
          throw new KJValidationError(reason,{status:'refused',code:'precision_exhausted',reason})
        }
        work=Math.min(2*work,393216)
      }
    }
  }
  // Rotate the phase origin to the left seam in traversal direction.
  return {n:(2n*(c.cw?d-phase:phase)+d)%(2n*d),d,q,rem}
}

type Tip = {rem:bigint;d:bigint;id:number;q:number}

// Per-tip displacement alone cannot detect a swap inside a cluster
// narrower than one output grid unit. Check the joint order as well.
function checkTips(tips:Tip[],points:Point[]) {
  const byPhase=(a:Tip,b:Tip)=>sign(a.rem*b.d-b.rem*a.d)
  tips.sort(byPhase)
  const x=(id:number):Value=>{
    const p=points[id]!
    return {a:p.x,b:p.u,r:p.r,w:p.w}
  }
  for (let i=1;i<tips.length;i++) {
    const a=tips[i-1]!,b=tips[i]!
    if (!byPhase(a,b)) {
      if (a.id!==b.id) fail('split equal angular phases')
    } else if (compare(x(a.id),x(b.id))!==(a.q<2?1:-1)) fail('wrong same-circle phase order')
  }
}

function sameEdge(a:Circle|Line,b:Circle|Line,reversed:boolean) {
  // Two distinct common endpoints already fix the line, or the radius
  // once centers agree. The orientation excludes complementary arcs.
  if ('dx' in a) return 'dx' in b && ((a.dx*b.dx+a.dy*b.dy<0n)===reversed)
  return !('dx' in b) && a.x*b.w===b.x*a.w && a.y*b.w===b.y*a.w && (a.cw!==b.cw)===reversed
}

function coefficient(s:string):bigint {
  if (typeof s!=='string' || !/^(0|-?[1-9][0-9]*)$/.test(s)) fail('invalid point encoding')
  return BigInt(s)
}

// Endpoints and native diameter seams have already been identified in
// the original directed traversal. Every other vertex must be shared by
// at least two distinct supports. A common point fixes the radius for
// equal centers and the line for parallel directions.
function checkJoinedVertices(g:KJAlgebraicNetwork,supports:(Line|Circle)[],state:Int32Array) {
  function visit(vertex:number,id:number) {
    const prior=state[vertex]!
    if (prior<0) return
    if (!prior) { state[vertex]=id+1; return }
    const a=supports[prior-1]!,b=supports[id]!
    if ('dx' in a ? !('dx' in b) || a.dx*b.dy!==b.dx*a.dy :
        'dx' in b || a.x*b.w!==b.x*a.w || a.y*b.w!==b.y*a.w) state[vertex]=-1
  }
  for (const e of g.edges) {
    const id=e.uses[0]!.source
    visit(e.from,id)
    visit(e.to,id)
  }
  for (const v of state) if (v!==-1) fail('unjustified joined vertex')
}

export function checkDirectedCover(g:KJAlgebraicNetwork,curves:readonly KJNetworkSource[],original?:readonly Point[]):Point[] {
  if (g.sources!==curves) fail('source table changed')
  const lift=(value:number)=>{
    const [m,e]=dyadic(value)
    if (e<g.exponent) fail('inexact coordinate scale')
    return m<<BigInt(e-g.exponent)
  }
  const supports=curves.map(s=>support(s,lift))
  // Bind the published table to the exact input of the embedding audit.
  // A different point on the same arc can still satisfy a local tip bound.
  if (original && original.length!==g.points.length) fail('changed point count')
  const points=g.points.map((p,i)=>{
    const value={x:coefficient(p.x),y:coefficient(p.y),u:coefficient(p.u),v:coefficient(p.v),w:coefficient(p.w),r:coefficient(p.r)}
    if (!original) return value
    const q=original[i]
    if (!q || q.x!==value.x || q.y!==value.y || q.u!==value.u || q.v!==value.v ||
        q.w!==value.w || q.r!==value.r) fail('changed encoded point')
    return q
  })
  for (const p of points) if (p.w<=0n || p.r<0n) fail('invalid homogeneous point')
  // Count first so even a drawing with millions of coincident uses
  // needs only two vertex indices and one half code per directed step.
  const offsets=new Uint32Array(curves.length+1)
  let total=0
  for (const {from,to,uses} of g.edges) {
    const first=uses[0]
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || !first ||
        from<0 || to<0 || from>=points.length || to>=points.length || from===to) fail('invalid edge')
    for (const {source,reverse,half} of uses) {
      const c=supports[source]
      if (!Number.isSafeInteger(source) || !c || typeof reverse!=='boolean' ||
          (half!==undefined && half!==0 && half!==1) ||
          !sameEdge(c,supports[first.source]!,reverse!==first.reverse)) fail('different directed supports')
      if (++total>0xffffffff) fail('source use index capacity')
      offsets[source+1]=offsets[source+1]!+1
    }
  }
  for (let i=1;i<offsets.length;i++) offsets[i]=offsets[i]!+offsets[i-1]!
  const starts=new Uint32Array(total),ends=new Uint32Array(total),halves=new Uint8Array(total)
  const cursor=offsets.slice()
  for (const {from,to,uses} of g.edges) for (const {source,reverse,half} of uses) {
    const k=cursor[source]!
    cursor[source]=k+1
    starts[k]=reverse?to:from
    ends[k]=reverse?from:to
    halves[k]=half??2
  }
  // Zero means no successor. A successful source walk consumes and
  // clears all of its slots before any other source can reuse them.
  const next=new Uint32Array(points.length)
  const groups=new Map<string,Tip[]>()
  const joined=original?undefined:new Int32Array(points.length)
  let boundIndex=0
  for (const [i,s] of curves.entries()) {
    const c=supports[i]!,lo=offsets[i]!,hi=offsets[i+1]!
    let remaining=hi-lo
    for (let k=lo;k<hi;k++) {
      const v=starts[k]!
      if (next[v]) fail('branch in source path')
      next[v]=k+1
    }
    const full='center' in s && !('startAngle' in s)
    let start:number, end:number|undefined
    if ('startAngle' in s) {
      const bound=g.angleBounds?.[boundIndex++]
      if (!bound || bound.source!==i || 'dx' in c) fail('missing angular evidence')
      start=bound.start
      end=bound.end
      const a=points[start],b=points[end],r=lift(s.radius)
      const sb=bound.startBits??bound.bits,eb=bound.endBits??bound.bits
      const valid=(k:number)=>[96,192,384,768,1536,3072,6144,12288,24576].includes(k)
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || !a || !b || !valid(sb) || !valid(eb) || Math.min(sb,eb)!==bound.bits)
        fail('invalid angular evidence')
      const left=tip(a,c,r,s.startAngle,s.startAngleDegrees,bound.startExact,sb)
      const right=tip(b,c,r,s.endAngle,s.endAngleDegrees,bound.endExact,eb)
      const record=(t:ReturnType<typeof tip>,id:number)=>{
        // Number strings round-trip, and signed zero denotes one center.
        const key=[s.center[0],s.center[1],s.radius,t.q].join(',')
        const item={rem:t.rem,d:t.d,q:t.q,id}
        const group=groups.get(key)
        if (group) group.push(item)
        else groups.set(key,[item])
      }
      record(left,start)
      record(right,end)
      const direction=sign(left.n*right.d-right.n*left.d)
      if (!direction || direction!==Math.sign(order(position(c,a),position(c,b))))
        fail('wrong angular seam crossing')
    } else {
      const x='center' in s?lift(s.center[0])-lift(s.radius):lift(s.start[0])
      const y=lift('center' in s?s.center[1]:s.start[1])
      let k=lo
      while (k<hi && !same(points[starts[k]!]!,x,y)) k++
      if (k===hi) fail('missing initial source point')
      start=starts[k]!
      if (full) end=start
    }

    if (joined) joined[start]=-1
    const origin=position(c,points[start]!)
    let current=start,pos=origin,wrapped=false
    // Strict progress in one unwrapped revolution. A single cycle is
    // allowed only for a complete circle, ending at the left seam.
    do {
      const k=next[current]!-1
      if (k<lo || k>=hi || halves[k]!==('center' in s?pos.half:2)) fail('missing or mislabeled source interval')
      next[current]=0
      remaining--
      current=ends[k]!
      const after=position(c,points[current]!)
      if ('center' in s && pos.half===after.half && order(pos,after)>=0) fail('backward half interval')
      if ('center' in s && pos.half!==after.half) {
        const x=lift(s.center[0])+(pos.half? -1n:1n)*lift(s.radius)
        if (!same(points[current]!,x,lift(s.center[1]))) fail('unsplit diameter crossing')
        if (joined) joined[current]=-1
      }
      const rel=order(after,origin)
      const last=full && current===start
      const wrap=rel<0 || last
      if ((!rel && !last) || (wrapped && !wrap) || (wrapped===wrap && order(pos,after)>=0))
        fail('nonmonotone source interval')
      wrapped=wrap
      pos=after
    } while (current!==end && remaining)
    if (remaining || (end!==undefined && current!==end)) fail('incomplete source path')
    if (!('center' in s) && !same(points[current]!,lift(s.end[0]),lift(s.end[1]))) fail('wrong terminal source point')
    if (joined) joined[current]=-1
  }
  if ((g.angleBounds?.length??0)!==boundIndex) fail('surplus angular evidence')
  for (const tips of groups.values()) if (tips.length>1) checkTips(tips,points)
  if (joined) checkJoinedVertices(g,supports,joined)
  return points
}
