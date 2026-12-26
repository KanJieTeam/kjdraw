// Directed atomic arcs of an already audited network. No coordinates are
// rounded before measuring the sweep.
import {axis,binary,chord,point,surd} from './algebraic-audit-geometry.mjs'

const hidden=1n<<52n, one=1023n<<52n, infinity=2047n<<52n

// The boundary above a positive word (including zero) is (2m+1)*2^(e-1)
// for its unnormalized significand m and unit 2^e. This also covers the
// last subnormal and the midpoint between MAX_VALUE and 2^1024.
function above(word,compare) {
  const field=word>>52n
  const m=(word&(hidden-1n))+(field?hidden:0n)
  const odd=2n*m+1n, e=(field||1n)-1076n
  const n=e>0n?odd<<e:odd, d=e<0n?1n<<-e:1n
  const side=compare(d*d-n*n,2n*n*d)
  return side>0 || (!side && (word&1n)===1n)
}

function nearest(minor,guess,compare) {
  const view=new DataView(new ArrayBuffer(8))
  view.setFloat64(0,guess)
  let probe=view.getBigUint64(0), step=1n
  let lo=minor?0n:one, hi=minor?one:infinity
  if (probe===hi) probe--
  // Positive words are ordered. Probe near the estimate first, then
  // bisect the certified interval if we overshoot or the estimate failed.
  while (lo<hi) {
    if (probe<lo || probe>=hi) {
      probe=(lo+hi)>>1n
      step=hi-lo
    }
    if (above(probe,compare)) {
      lo=probe+1n
      probe+=step
    } else {
      hi=probe
      probe-=step
    }
    step<<=2n
  }
  if (!lo) throw new Error('bulge underflow')
  if (lo===infinity) throw new Error('bulge overflow')
  view.setBigUint64(0,lo)
  return view.getFloat64(0)
}

// Guard bits keep close endpoints useful as estimates. One Newton step
// refines a floating seed for 2^64 sqrt(r), including oversized r.
function root(r) {
  if (!r) return 0n
  const shift=Number.isFinite(Number(r))?0n:BigInt(r.toString(2).length>>1)-256n
  const m=BigInt(Math.sqrt(Number(r>>(2n*shift)))*2**64)<<shift
  return (m+(r<<128n)/m)>>1n
}

function estimate(D,N,r,s) {
  const a=root(r), b=r===s?a:root(s)
  const value=([x,u,v])=>(x<<64n)+u*a+v*b
  const n=value(N), d=value(D)
  if (!d) return 0
  const t=Math.abs(Number((n<<64n)/d))*2**-64
  // When |cot(theta/2)| is huge, approximate the small root by |D/(2N)|
  // directly in subnormal units, avoiding floating-point overflow.
  if (t>2**60) return Math.abs(Number((d<<1073n)/n))*Number.MIN_VALUE
  return 1/(Math.hypot(1,t)+t)
}

const rotate=p=>point(p.y,-p.x,p.w,p.v,-p.u,p.r)

function measure(a,b,dir) {
  // For equal radii a,b and unsigned sweep theta in (0,2pi),
  // a+b = dir*cot(theta/2)*J(a-b), where J is a CCW quarter turn.
  // Take a component with nonzero chord difference, preferring a rational
  // difference to avoid cancellation between roots at closely spaced cuts.
  // This avoids products of the two independent square roots.
  const yFirst=!a.v && !b.v
  const first=axis(a,b,yFirst)
  if (first?yFirst:!yFirst) {
    a=rotate(a)
    b=rotate(b)
  }
  const side=first || axis(a,b)
  const r=a.r,s=b.r,f=BigInt(dir)
  // D = a.x-b.x and N = dir*(a.y+b.y), scaled by the same positive
  // denominator. Each triple denotes x + u sqrt(r) + v sqrt(s).
  const D=[a.x*b.w-b.x*a.w,a.u*b.w,-b.u*a.w]
  const N=[f*(a.y*b.w+b.y*a.w),f*a.v*b.w,f*b.v*a.w]
  function sign(x,u,v) {
    if (!r || !u) return surd(x,v,s)
    if (!s || !v) return surd(x,u,r)
    if (r===s) return surd(x,u+v,r)
    return axis({x,u,r,w:1n},{x:0n,u:-v,r:s,w:1n})
  }
  const half=side*sign(...N)
  if (!half) return dir

  // cot(theta/2) = N/D = (1-k^2)/(2k) decreases strictly for k>0.
  // At k=n/d compare against (d^2-n^2)/(2nd) without division.
  const compare=(p,q)=>side*sign(p*D[0]-q*N[0],p*D[1]-q*N[1],p*D[2]-q*N[2])
  const small=estimate(D,N,r,s)
  return dir*nearest(half>0,half>0?small:1/small,compare)
}

export function roundBulge(raw,graph,edgeIndex,base) {
  const {from,to,uses:[{source,reverse}]}=graph.edges[edgeIndex]
  const row=raw[source], segment=Array.isArray(row)
  if (segment && !row[2]) return 0
  const turn=segment?Math.sign(row[2]):row.clockwise?-1:1
  const units=x=>{
    const [m,e]=binary(x)
    return m<<BigInt(e-base)
  }
  const {cx,cy,d}=segment
    ? chord(point(units(row[0]),units(row[1])),point(units(row[3]),units(row[4])),row[2])
    : {cx:units(row.center[0]),cy:units(row.center[1]),d:1n}
  const scale=d<<BigInt(graph.exponent-base)
  function radius(id) {
    const p=graph.points[id],w=BigInt(p.w)
    return point(scale*BigInt(p.x)-cx*w,scale*BigInt(p.y)-cy*w,w,
      scale*BigInt(p.u),scale*BigInt(p.v),BigInt(p.r))
  }
  return measure(radius(from),radius(to),reverse?-turn:turn)
}
