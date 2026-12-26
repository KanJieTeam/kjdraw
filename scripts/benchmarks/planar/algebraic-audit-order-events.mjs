// Independent cuts on an angular support. All coordinates below are
// relative to its center. The signed half-angle is t = Y / (R + X).
import {binary,surd} from './algebraic-audit-geometry.mjs'

function fraction(a,w) {
  return {a:w<0n?-a:a,b:0n,r:0n,w:w<0n?-w:w}
}

// Solve A t² + 2 B t + C = 0. A vanishes at the left horizontal
// endpoint (infinity), C at the right (zero). Keep neither endpoint.
function roots(A,B,C) {
  if (!A) return B && C ? [fraction(-C,2n*B)] : []
  if (!C) return B ? [fraction(-2n*B,A)] : []
  const r=B*B-A*C
  if (r<0n) return []
  if (!r) return [fraction(-B,A)]
  const a=A<0n?B:-B,w=A<0n?-A:A
  return [{a,b:-1n,r,w},{a,b:1n,r,w}]
}

// Sign of another quadratic at a root, after clearing its denominator w².
function side([A,B,C],{a,b,r,w}) {
  return surd(A*(a*a+b*b*r)+2n*B*a*w+C*w*w,2n*b*(A*a+B*w),r)
}

export function orderEvents(target,other,base) {
  if (!Number.isInteger(base) || Math.abs(base)>4096) throw new Error('invalid order grid')
  function lift(value) {
    const [n,e]=binary(value)
    if (n && e<base) throw new Error('inexact order grid')
    return n<<BigInt(e-base)
  }
  const cx=lift(target.center[0]),cy=lift(target.center[1]),R=lift(target.radius)
  // Substitute (X,Y) = R (1-t²,2t)/(1+t²) into c + p X + q Y.
  // Clearing 1+t² preserves the signs needed for clipping as well.
  const form=(c,p,q)=>[c-R*p,R*q,c+R*p]
  if (!Array.isArray(other)) {
    // Native circles and angular arcs contribute their entire support.
    const x=lift(other.center[0])-cx,y=lift(other.center[1])-cy
    return roots(...form(R*R+x*x+y*y-lift(other.radius)**2n,-2n*x,-2n*y))
  }

  const [x0,y0,k,x1,y1]=other
  const x=lift(x0)-cx,y=lift(y0)-cy,u=lift(x1)-cx,v=lift(y1)-cy
  // For endpoints U,V and target point P, use (P-U)·(P-V) and
  // (V-U) × (P-U). On the chord line, dot <= 0 includes both ends.
  const dot=form(R*R+x*u+y*v,-x-u,-y-v)
  const cross=form(x*v-y*u,y-v,u-x)
  if (!k) return roots(...cross).filter(t=>side(dot,t)<=0)

  // The bulge circle has center offset (1-k²)/(4k) times the
  // left normal of V-U from the midpoint. Its equation is
  // 2k dot - (1-k²) cross = 0, with k = p/q independent of the grid.
  const [m,e]=binary(k)
  const p=m<<BigInt(Math.max(0,e)),q=1n<<BigInt(Math.max(0,-e))
  const dotScale=2n*p*q,crossScale=q*q-p*p
  const support=dot.map((z,i)=>dotScale*z-crossScale*cross[i])
  if (support.every(z=>!z)) {
    const tips=[]
    if (y) tips.push(fraction(y,R+x))
    if (v) tips.push(fraction(v,R+u))
    return tips
  }
  // A positive bulge sweeps the right side of U->V, even for a major arc.
  return roots(...support).filter(t=>Math.sign(k)*side(cross,t)<=0)
}
