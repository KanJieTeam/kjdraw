// Exact signs for line cuts t=(x+u sqrt(T))/w with T=r+z sqrt(q).
// All square roots are nonnegative. The caller checks T>=0, w>0.
// Work over the reals, so perfect squares and dependent radicals need
// no factorization. Only square terms known to have opposite signs.
import {axis,sign,surd} from './algebraic-audit-geometry.mjs'

// (a+b sqrt(q)) + (c+d sqrt(q)) sqrt(T)
function tower({r,z=0n,q=0n},a,b,c,d) {
  const left=surd(a,b,q),right=surd(c,d,q)
  if (!right || (!r && !z) || !surd(r,z,q)) return left
  if (!left || left===right) return right
  const m=c*c+q*d*d,n=2n*c*d
  return left*surd(a*a+q*b*b-m*r-n*z*q,2n*a*b-m*z-n*r,q)
}

// Sign of A+B*T+C*sqrt(T)+D*sqrt(S). In particular, evaluating an
// annular bound at a cut created by another circle can introduce S
// independent of q. Remove that last radical by one signed squaring.
export function rootSign(t,A,B,C,D=0n,S=0n) {
  const {r,z=0n,q=0n}=t
  const a=A+B*r,b=B*z
  const left=tower(t,a,b,C,0n)
  if (!D || !S) return left||0
  const right=sign(D)
  if (!left || left===right) return right
  return left*tower(t,a*a+b*b*q+C*C*r-D*D*S,2n*a*b+C*C*z,2n*a*C,2n*b*C)||0
}

export function cutOrder(p,t) {
  if (!p.z && !t.z) return axis(p,t)||0
  const a=p.x*t.w-t.x*p.w,b=p.u*t.w,c=-t.u*p.w
  const left=rootSign(p,a,0n,b),right=sign(c)*surd(t.r,t.z??0n,t.q??0n)
  if (!left || !right || left===right) return left||right||0
  return left*rootSign(p,a*a-c*c*t.r,b*b,2n*a*b,-c*c*(t.z??0n),t.q??0n)||0
}
