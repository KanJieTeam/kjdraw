// Offline symmetric Hausdorff bounds on a particular replayed drawing.
// B is the verified nearest projection (possibly collapsed), C the
// candidate, X the original trace including any moving tips. The sweep
// proof supplies dH(X,B) <= prior. A point of B far from every atom of C,
// or vice versa, witnesses a lower bound on dH(B,C). Paired displacement
// gives an upper bound only. Use the triangle inequality in both directions.
import assert from 'node:assert/strict'
import {binary} from './algebraic-audit-geometry.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {refineDrift,replayDrift} from './algebraic-audit-sweep-refine.mjs'
import {coverUpper} from './algebraic-audit-sweep-coverage.mjs'
import {traceTrial,verifyTraceCover} from './algebraic-audit-sweep-trace-cover.mjs'

const abs=n=>n<0n?-n:n
const lift=([n,e],unit)=>n<<BigInt(e-unit)
const ticks=(d,u)=>lift([BigInt(d.mantissa),d.exponent],u)
function dyadic(n,e) {
  if (!n) return {mantissa:'0',exponent:0}
  const step=n&-n
  return {mantissa:String(n/step),exponent:e+step.toString(2).length-1}
}

function atlas(graph,images,unit) {
  assert.ok(Array.isArray(graph.edges) && graph.edges.length,'empty trace')
  return images.map(image=>{
    assert.equal(image.bulges.length,graph.edges.length)
    const points=Array.from(image.points,pair=>{
      assert.ok(Array.isArray(pair) && pair.length===2,'invalid point')
      return Array.from(pair,x=>lift(binary(x),unit))
    })
    return Array.from(graph.edges,({from,to},i)=>{
      assert.ok(Number.isSafeInteger(from) && Number.isSafeInteger(to) &&
        points[from] && points[to],'invalid endpoint')
      const [x,y]=points[from],[X,Y]=points[to]
      const [m,e]=binary(image.bulges[i])
      const p=m<<BigInt(Math.max(0,e)),q=1n<<BigInt(Math.max(0,-e))
      return {sx:x+X,sy:y+Y,dx:X-x,dy:Y-y,p,q}
    })
  })
}

// In complex coordinates, twice a point of the stroke is
// A+B + (B-A)(qt-ip)/(q-ipt), -1 <= t <= 1, with bulge p/q.
// This covers lines, major arcs and zero chords with the same formula.
function point({sx,sy,dx,dy,p,q},num,den) {
  const m=BigInt(num),n=BigInt(den)
  const w=q*q*n*n+p*p*m*m,u=(q*q+p*p)*m*n,v=p*q*(m*m-n*n)
  return [sx*w+dx*u-dy*v,sy*w+dy*u+dx*v,2n*w]
}

// Clear the positive denominator in |stroke(t) - P|^2 >= r^2.
// For a t^2 + 2 b t + c check both endpoints and the minimum at
// -b/a only when the parabola opens upward and that point is interior.
function outside({sx,sy,dx,dy,p,q},[X,Y,W],r,bits=0n) {
  const x=sx*W-2n*X,y=sy*W-2n*Y
  const u=q*x+p*W*dy,v=q*y-p*W*dx
  const h=p*y+q*W*dx,k=q*W*dy-p*x
  const d=(2n*r*W)**2n
  // r is expressed in units 2^-bits times the coordinate grid.
  const shift=2n*bits
  const a=((h*h+k*k)<<shift)-d*p*p,b=abs(u*h+v*k)<<shift
  const c=((u*u+v*v)<<shift)-d*q*q
  if (!r) return a+c>2n*b && (a<=b || a*c>b*b)
  return a+c>=2n*b && (a<=b || a*c>=b*b)
}

function validate(w,curves) {
  const {side,edge,numerator,denominator}=w
  assert.deepEqual(w,{side,edge,numerator,denominator})
  assert.ok((side===0 || side===1) && Number.isSafeInteger(edge) &&
    edge>=0 && edge<curves[side].length,'invalid separation atom')
  if (typeof denominator==='string') {
    // A rational in a very narrow gap can require more than 53 bits.
    // Require canonical strings as a pair, and retain the original
    // numeric representation for small fractions.
    assert.ok(typeof numerator==='string' && numerator.length<=32769 &&
      denominator.length<=32768 && /^-?[1-9][0-9]*$/.test(numerator) &&
      /^[1-9][0-9]*$/.test(denominator),'invalid separation parameter')
    let a=abs(BigInt(numerator)),b=BigInt(denominator)
    assert.ok(b>BigInt(Number.MAX_SAFE_INTEGER) && a<=b,'invalid separation parameter')
    while (b) [a,b]=[b,a%b]
    assert.equal(a,1n,'unreduced separation parameter')
  } else {
    assert.ok(Number.isSafeInteger(numerator) && Number.isSafeInteger(denominator) &&
      denominator>0 && Math.abs(numerator)<=denominator,'invalid separation parameter')
  }
  return point(curves[side][edge],numerator,denominator)
}

// Independent of the search mesh. A single separating point suffices,
// but every atom of the opposite drawing must pass the quadratic test.
export function verifySeparation(graph,base,candidate,witness,radius) {
  assert.ok(typeof radius?.mantissa==='string' && /^[1-9][0-9]*$/.test(radius.mantissa) &&
    Number.isSafeInteger(radius.exponent) && Math.abs(radius.exponent)<=8192,'invalid radius')
  const r=BigInt(radius.mantissa)
  assert.deepEqual(radius,dyadic(r,radius.exponent))
  const unit=Math.min(-1074,radius.exponent)
  const curves=atlas(graph,[base,candidate],unit),P=validate(witness,curves)
  const limit=ticks(radius,unit)
  assert.ok(curves[1-witness.side].every(c=>outside(c,P,limit)),'unproved separation')
}

// The mesh only finds a witness. Failure to find one leaves zero as
// the lower bound. Search on a smaller exact grid than the checker.
function separate(graph,base,candidate,upper) {
  const images=[base,candidate],steps=36
  let unit=upper.exponent-steps
  for (const image of images) for (const [x,y] of image.points)
    unit=Math.min(unit,binary(x)[1],binary(y)[1])
  const curves=atlas(graph,images,unit)
  const delta=ticks(upper,unit)>>BigInt(steps)
  let best=0n,witness=null,seed=null,bits=0n
  function attempt(side,edge,numerator,denominator) {
    const P=point(curves[side][edge],numerator,denominator)
    const far=i=>curves[1-side].every(c=>outside(c,P,i*delta,bits))
    if (!delta) return
    if (!far(best+1n)) {
      if (!best && !seed && far(0n)) seed={side,P}
      return
    }
    let lo=best+1n,hi=(1n<<(BigInt(steps)+bits))+1n
    while (lo+1n<hi) {
      const mid=(lo+hi)>>1n
      if (far(mid)) lo=mid
      else hi=mid
    }
    best=lo
    witness={side,edge,numerator,denominator}
  }
  function scan() {
    for (const side of [1,0]) for (let i=0;i<curves[side].length;i++)
      for (let j=-4;j<=4;j++) attempt(side,i,j,4)
  }
  scan()
  if (!witness && seed) {
    // A phase change can make paired displacement arbitrarily larger
    // than trace distance. A strict exterior point survives at radius
    // zero. Locate a positive radius for it, then repeat the mesh on
    // the finer distance grid. Cap the exponent at the replay limit.
    const limit=BigInt(8192+unit)
    const fits=b=>curves[1-seed.side].every(c=>outside(c,seed.P,delta,b))
    let lo=0n,hi=limit
    if (fits(hi)) {
      while (lo+1n<hi) {
        const mid=(lo+hi)>>1n
        if (fits(mid)) hi=mid
        else lo=mid
      }
      bits=hi+20n<limit?hi+20n:limit
      scan()
    }
  }
  if (witness) {
    const {side,edge}=witness
    for (let d=8;d<=65536;d*=2) {
      const mid=witness.numerator*(d/witness.denominator)
      if (mid>-d) attempt(side,edge,mid-1,d)
      if (mid<d) attempt(side,edge,mid+1,d)
    }
  }
  return {witness,radius:dyadic(best*delta,unit-Number(bits))}
}

// A finite union on one support circle is closed. If every endpoint
// has arcs on both sides, it is also open in that circle, hence full.
// This test rejects a partial sweep even if its endpoints are repeated.
function completeCircle(graph,arcs) {
  const sides=new Map()
  let first
  for (const [i,{sx,sy,dx,dy,p,q}] of arcs.entries()) {
    if (!p || (!dx && !dy)) return null
    const {from,to}=graph.edges[i]
    sides.set(from,(sides.get(from)??0)|(p>0n?1:2))
    sides.set(to,(sides.get(to)??0)|(p>0n?2:1))
    const v=2n*p*q,t=q*q-p*p,w=2n*v
    const x=v*sx-t*dy,y=v*sy+t*dx
    const r=(dx*dx+dy*dy)*(p*p+q*q)**2n
    if (!first) first={x,y,w,r}
    else if (x*first.w!==first.x*w || y*first.w!==first.y*w ||
      r*first.w**2n!==first.r*w*w) return null
  }
  return [...sides.values()].every(v=>v===3)?first:null
}

// For translated complete circles of equal radius the center distance
// is exact. Translation gives the upper bound. The point on the line of
// centers farthest from the other center attains it. Round a rational
// squared distance outwards on the subnormal grid without Number sqrt.
function circleShift(graph,base,candidate) {
  const [a,b]=atlas(graph,[base,candidate],-1074).map(arcs=>completeCircle(graph,arcs))
  if (!a || !b || a.r*b.w**2n!==b.r*a.w**2n) return null
  const n=(a.x*b.w-b.x*a.w)**2n+(a.y*b.w-b.y*a.w)**2n,d=(a.w*b.w)**2n
  const m=n/d
  let x=m
  if (m>1n) {
    x=1n<<BigInt(Math.ceil(m.toString(2).length/2))
    for (;;) {
      const y=(x+m/x)>>1n
      if (y>=x) break
      x=y
    }
  }
  assert.ok(x*x*d<=n && (x+1n)**2n*d>n)
  return {lower:dyadic(x,-1074),upper:dyadic(x*x*d===n?x:x+1n,-1074)}
}

function tighten(graph,base,candidate,paired) {
  const circle=circleShift(graph,base,candidate)
  if (circle || paired.upper.mantissa==='0') return {circle}
  const cover=coverUpper(graph,base,candidate)
  if (cover) {
    const u=Math.min(cover.upper.exponent,paired.upper.exponent)
    if (ticks(cover.upper,u)<ticks(paired.upper,u)) return {cover}
  }
  return {}
}

// The covering search can visit parameter cells on an entirely different
// atom from the initial mesh winner. A failed trial advances only the
// cursor. Recheck the best reported point against all opposite atoms by
// independent quadratic minimization before using it as a lower bound.
function searchTrace(graph,base,candidate,separation,upper) {
  const lower=separation.radius,steps=28
  const unit=Math.max(-8192,Math.min(lower.exponent,upper.exponent)-steps)
  let left=ticks(lower,unit),right=ticks(upper,unit),trace,point
  for (let step=0;step<steps && left+1n<right;step++) {
    const mid=(left+right)>>1n,radius=dyadic(mid,unit)
    const trial=traceTrial(graph,base,candidate,radius)
    if (trial.status==='covered') {
      right=mid
      trace=trial.proof
    } else {
      left=mid
      if (trial.status==='point') point={witness:trial.witness,radius}
    }
  }
  if (point) verifySeparation(graph,base,candidate,point.witness,point.radius)
  return {trace,separation:point??separation}
}

function bounds({upper,extra},paired,{radius},{circle,cover,trace}) {
  const unit=Math.min(upper.exponent,extra.exponent,paired.upper.exponent,radius.exponent,
    trace?.radius.exponent??0,-1074)
  const prior=ticks(upper,unit)-ticks(extra,unit)
  let lo=ticks(radius,unit),hi=ticks(paired.upper,unit)
  assert.ok(hi<=ticks(extra,unit),'inflated paired upper')
  if (cover) hi=ticks(cover.upper,unit)
  if (circle) {
    const l=ticks(circle.lower,unit),h=ticks(circle.upper,unit)
    if (l>lo) lo=l
    if (h<hi) hi=h
  }
  assert.ok(prior>=0n && lo<=hi && hi<=ticks(extra,unit),'inconsistent distances')
  const detail=circle?{circle}:cover?{cover}:{}
  if (trace) {
    const next=ticks(trace.radius,unit)
    assert.ok(next>=lo && next<hi,'invalid trace improvement')
    hi=next
    detail.trace=trace
  }
  return {...detail,lower:dyadic(lo>prior?lo-prior:0n,unit),upper:dyadic(hi+prior,unit)}
}

function checked(raw,graph,proof,options) {
  const verified=replaySweep(raw,graph,proof,options)
  assert.ok(verified.candidate && graph.edges.length,'missing sweep image')
  return verified
}

export function bracketHausdorff(raw,graph,proof,options) {
  const {base,candidate,result:{drift}}=checked(raw,graph,proof,options)
  const paired=refineDrift(graph,base,candidate,drift.extra,20)
  const tighter=tighten(graph,base,candidate,paired)
  let separation=separate(graph,base,candidate,tighter.cover?.upper??paired.upper)
  if (!tighter.circle && !tighter.cover && paired.upper.mantissa!=='0') {
    const result=searchTrace(graph,base,candidate,separation,paired.upper)
    tighter.trace=result.trace
    separation=result.separation
  }
  return {paired,separation,...bounds(drift,paired,separation,tighter)}
}

export function replayHausdorff(raw,graph,proof,interval,options) {
  const {base,candidate,result:{drift}}=checked(raw,graph,proof,options)
  const {paired,separation}=interval
  replayDrift(graph,base,candidate,paired)
  const {witness,radius}=separation
  assert.deepEqual(separation,{witness,radius})
  if (witness===null) assert.deepEqual(radius,dyadic(0n,0))
  else verifySeparation(graph,base,candidate,witness,radius)
  const tighter=tighten(graph,base,candidate,paired)
  if (interval.trace) {
    verifyTraceCover(graph,base,candidate,interval.trace)
    tighter.trace=interval.trace
  }
  assert.deepEqual(interval,{paired,separation,...bounds(drift,paired,separation,tighter)})
  return interval
}
