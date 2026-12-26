// Replay after the source graph and moving-tip correspondence are
// certified. Test a proposed binary64 against its two exact midpoints,
// independently of how the value was found. One tick is half of the
// least subnormal, so all midpoints are integers, including at zero.
import {binary,chord,circle,covers,ensure,lex,point,sign,surd} from './algebraic-audit-geometry.mjs'

const S=1n<<1075n
function ticks(value) {
  const [m,e]=binary(value)
  return m<<BigInt(e+1075)
}

function roundingError(value,compare,why) {
  const n=ticks(value),side=compare(n)
  if (!side) return 0n
  // At an exact power of two the spacing is halved on the side of
  // smaller magnitude, except in the binade adjoining the subnormals.
  const m=n<0n?-n:n
  const shift=Math.max(0,m.toString(2).length-54)
  let width=1n<<BigInt(shift)
  const even=(m & (2n*width))===0n
  if (shift && side===-sign(n) && !(m&(m-1n))) width>>=1n
  const gap=side*compare(n+BigInt(side)*width)
  ensure(gap<0 || !gap && even,why)
  return width
}

function coordinate(p,exponent,id,value) {
  const a=BigInt(p[id]),b=BigInt(p[id==='x'?'u':'v']),r=BigInt(p.r)
  const shift=BigInt(Math.max(0,1075+exponent)),x=a<<shift,u=b<<shift
  const w=BigInt(p.w)<<BigInt(Math.max(0,-1075-exponent))
  const compare=n=>surd(x-w*n,u,r)
  const cell=roundingError(value,compare,'incorrect coordinate rounding')
  if (cell<=1n) return cell
  // A nearly exact coordinate at a large origin can move far less
  // than half an ULP. Locate the actual absolute error by comparisons
  // in the point's quadratic field. Enclose it from above using eight
  // significant bits, with a minimum quantum of one midpoint tick.
  const delta=x-w*ticks(value),s=BigInt(surd(delta,u,r))
  const above=t=>surd(s*delta-w*t,s*u,r)>0
  let lo=0,hi=cell.toString(2).length-1
  while (lo<hi) {
    const mid=(lo+hi)>>1
    if (above(1n<<BigInt(mid))) lo=mid+1
    else hi=mid
  }
  const step=BigInt(Math.max(0,hi-8))
  let l=hi>8?128:0,h=1<<Math.min(hi,8)
  while (l+1<h) {
    const mid=(l+h)>>1
    if (above(BigInt(mid)<<step)) l=mid
    else h=mid
  }
  return BigInt(h)<<step
}

export function verifyPointRounding(p,exponent,pair) {
  ensure(Array.isArray(pair) && pair.length===2,'rounded coordinate pair')
  return coordinate(p,exponent,'x',pair[0])+coordinate(p,exponent,'y',pair[1])
}

// Sign of (a+b sqrt(r)) + (c+d sqrt(r)) sqrt(s). The two roots may
// belong to the same field. Only opposing terms need a square.
function twoRoots(a,b,c,d,r,s) {
  const left=surd(a,b,r),right=s?surd(c,d,r):0
  if (!left || !right || left===right) return left || right
  return left*surd(a*a+b*b*r-s*(c*c+d*d*r),2n*(a*b-s*c*d),r)
}

function supports(raw,base) {
  const lift=x=>{
    const [m,e]=binary(x)
    return m<<BigInt(e-base)
  }
  return raw.map(row=>{
    if (!Array.isArray(row)) {
      const [x,y]=row.center
      return {s:circle(lift(x),lift(y),1n,lift(row.radius)**2n),turn:row.clockwise?-1:1}
    }
    const [x,y,k,u,v]=row
    if (!k) return null
    return {s:chord(point(lift(x),lift(y)),point(lift(u),lift(v)),k),turn:Math.sign(k)}
  })
}

// A sweep reaches its antipode exactly at |bulge|=1. On each side,
// |P-Q|² / R² = 16 b²/(1+b²)² is strictly monotone in |b|.
// Use the chord length directly, without evaluating the sweep angle.
function compareMagnitude({s,turn},reverse,p,q) {
  const dir=reverse?-turn:turn
  const opposite=point(2n*s.cx*p.w-p.x*s.d,2n*s.cy*p.w-p.y*s.d,
    p.w*s.d,-p.u*s.d,-p.v*s.d,p.r)
  if (!lex(opposite,q)) return z=>sign(S-z)
  const major=covers(s,dir>0?{lo:p,hi:q}:{lo:q,hi:p},opposite)
  const x=p.x*q.w-q.x*p.w,y=p.y*q.w-q.y*p.w
  const u=p.u*q.w,v=p.v*q.w,h=-q.u*p.w,j=-q.v*p.w
  const a=x*x+y*y+(u*u+v*v)*p.r+(h*h+j*j)*q.r
  const b=2n*(x*u+y*v),c=2n*(x*h+y*j),d=2n*(u*h+v*j)
  const radius=s.rr*(p.w*q.w)**2n
  return z=>{
    if (major && z<=S) return 1
    if (!major && z>=S) return -1
    const factor=z & -z
    const g=factor>S?S:factor
    const n=z/g,w=S/g
    const f=(s.d*(n*n+w*w))**2n
    const delta=twoRoots(f*a-16n*n*n*w*w*radius,f*b,f*c,f*d,p.r,q.r)
    return major?-delta:delta
  }
}

function nodesOnGrid(graph,base) {
  const shift=BigInt(graph.exponent-base),lift=x=>BigInt(x)<<shift
  return graph.points.map(({x,y,u,v,r,w})=>
    point(lift(x),lift(y),BigInt(w),lift(u),lift(v),BigInt(r)))
}

function bulgeError(carrier,reverse,p,q,k) {
  if (!carrier) {
    ensure(k===0,'rounded line became circular')
    return 0n
  }
  ensure(Math.sign(k)===(reverse?-carrier.turn:carrier.turn),'incorrect rounded arc direction')
  return roundingError(Math.abs(k),compareMagnitude(carrier,reverse,p,q),'incorrect bulge rounding')
}

// Recheck just the local edge used as a counterexample. Its endpoints
// and signed sweep must be the nearest projections of this very edge.
export function verifyAtomRounding(raw,graph,base,edge,atom) {
  ensure(Array.isArray(atom) && atom.length===5,'invalid rounded atom')
  const {from,to,uses:[{source,reverse}]}=graph.edges[edge]
  const points=[graph.points[from],graph.points[to]],exponent=graph.exponent
  verifyPointRounding(points[0],exponent,atom.slice(0,2))
  verifyPointRounding(points[1],exponent,atom.slice(3))
  const [p,q]=nodesOnGrid({points,exponent},base)
  bulgeError(supports([raw[source]],base)[0],reverse,p,q,atom[2])
}

// A zero or infinite bulge is a refusal only when the exact sweep
// actually lies beyond the appropriate rounding threshold. Both ties
// go to the non-representable arc (zero or the next binade).
export function verifyBulgeRange(raw,graph,base,edge,reason) {
  const {from,to,uses:[{source,reverse}]}=graph.edges[edge]
  const carrier=supports(raw,base)[source],nodes=nodesOnGrid(graph,base)
  ensure(carrier,'bulge refusal for a line')
  const compare=compareMagnitude(carrier,reverse,nodes[from],nodes[to])
  const overflow=((1n<<1024n)-(1n<<970n))*S
  ensure(reason==='bulge underflow' && compare(1n)<=0 ||
    reason==='bulge overflow' && compare(overflow)>=0,'unproved bulge refusal')
}

function dyadic(n,e) {
  if (!n) return {mantissa:'0',exponent:0}
  const low=n & -n
  return {mantissa:String(n/low),exponent:e+low.toString(2).length-1}
}

// Parameterize the atom from A to B by t in [-1,1] in the complex plane:
// P(t) = (A+B)/2 + (B-A) F(b,t), F=(t-i b)/(2(1-i b t)).
// For t=-1,0,1 this gives A, the arc midpoint, B. The argument about
// the center is monotone (a constant plus 2 atan(b t)), also for major
// arcs. |F(c,t)| <= max(1,|c|)/2, and subtracting the fractions gives
// |F(b,t)-F(c,t)| <= |b-c|/2. For rounded bulge c, bound midpoint and
// chord errors by the sum of the endpoint errors divided by two and
// the full sum respectively. Bound the old chord length by the rounded
// L1 length plus that sum. All arithmetic below is integral.
function projectionBound(raw,graph,network,projection,allowUnderflow) {
  const {points,bulges}=projection
  ensure(Array.isArray(points) && points.length===graph.points.length &&
    Array.isArray(bulges) && bulges.length===graph.edges.length,'rounded geometry shape')
  const base=network.gridExponent,nodes=nodesOnGrid(graph,base)
  const carriers=supports(raw,base)
  const endpoints=graph.points.map((p,id)=>verifyPointRounding(p,graph.exponent,points[id]))
  // The atom error above uses 1/(2 S²) units. Use 2^-7216 for the
  // total so 8 R / 2^6144 remains integral for subnormal radii.
  const tips=new Map(network.correspondence.edges.map(({edge,tip})=>[edge,network.angles[tip]]))
  const abs=x=>x<0n?-x:x
  const atoms=[]
  let peak=0n,total=0n
  for (const [edge,{from,to,uses}] of graph.edges.entries()) {
    const {source,reverse}=uses[0],carrier=carriers[source],k=bulges[edge]
    const a=endpoints[from],b=endpoints[to]
    let dk
    if (allowUnderflow && carrier && k===0) {
      // The closed rounding cell at zero is one midpoint tick wide
      // on either side. This flat intermediate may even be a point.
      const compare=compareMagnitude(carrier,reverse,nodes[from],nodes[to])
      ensure(compare(1n)<=0,'unproved bulge underflow')
      dk=1n
    } else dk=bulgeError(carrier,reverse,nodes[from],nodes[to],k)
    let error
    if (!carrier) {
      error=2n*S*(a>b?a:b)
    } else {
      const c=abs(ticks(k))
      const length=abs(ticks(points[from][0])-ticks(points[to][0]))+
        abs(ticks(points[from][1])-ticks(points[to][1]))
      error=(a+b)*(S+(c>S?c:S))+(length+a+b)*dk
    }
    const tip=tips.get(edge)
    let bound=error<<5065n
    if (tip) bound+=ticks(raw[tip.source].radius)<<BigInt(6144-tip.evidence.bits)
    if (bound) atoms.push({edge,rounding:dyadic(error,-2151),upper:dyadic(bound,-7216)})
    if (error>peak) peak=error
    if (bound>total) total=bound
  }
  return {atoms,rounding:dyadic(peak,-2151),upper:dyadic(total,-7216)}
}

export function verifyProjection(raw,graph,network,projection) {
  return projectionBound(raw,graph,network,projection,false)
}

// A distance bound only. An underflowed arc must regain its sign in
// the candidate before any embedding or tangent checks are allowed.
export function verifyRecoveryBase(raw,graph,network,projection) {
  return projectionBound(raw,graph,network,projection,true)
}
