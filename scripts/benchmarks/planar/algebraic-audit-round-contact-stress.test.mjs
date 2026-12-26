import assert from 'node:assert/strict'
import {test} from 'node:test'
import {classifyContact} from './algebraic-audit-round-contact.mjs'

const reverse=([x,y,k,u,v])=>[u,v,-k,x,y]

function check(a,b,p,kind,left=true,right=true) {
  for (const first of [a,reverse(a)]) for (const second of [b,reverse(b)]) {
    for (const [s,t,i,j] of [[first,second,left,right],[second,first,right,left]]) {
      try {
        assert.deepEqual(classifyContact(s,t,p),{interior:[i,j],kind})
      } catch (error) {
        error.message+='\n'+JSON.stringify({s,t,p})
        throw error
      }
    }
  }
}

// Integer similarities followed by an exact binary scale. The point grid
// has 80 extra bits so a one-unit edit can be invisible in binary64.
const frames=[
  [1,0,0,0,0],
  [3,4,17,-11,-1074],
  [-2,5,-(2**50),2**51,-560],
  [-5,-12,2**51,-(2**50),-25],
  [7,-3,-13,29,965],
]
function frame([a,b,tx,ty,e]) {
  const scale=2**e
  function xy(x,y) {
    const X=a*x-b*y+tx,Y=b*x+a*y+ty
    assert.ok(Number.isSafeInteger(X) && Number.isSafeInteger(Y))
    return [X*scale,Y*scale]
  }
  const atom=(x,y,k,u,v)=>[...xy(x,y),k,...xy(u,v)]
  const [A,B,dx,dy]=[a,b,tx,ty].map(BigInt)
  const units=n=>String(n<<80n)
  function point(x,y,w=1,u=0,v=0,r=0) {
    const [px,py,d,ux,uy]=[x,y,w,u,v].map(BigInt)
    return {x:units(A*px-B*py+dx*d),y:units(B*px+A*py+dy*d),
      u:units(A*ux-B*uy),v:units(B*ux+A*uy),r:String(r),w:String(d),exponent:e-80}
  }
  return {atom,point}
}

function rejectOffset(a,b,p) {
  const edit={...p,x:String(BigInt(p.x)+1n)}
  assert.throws(()=>classifyContact(a,b,edit),/off contact support/)
}

// A circle of radius R=m²+n² has a chord at Y=m²-n² of half-width
// C=2mn. The cap through the north pole has bulge (R-Y)/C=n/m.
// Reflect the cap across y=m². Both circles and that line meet at
// x=±n sqrt(2m²+n²). The radicand is 2 mod 3, hence never a square.
test('reflected minor and major arcs have conjugate crossings or a single apex tangent',()=>{
  for (const f of frames) {
    const {atom,point}=frame(f)
    for (const m of [1,4,16,256,2**20]) for (const n of [3,9,33,129,3075]) {
      const h=m*m,R=h+n*n,Y=h-n*n,C=2*m*n,k=n/m
      const a=atom(C,Y,k,-C,Y),b=atom(C,R,-k,-C,R)
      const chord=atom(-R-1,Y,0,R+1,Y)
      const root=sign=>point(0,h,1,sign*n,0,2*h+n*n)
      for (const sign of [-1,1]) {
        const p=root(sign),segment=atom(0,h,0,sign*(R+1),h)
        check(a,b,p,'crossing')
        check(a,segment,p,'crossing')
        check(a,chord,point(sign*C,Y),'crossing',false,true)
        rejectOffset(a,b,p)
        assert.throws(()=>classifyContact(a,segment,root(-sign)),/outside/)
      }
      // Raising the reflection axis to y=R merges the two roots.
      const apex=point(0,R),mirror=atom(C,2*R-Y,-k,-C,2*R-Y)
      check(a,mirror,apex,'tangent')
      check(a,atom(0,R,0,R,R),apex,'tangent',true,false)
      rejectOffset(a,mirror,apex)
    }
  }
})

// Put the centers one unit inside each end of R-S < d < R+S.
// Subtracting the two squared distances fixes x=X/(2d). Since R,d
// are even and S odd, the numerator of y² is 3 mod 4. Near internal
// tangency x>d, near external tangency x<d, so only B changes halves.
test('unequal radii select opposite halves near the two tangency limits',()=>{
  for (const f of frames) {
    const {atom,point}=frame(f)
    for (const R of [16,2**12,2**24,2**40]) {
      const a=atom(0,-R,1,0,R)
      for (const S of [3,R/2+1,R-1]) for (const side of [-1,1]) {
        const d=R-side*(S-1),w=2n*BigInt(d)
        const X=BigInt(d)**2n+BigInt(R)**2n-BigInt(S)**2n
        const r=(w*BigInt(R))**2n-X*X
        assert.ok(r>0n && r%4n===3n)
        const b=atom(d,-S,side,d,S),other=atom(d,-S,-side,d,S)
        for (const sign of [-1,1]) {
          const p=point(X,0,w,0,sign,r)
          check(a,b,p,'crossing')
          assert.throws(()=>classifyContact(a,other,p),/outside/)
        }
      }
    }
  }
})

// N=(m²-1,2m) has length D=m²+1. The radius-m circle touches the
// line through (-m,m²),(m,1) at P=mN/D. Centers N and -N give
// external and internal tangencies respectively. Also encode P with
// (m-L)N + sqrt(L²)N in its numerator, forcing exact cancellation.
test('oblique rational tangencies retain their kind and ordered endpoint flags',()=>{
  for (const f of frames) {
    const {atom,point}=frame(f)
    for (const m of [2,3,5,8,17,32,127,256,1023]) {
      const x=m*m-1,y=2*m,D=m*m+1
      const a=atom(m,0,1,-m,0),line=atom(-m,m*m,0,m,1)
      const L=(1n<<160n)+BigInt(m),z=BigInt(m)-L
      for (const p of [point(m*x,m*y,D),point(z*BigInt(x),z*BigInt(y),D,x,y,L*L)]) {
        check(a,line,p,'tangent')
        rejectOffset(a,line,p)
        for (const s of [-1,1]) {
          const r=D-s*m
          const b=atom(s*x+r,s*y,-s,s*x-r,s*y)
          check(a,b,p,'tangent')
          rejectOffset(a,b,p)
        }
      }

      // Dilate by D to put P on the integer lattice. A diameter along
      // N is tangent there, one along the perpendicular is transverse.
      const X=m*x,Y=m*y,p=point(X,Y),rim=atom(m*D,0,1,-m*D,0)
      check(rim,atom(X,Y,0,X+y,Y-x),p,'tangent',true,false)
      check(rim,atom(X,Y,1,X+x,Y+y),p,'tangent',true,false)
      check(rim,atom(X,Y,1,X+y,Y-x),p,'crossing',true,false)
    }
  }
})

// From (1,0) to (-1,0) the apex is (0,k) and the opposite pole
// (0,-1/k). At height h=1/D, x²=(k-h)(1/k+h). For k=2^±t the
// two magnitudes straddle 1 but both round to 1. Switching k to its
// reciprocal moves each root to the other segment at that endpoint.
test('reciprocal bulges separate contacts hidden at the same rounded line endpoint',()=>{
  for (const bits of [128,263,599,1074]) {
    const D=1n<<BigInt(bits),h=2**-bits
    for (const t of [1,7,bits>>1,bits-60]) {
      const gap=(D<<BigInt(t))-(D>>BigInt(t))
      assert.ok(((gap+1n)<<60n)<D*D) // |x²-1| < 2^-60 for both bulges
      for (const s of [-1,1]) for (const side of [-1,1]) {
        const k=2**(s*t),a=[1,0,k,-1,0],b=[1,2*h,-k,-1,2*h]
        const r=D*D+BigInt(s)*gap-1n
        const p={x:'0',y:'1',u:String(side),v:'0',r:String(r),w:'1',exponent:-bits}
        const segment=d=>[side,h,0,side*(1+d),h]
        check(a,b,p,'crossing')
        check(a,segment(s),p,'crossing')
        assert.throws(()=>classifyContact(a,segment(-s),p),/outside/)
        assert.throws(()=>classifyContact([1,0,-1/k,-1,0],b,p),/outside/)
        const tip={...p,x:String(BigInt(side)*D),u:'0',r:'0'}
        assert.throws(()=>classifyContact(segment(s),a,tip),/off contact support/)
      }
    }
  }
})
