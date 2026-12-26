// Recheck local embedding after the incidence and edge checks. Build the
// rotation system from the original sources, independently of the walks.
// The previous ray in CCW order is the outgoing edge of the left face.
import {ensure,sign,surd} from './algebraic-audit-geometry.mjs'
import {rotationRays} from './algebraic-audit-rotation-rays.mjs'

function projection(h,ray) {
  const {x,y,u,v,r}=ray
  const sx=BigInt(surd(x,u,r)),sy=BigInt(surd(y,v,r))
  ensure(sx || sy,'zero rotation ray')
  // Project onto the boundary |X| + |Y| = 1. On the closed upper
  // half X decreases from 1 to -1. On the open lower half it increases.
  // The positive denominator A+B sqrt(r) never needs to be inverted.
  return {h,ray,lower:sy<0n,A:sx*x+sy*y,B:sx*u+sy*v}
}

function compare(a,b) {
  if (a.lower!==b.lower) return a.lower?1:-1
  const p=a.ray,q=b.ray,r=p.r
  // Both directions use the original vertex's single quadratic field.
  // Multiply the projected abscissae by the two positive denominators.
  const order=surd(p.x*b.A-q.x*a.A+r*(p.u*b.B-q.u*a.B),
    p.u*b.A+p.x*b.B-q.u*a.A-q.x*a.B,r)
  if (order) return a.lower?order:-order
  // A short arc at distance l from its origin turns the chord by
  // asin(kappa*l/2) away from its tangent. This is strictly increasing
  // in signed curvature, including kappa=0 for a line.
  return p.k-q.k || p.k*sign(p.n*q.d-q.n*p.d)
}

const valid=(index,n)=>Number.isSafeInteger(index) && index>=0 && index<n

export function verifyRotation(raw,graph,{gridExponent:base}) {
  const {points,edges,walks}=graph
  const rays=rotationRays(raw,graph,base)
  const halfEdges=2*edges.length,vertices=points.length
  ensure(rays.length===halfEdges,'rotation ray count')
  const fans=Array.from({length:vertices},()=>[])
  for (const [h,ray] of rays.entries()) {
    const edge=edges[h>>1],id=h&1?edge.to:edge.from
    ensure(valid(id,vertices) && edge.from!==edge.to,'rotation endpoint')
    ensure(ray.r===BigInt(points[id].r),'rotation field mismatch')
    fans[id].push(projection(h,ray))
  }
  let maxDegree=0
  const successor=new Int32Array(halfEdges)
  for (const fan of fans) {
    ensure(fan.length,'isolated rotation vertex')
    maxDegree=Math.max(maxDegree,fan.length)
    fan.sort(compare)
    for (let i=0;i<fan.length;i++) {
      if (i) ensure(compare(fan[i-1],fan[i])<0,'indistinguishable rotation rays')
      successor[fan[i].h^1]=fan.at(i-1).h
    }
  }

  const seen=new Uint8Array(halfEdges)
  for (const walk of walks) {
    ensure(Array.isArray(walk) && walk.length && walk.length<=halfEdges,'invalid rotation walk')
    let previous=walk.at(-1)
    for (const h of walk) {
      ensure(valid(h,halfEdges) && !seen[h],'invalid or repeated rotation half-edge')
      ensure(successor[previous]===h,'rotation successor mismatch')
      seen[h]=1
      previous=h
    }
  }
  ensure(!seen.includes(0),'missing rotation half-edge')
  return {vertices,halfEdges,maxDegree}
}
