// Oriented implicit equations on the audit grid. For grad F(P) = a P + (b,c),
// rotating the gradient left gives the source tangent. On a circular arc
// its squared length d is constant, and signed curvature is a / sqrt(d).
import {binary,ensure,sign,surd} from './algebraic-audit-geometry.mjs'

function gradient(row,lift) {
  if (!Array.isArray(row)) {
    // F(P) = a (|P-C|² - R²) / 2, including trimmed angular arcs.
    const a=row.clockwise?-1n:1n
    return {a,b:-a*lift(row.center[0]),c:-a*lift(row.center[1]),d:lift(row.radius)**2n}
  }
  const [x,y,t,u,v]=row
  const X=lift(x),Y=lift(y),U=lift(u),V=lift(v),dx=U-X,dy=V-Y
  if (!t) return {a:0n,b:dy,c:-dx,d:1n}

  // For A=(X,Y), B=(U,V), D=B-A and signed bulge p/q, use
  // F(P) = 2pq (P-A)·(P-B) - (q²-p²) D×(P-A).
  // At A the gradient has orthogonal components -2pq D and
  // -(q²-p²) J D, where J is a left quarter turn.
  const [n,e]=binary(t)
  const p=n<<BigInt(Math.max(e,0)),q=1n<<BigInt(Math.max(-e,0))
  const m=2n*p*q,z=q*q-p*p
  return {a:2n*m,b:z*dy-m*(X+U),c:-z*dx-m*(Y+V),
    d:(dx*dx+dy*dy)*(p*p+q*q)**2n}
}

function outgoing({a,b,c,d},{x,y,u,v,r,w},direction) {
  // Clear only positive denominators. A line's constant tangent needs
  // no scaling, even at an algebraic cut.
  const f=direction*a,h=a?direction*w:direction
  return {x:-f*y-h*c,y:f*x+h*b,u:-f*v,v:f*u,r,k:sign(f),n:a*a,d}
}

function sameDirection(p,q) {
  // Both vectors are in the field of the same vertex. Require zero
  // determinant and positive dot product, including for square r.
  const {x,y,u,v,r}=p
  return !surd(x*q.y-y*q.x+r*(u*q.v-v*q.u),x*q.v+u*q.y-y*q.u-v*q.x,r) &&
    surd(x*q.x+y*q.y+r*(u*q.u+v*q.v),x*q.u+u*q.x+y*q.v+v*q.y,r)>0
}

export function rotationRays(raw,graph,base) {
  const {points,edges,exponent}=graph
  ensure(Number.isInteger(base) && Math.abs(base)<=4096 && Number.isInteger(exponent) &&
    exponent>=base && exponent<=4096,'invalid rotation grid')
  function lift(value) {
    const [m,e]=binary(value)
    ensure(!m || e>=base,'inexact rotation grid')
    return m<<BigInt(e-base)
  }
  const shift=BigInt(exponent-base),scale=z=>BigInt(z)<<shift
  const nodes=points.map(p=>({x:scale(p.x),y:scale(p.y),u:scale(p.u),v:scale(p.v),
    w:BigInt(p.w),r:BigInt(p.r)}))
  const fields=raw.map(row=>gradient(row,lift))
  const rays=new Array(2*edges.length)
  function record(h,ray) {
    const first=rays[h]
    if (!first) {
      ensure(ray.d>0n && (surd(ray.x,ray.u,ray.r) || surd(ray.y,ray.v,ray.r)),
        'degenerate rotation ray')
      rays[h]=ray
      return
    }
    ensure(sameDirection(first,ray),'rotation use direction mismatch')
    ensure(first.k===ray.k && first.n*ray.d===ray.n*first.d,'rotation use curvature mismatch')
  }
  for (const [i,{from,to,uses}] of edges.entries()) {
    ensure(Array.isArray(uses) && uses.length,'missing rotation uses')
    for (const {source,reverse} of uses) {
      ensure(Number.isSafeInteger(source) && fields[source] && typeof reverse==='boolean',
        'invalid rotation use')
      const f=reverse?-1n:1n
      record(2*i,outgoing(fields[source],nodes[from],f))
      record(2*i+1,outgoing(fields[source],nodes[to],-f))
    }
  }
  return rays
}
