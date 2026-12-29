// Offline order of a true angular endpoint and a fixed quadratic event.
// All decisions are integer comparisons. No SDK code or trigonometric tables.
const sign=x=>Number(x>0n)-Number(x<0n)
function radical(a,b,r) {
  if (!b || !r) return sign(a)
  if (!a || sign(a)===sign(b)) return sign(b)
  return sign(a)*sign(a*a-b*b*r)
}
function sqrtFloor(a) {
  if (a<2n) return a
  let u=1n<<BigInt(Math.ceil(a.toString(2).length/2))
  for (;;) {
    const v=(u+a/u)>>1n
    if (v>=u) return u
    u=v
  }
}

// x = (a+b sqrt(r))/w. The caller has proved 0 < x < 1.
// Floor the signed radical first. With an integer denominator the
// second floor gives the same lower endpoint as a single exact floor.
function enclosure(a,b,r,w,S) {
  const z=b*b*r*S*S,f=sqrtFloor(z)
  const y=a*S+(b>=0n ? f : f*f===z ? -f : -f-1n)
  const lo=y/w
  return {lo,hi:f*f===z && y===lo*w ? lo : lo+1n}
}

// For two angles in [0,pi/4], write N/D for tan of their sum.
// Compare N to D before division. If the sum crosses pi/4, subtract
// pi/4 and use (N-D)/(N+D), which also works at a right angle.
function add(u,v,S) {
  const l=S*(u.lo+v.lo),h=S*(u.hi+v.hi)
  const a=S*S-u.lo*v.lo,b=S*S-u.hi*v.hi
  if (h<b) return {lo:l*S/a,hi:(h*S+b-1n)/b,carry:0n}
  if (l>a) return {lo:(l-a)*S/(l+a),hi:((h-b)*S+h+b-1n)/(h+b),carry:1n}
  return null
}

// Compare rho=4 atan(x)/pi to n/d. For each positive binary prefix m
// of d track floor(m rho), and the tangent of its residual angle.
// With unequal floors a later prefix cannot change the answer.
function attempt(a,b,r,w,n,d,bits) {
  const S=1n<<bits,seed=enclosure(a,b,r,w,S)
  let u=seed,m=1n,k=0n
  for (const digit of d.toString(2).slice(1)) {
    u=add(u,u,S)
    if (!u) return 0
    k=2n*k+u.carry
    m*=2n
    if (digit==='1') {
      u=add(u,seed,S)
      if (!u) return 0
      k+=u.carry
      m++
    }
    if ((k+1n)*d<=m*n) return -1
    if (k*d>=m*n) return 1
  }
  throw new Error('incomplete angular prefix')
}

// Return sign(x - tan(pi*n/(4*d))). The exact phase matches in
// (0,1) are the unique roots there of three integer quadratics.
export function compareParameter(a,b,r,w,n,d,trace) {
  if (![a,b,r,w,n,d].every(t=>typeof t==='bigint') || !w || r<0n || n<0n || d<=0n || n>d)
    throw new RangeError('invalid quadratic parameter or phase')
  if (w<0n) { a=-a; b=-b; w=-w }
  const low=radical(a,b,r),high=radical(a-w,b,r)
  if (!n) return low
  if (n===d) return high
  if (low<=0) return -1
  if (high>=0) return 1
  function zero(A,B,C) {
    const v=A*(a*a+b*b*r)+B*a*w+C*w*w
    const u=b*(2n*A*a+B*w)
    return !radical(v,u,r)
  }
  if (zero(1n,-4n,1n)) return sign(d-3n*n)
  if (zero(1n,2n,-1n)) return sign(d-2n*n)
  if (zero(3n,0n,-1n)) return sign(2n*d-3n*n)
  let y=n,z=d
  while (z) [y,z]=[z,y%z]
  n/=y
  d/=y
  // An unresolved carry is never interpreted as equality. The chart
  // has no fixed precision cap. A runtime resource error propagates.
  for (let bits=32n;;bits*=2n) {
    const side=attempt(a,b,r,w,n,d,bits)
    if (trace) trace(bits,side)
    if (side) return side
  }
}

// A t^2 + B t + C. Root positions are signed relative to the true
// tip in ascending order, over the entire real line. Include a double
// root once in the list and twice when determining the value sign.
export function orderPolynomial(A,B,C,n,d,trace) {
  if (![A,B,C,n,d].every(t=>typeof t==='bigint') || n<0n || d<=0n || n>d)
    throw new RangeError('invalid polynomial or phase')
  const delta=B*B-4n*A*C,discriminantSign=sign(delta)
  const position=(a,b,r,w)=>compareParameter(a,b,r,w,n,d,trace)
  let kind,roots=[],valueSign,derivativeSign
  if (!A) {
    derivativeSign=sign(B)
    if (!B) {
      kind=C?'constant':'zero'
      valueSign=sign(C)
    } else {
      kind='linear'
      roots=[position(-C,0n,0n,B)]
      valueSign=-sign(B)*roots[0]||0
    }
  } else {
    const s=sign(A)
    const vertex=position(-B,0n,0n,2n*A)
    derivativeSign=-s*vertex||0
    if (delta<0n) {
      kind='imaginary'
      valueSign=s
    } else if (!delta) {
      kind='double'
      roots=[vertex]
      valueSign=vertex?s:0
    } else {
      kind='simple'
      const at=k=>position(-B,k,delta,2n*A)
      roots=[at(-BigInt(s)),at(BigInt(s))]
      valueSign=s*roots[0]*roots[1]||0
    }
  }
  return {kind,discriminantSign,valueSign,derivativeSign,roots}
}

// Compare the true world x of a moving tip to the world x of a fixed
// point on the SAME horizontal half. Input f is a fraction of one turn.
// The point uses a common real quadratic field and a positive weight.
export function fixedAbscissa(f,cx,cy,radius,p,trace) {
  const {x,y,u,v,r,w}=p,{n,d}=f
  if (![x,y,u,v,r,w,cx,cy,radius,n,d].every(t=>typeof t==='bigint') ||
      radius<=0n || r<0n || w<=0n || d<=0n || n<0n || n>=d)
    throw new RangeError('invalid support contact')
  const X=x-cx*w,Y=y-cy*w,R=radius*w
  if (radical(X*X+Y*Y+(u*u+v*v)*r-R*R,2n*(X*u+Y*v),r))
    throw new Error('off-circle fixed event')
  const up=radical(Y,v,r)
  if (!up || up!==sign(d-2n*n) || !(4n*n%d))
    throw new Error('expected interior phase and event on the same open half')
  const q=4n*n/d,rem=4n*n%d
  const east=radical(X,u,r)
  const right=q===0n || q===3n
  if (!east || (east>0)!==right) return right ? 1 : -1

  let a=X,b=u,c=Y,e=v
  for (let i=0n;i<q;i++) [a,b,c,e]=[c,e,-a,-b]
  // Y'/(R+X'). The denominator can have a zero conjugate
  // only for a square radicand, in which case reduce directly.
  const h=R+a,W=h*h-b*b*r
  let order
  if (!W) {
    const z=sqrtFloor(r)
    if (z*z!==r || h+b*z<=0n) throw new Error('singular event chart')
    order=compareParameter(c+e*z,0n,0n,h+b*z,rem,d,trace)
  } else {
    order=compareParameter(c*h-e*b*r,e*h-c*b,r,W,rem,d,trace)
  }
  return q<2n ? order : -order||0
}
