// Local substitution only. Both projected atoms and the supplied root
// share a grid fine enough for every binary64 endpoint.
import {binary,ensure,sign,surd} from './algebraic-audit-geometry.mjs'

function readPoint(p) {
  ensure(p && typeof p==='object' && !Array.isArray(p) && Object.keys(p).length===7 &&
    Object.hasOwn(p,'exponent') && Number.isInteger(p.exponent) &&
    Math.abs(p.exponent)<=4096,'invalid contact point or exponent')
  const [x,y,u,v,r,w]=['x','y','u','v','r','w'].map(key=>{
    const s=p[key]
    ensure(Object.hasOwn(p,key) && typeof s==='string' && s.length<=16384 &&
      /^-?\d+$/.test(s),'invalid contact integer')
    return BigInt(s)
  })
  ensure(r>=0n && w>0n,'invalid contact radical or denominator')
  const base=Math.min(-1074,p.exponent),shift=BigInt(p.exponent-base)
  const lift=value=>{
    const [m,e]=binary(value)
    return (m*w)<<BigInt(e-base)
  }
  return {x:x<<shift,y:y<<shift,u:u<<shift,v:v<<shift,r,lift}
}

function checkAtom(row,{x,y,u,v,r,lift}) {
  ensure(Array.isArray(row) && row.length===5,'invalid contact atom')
  const [x0,y0,k,x1,y1]=row
  // Translate by the rational part of the point, leaving P=(u,v) sqrt(r).
  const ax=lift(x0)-x,ay=lift(y0)-y,bx=lift(x1)-x,by=lift(y1)-y
  const dx=bx-ax,dy=by-ay
  ensure(dx || dy,'degenerate contact atom')
  const [n,e]=binary(k),h=n<<BigInt(Math.max(e,0)),d=1n<<BigInt(Math.max(-e,0))
  const m=2n*h*d,z=d*d-h*h

  // D=(P-A)·(P-B), C=(B-A)×(P-A). With k=h/d the implicit
  // equation is m D - z C = 0, including -C = 0 for a line.
  const D=ax*bx+ay*by+(u*u+v*v)*r,Dr=-(ax+bx)*u-(ay+by)*v
  const C=ax*by-ay*bx,Cr=dx*v-dy*u
  ensure(!surd(m*D-z*C,m*Dr-z*Cr,r),'point off contact support')
  const side=m?sign(m)*surd(C,Cr,r):surd(D,Dr,r)
  ensure(side<=0,'point outside contact atom')
  // On the support, equality in the side test picks out just A and B.
  return {interior:side<0,a:2n*m,b:z*dy-m*(ax+bx),c:-z*dx-m*(ay+by)}
}

export function classifyContact(a,b,p) {
  const point=readPoint(p)
  const s=checkAtom(a,point),t=checkAtom(b,point)
  ensure(s.interior || t.interior,'contact at two endpoints')

  // Each gradient is a P + (b,c). Its determinant with the other
  // gradient is X Px + Y Py + Z. All three minors vanish exactly for
  // proportional equations, since both supports already contain P.
  const X=s.a*t.c-t.a*s.c,Y=t.a*s.b-s.a*t.b,Z=s.b*t.c-s.c*t.b
  ensure(X || Y || Z,'coincident contact supports')
  const det=surd(Z,X*point.u+Y*point.v,point.r)
  return {interior:[s.interior,t.interior],kind:det?'crossing':'tangent'}
}
