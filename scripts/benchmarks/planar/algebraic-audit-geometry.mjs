// Offline construction on one integer grid. Points represent
// ((x+u sqrt(r))/w, (y+v sqrt(r))/w). No SDK or benchmark oracle imports.
export function ensure(ok,message) {
  if (!ok) throw new Error(message)
}
export const sign=x=>Number(x>0n)-Number(x<0n)
export const point=(x,y,w=1n,u=0n,v=0n,r=0n)=>({x,y,w,u,v,r})

function gcd(a,b) {
  while (b) [a,b]=[b,a%b]
  return a<0n?-a:a
}

// Normalize binary64 by stripping all trailing zero bits. This also
// works for subnormals without applying floating-point scale factors.
export function binary(x) {
  ensure(Number.isFinite(x),'non-finite scalar')
  if (!x) return [0n,0]
  const view=new DataView(new ArrayBuffer(8))
  view.setFloat64(0,Math.abs(x))
  const word=view.getBigUint64(0), e=Number(word>>52n)
  let n=(word & ((1n<<52n)-1n)) | (e?1n<<52n:0n)
  let k=(e||1)-1075
  while (!(n&1n)) { n>>=1n; k++ }
  return [x<0?-n:n,k]
}

export function surd(a,b,r) {
  if (!r || !b) return sign(a)
  if (a*b>=0n) return sign(b)
  return sign(a)*sign(a*a-b*b*r)
}

// Compare a + b sqrt(r) to c sqrt(s). Only square on a common
// open half-line. Includes dependent fields and square radicands.
export function axis(p,q,y=false) {
  const k=y?'y':'x', t=y?'v':'u'
  const a=p[k]*q.w-q[k]*p.w, b=p[t]*q.w, c=q[t]*p.w
  const l=surd(a,b,p.r), h=q.r?sign(c):0
  if (l!==h) return Math.sign(l-h)
  return l && l*surd(a*a+b*b*p.r-c*c*q.r,2n*a*b,p.r)
}
export const lex=(p,q)=>axis(p,q)||axis(p,q,true)

// Line normals are primitive and (B,-A) points lexicographically
// forward. Circles store their center in lowest terms and the square
// of their radius multiplied by d^2.
function line(A,B,C) {
  const g=gcd(gcd(A,B),C)*BigInt(sign(B)||-sign(A))
  return {A:A/g,B:B/g,C:C/g,key:['L',A/g,B/g,C/g].join('/')}
}
export function circle(cx,cy,d,rr) {
  return {cx,cy,d,rr,key:['C',cx,cy,d,rr].join('/')}
}
export function chord(a,b,k) {
  const x=b.x-a.x,y=b.y-a.y
  ensure(x||y,'zero chord')
  if (!k) return line(-y,x,x*a.y-y*a.x)
  const [n,e]=binary(k), t=n<<BigInt(Math.max(0,e)), h=1n<<BigInt(Math.max(0,-e))
  const m=2n*t*h, z=h*h-t*t
  const X=m*(a.x+b.x)-z*y,Y=m*(a.y+b.y)+z*x,D=2n*m
  const g=gcd(gcd(X,Y),D)*BigInt(sign(D))
  const cx=X/g,cy=Y/g,d=D/g
  return circle(cx,cy,d,(a.x*d-cx)**2n+(a.y*d-cy)**2n)
}

export function onCircle({cx,cy,d,rr},p) {
  const x=p.x*d-cx*p.w, y=p.y*d-cy*p.w, u=p.u*d, v=p.v*d
  return !surd(x*x+y*y+(u*u+v*v)*p.r-rr*p.w*p.w,2n*(x*u+y*v),p.r)
}
export const latitude=(s,p)=>surd(s.d*p.y-s.cy*p.w,s.d*p.v,p.r)

// CCW from the rightmost point, by strict monotonicity on each half.
// Inputs must already lie on the support.
export function order(s,p,q) {
  if (!s.d) return lex(p,q)
  const a=latitude(s,p)<0,b=latitude(s,q)<0
  return a===b?(a?1:-1)*axis(p,q):Number(a)-Number(b)
}

// Directed span as an increasing interval, wrapping through the
// right seam when necessary. Lines never wrap.
export function covers(s,{lo,hi},p) {
  const left=order(s,lo,p)<=0, right=order(s,p,hi)<=0
  return order(s,lo,hi)<0 ? left&&right : left||right
}

// Project the center orthogonally onto Ax+By=C. The normal distance
// squared removes exactly F^2/(d^2 N) from the available radius squared.
function project({cx,cy,d,rr},{A,B,C}) {
  const N=A*A+B*B, F=C*d-A*cx-B*cy
  const H=rr*N-F*F
  if (H<0n) return []
  const x=cx*N+A*F,y=cy*N+B*F,w=d*N
  return H?[point(x,y,w,B,-A,H),point(x,y,w,-B,A,H)]:[point(x,y,w)]
}

export function intersections(s,t) {
  if (!s.d && !t.d) {
    const det=s.A*t.B-t.A*s.B
    if (!det) return []
    const f=BigInt(sign(det))
    return [point(f*(s.C*t.B-t.C*s.B),f*(s.A*t.C-t.A*s.C),f*det)]
  }
  if (!s.d || !t.d) return s.d?project(s,t):project(t,s)
  // Express both centers over a common denominator. The perpendicular
  // bisector is offset by the difference of the squared radii.
  const x=s.cx*t.d,y=s.cy*t.d,u=t.cx*s.d,v=t.cy*s.d
  if (x===u && y===v) return []
  const D=2n*s.d*t.d
  return project(s,line(D*(u-x),D*(v-y),
    u*u+v*v-x*x-y*y+s.rr*t.d*t.d-t.rr*s.d*s.d))
}
