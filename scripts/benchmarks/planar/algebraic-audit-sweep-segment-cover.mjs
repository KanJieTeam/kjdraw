// Exact fallback for a straight source P(t)=A+tD, 0<=t<=1, in the
// integer frame of trace-cover. Intersect P with each target segment
// thickened by the radius. Target arcs add annular sectors, whose
// outer and inner boundaries may require nested square roots.
import assert from 'node:assert/strict'
import {surd} from './algebraic-audit-geometry.mjs'
import {rootSign,cutOrder as order} from './algebraic-audit-sweep-nested.mjs'

const abs=x=>x<0n?-x:x
const zero=cut(0n),one=cut(1n)
function cut(n,d=1n,k=0n) {
  // t=(n+sign(k) sqrt(abs(k)))/d
  if (d<0n) return cut(-n,-d,-k)
  assert.ok(d>0n)
  return {x:n,w:d,u:k<0n?-1n:k?1n:0n,r:abs(k)}
}
const min=(a,b)=>order(a,b)<0?a:b
const max=(a,b)=>order(a,b)>0?a:b

function intervals(line,target,r,index,out) {
  const {a,b,dx,dy}=line,{a:x,b:y,c:X,d:Y,dx:h,dy:k}=target
  function push(low,high,cap) {
    const lo=max(zero,low),hi=min(one,high)
    if (order(lo,hi)<=0) out.push({lo,hi,index,cap})
  }
  const rr=r*r,length=dx*dx+dy*dy
  function disk(u,v,cap) {
    const c=u*u+v*v-rr
    if (!length) {
      if (c<=0n) push(zero,one,cap)
      return
    }
    const m=u*dx+v*dy,delta=m*m-length*c
    if (delta>=0n) push(cut(-m,length,-delta),cut(-m,length,delta),cap)
  }
  // Both arc tips are on the trace. A single tip disk is convex,
  // whereas interpolating along the chord of an arc would be unsound.
  disk(a-x,b-y,target.circle?0:undefined)
  const l=h*h+k*k
  if (!l) return
  disk(a-X,b-Y,target.circle?1:undefined)
  if (target.circle) return sectors(line,target.circle,r,push)

  // 0 <= dot(P-Q,E) <= |E|² and |cross(P-Q,E)|² <= r² |E|².
  const dot=(a-x)*h+(b-y)*k,along=dx*h+dy*k
  const cross=(a-x)*k-(b-y)*h,across=dx*k-dy*h
  let lo=zero,hi=one
  if (along) {
    const s=cut(-dot,along),t=cut(l-dot,along)
    lo=min(s,t)
    hi=max(s,t)
  } else if (dot<0n || dot>l) return
  if (across) {
    const s=cut(-cross,across,-rr*l),t=cut(-cross,across,rr*l)
    lo=max(lo,min(s,t))
    hi=min(hi,max(s,t))
  } else if (cross*cross>rr*l) return
  push(lo,hi)
}

// Let R=sqrt(rr) and h=w*r. Along the line, the two crossings of
// distance R +/- h from the center have discriminant
// length*(rr+h² +/- 2h sqrt(rr)) - cross². Keep its sign exact
// even at inner tangency, then clip to the angular half-planes.
function sectors(line,circle,r,push) {
  const {w,x,y,ax,ay,bx,by,rr,s,major}=circle
  const R=isqrt(rr),h=w*r
  const X=w*line.a-x,Y=w*line.b-y,U=w*line.dx,V=w*line.dy
  const length=U*U+V*V,dot=X*U+Y*V,cross=X*V-Y*U
  if (!length) return
  function chord(side) {
    const d=length*(rr+h*h)-cross*cross,z=side*2n*length*h
    if (!z || R*R===rr) {
      const k=d+z*R
      return k<0n?null:[cut(-dot,length,-k),cut(-dot,length,k)]
    }
    if (surd(d,z,rr)<0) return null
    return [-1n,1n].map(u=>({x:-dot,w:length,u,r:d,z,q:rr}))
  }
  const outer=chord(1n)
  if (!outer) return
  const inner=rr>h*h?chord(-1n):null
  const spans=inner?[[outer[0],inner[0]],[inner[1],outer[1]]]:[outer]
  const start=[s*(ax*Y-ay*X),s*(ax*V-ay*U)]
  const end=[s*(X*by-Y*bx),s*(U*by-V*bx)]
  function clip(lo,hi,kind,planes) {
    for (const [a,b] of planes) {
      if (b>0n) lo=max(lo,cut(-a,b))
      else if (b<0n) hi=min(hi,cut(-a,b))
      else if (a<0n) return
    }
    push(lo,hi,kind)
  }
  for (const [lo,hi] of spans) {
    if (major) {
      clip(lo,hi,'start',[start])
      clip(lo,hi,'end',[end])
    } else clip(lo,hi,'sweep',[start,end])
  }
}

function isqrt(n) {
  if (n<2n) return n
  let a=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  for (;;) {
    const b=(a+n/a)>>1n
    if (b>=a) return a
    a=b
  }
}

function rationalPoint(lo,hi) {
  // Midpoints of rational approximations converge inside a strict gap.
  // Test inclusion exactly. A missed precision budget has no verdict.
  for (let bits=0;bits<=32768;bits=bits?bits*2:32) {
    const scale=1n<<BigInt(bits)
    function approx(p) {
      const k=p.r*scale*scale
      if (!p.z) return p.x*scale+p.u*isqrt(k)
      // Round the entire inner radical on the squared grid before
      // the outer root. The exact ordering check below is mandatory.
      const m=isqrt(p.q*(p.z*scale*scale)**2n)
      return p.x*scale+p.u*isqrt(p.z<0n?k-m:k+m)
    }
    const n=approx(lo)*hi.w+approx(hi)*lo.w,d=2n*lo.w*hi.w*scale
    const t=cut(n,d)
    if (order(lo,t)>=0 || order(t,hi)>=0) continue
    // Convert [0,1] to the signed parameter of verifySeparation.
    const m=2n*n-d
    let a=abs(m),b=d
    while (b) [a,b]=[b,a%b]
    const num=m/a,den=d/a
    if (den<=BigInt(Number.MAX_SAFE_INTEGER))
      return {numerator:Number(num),denominator:Number(den)}
    if (String(den).length<=32768)
      return {numerator:String(num),denominator:String(den)}
    return null
  }
  return null
}

// Sort and advance a frontier in the union of CLOSED intervals. When
// two disks just touch, the exact join must belong to both pieces.
export function segmentTrial(line,targets,r) {
  const out=[],pieces=[]
  assert.ok(!line.circle)
  for (const [i,target] of targets.entries()) intervals(line,target,r,i,out)
  out.sort((a,b)=>order(a.lo,b.lo)||order(b.hi,a.hi))
  let next=zero
  for (const {lo,hi,index,cap} of out) {
    if (order(lo,next)>0) return {point:rationalPoint(next,lo)}
    if (order(next,hi)>=0) continue
    const {x,u,r:root,w}=hi
    const encoded=hi.z?[u,root,hi.z,hi.q].map(String):String(u*root)
    const piece=[index,String(x),encoded,String(w)]
    if (cap!==undefined) piece.push(cap)
    pieces.push(piece)
    next=hi
    if (!order(next,one)) return {pieces}
  }
  return {point:rationalPoint(next,one)}
}

// Independent replay. For each end of a proposed piece, minimize the
// squared distance over the finite target segment by clamping its line
// projection. The segment plus a closed disk is convex, so these two
// endpoint checks suffice throughout the intervening straight source.
function near(line,target,t,radius) {
  const {x:n,u,w}=t
  const x=(line.a-target.a)*w+line.dx*n,dx=line.dx*u
  const y=(line.b-target.b)*w+line.dy*n,dy=line.dy*u
  const h=target.dx,k=target.dy,L=h*h+k*k
  const a=x*h+y*k,b=dx*h+dy*k
  function disk(X,Y) {
    return rootSign(t,X*X+Y*Y-(radius*w)**2n,dx*dx+dy*dy,2n*(X*dx+Y*dy))<=0
  }
  if (!L || rootSign(t,a,0n,b)<=0) return disk(x,y)
  if (rootSign(t,a-L*w,0n,b)>=0) return disk(x-w*h,y-w*k)
  // Interior projection, compare L times squared distance to L*radius².
  const c=x*x+y*y-(radius*w)**2n
  return rootSign(t,L*c-a*a,L*(dx*dx+dy*dy)-b*b,2n*(L*(x*dx+y*dy)-a*b))<=0
}

// Verify a radial projection across the entire subsegment. The
// outer disk and the selected angular half-planes are convex. For
// the inner exclusion, also check the nearest point of the line
// whenever the center foot falls between the submitted cuts.
function radial(line,circle,r,kind,lo,hi) {
  const {w,x,y,ax,ay,bx,by,rr,s,major}=circle
  assert.ok(major?kind==='start'||kind==='end':kind==='sweep',
    'invalid radial sector')
  const h=w*r,inner=rr>h*h
  for (const t of [lo,hi]) {
    const X=w*(line.a*t.w+line.dx*t.x)-x*t.w
    const Y=w*(line.b*t.w+line.dy*t.x)-y*t.w
    const U=w*line.dx*t.u,V=w*line.dy*t.u
    if (kind!=='end' && rootSign(t,s*(ax*Y-ay*X),0n,s*(ax*V-ay*U))<0) return false
    if (kind!=='start' && rootSign(t,s*(X*by-Y*bx),0n,s*(U*by-V*bx))<0) return false
    const a=X*X+Y*Y-(rr+h*h)*t.w*t.w,b=U*U+V*V,c=2n*(X*U+Y*V)
    const d=2n*h*t.w*t.w
    if (rootSign(t,a,b,c,-d,rr)>0 || (inner && rootSign(t,a,b,c,d,rr)<0)) return false
  }
  const U=line.dx,V=line.dy,L=U*U+V*V
  if (!L || !inner) return true
  const X=x-w*line.a,Y=y-w*line.b
  const foot=cut(X*U+Y*V,w*L)
  return order(foot,lo)<=0 || order(hi,foot)<=0 ||
    surd((X*V-Y*U)**2n-(rr+h*h)*L,2n*h*L,rr)>=0
}

function integer(s) {
  assert.ok(typeof s==='string' && s.length<=32769 && /^(0|-?[1-9][0-9]*)$/.test(s),
    'invalid segment integer')
  return BigInt(s)
}

export function verifySegmentPieces(line,targets,r,record) {
  const {pieces}=record
  assert.deepEqual(record,{pieces})
  assert.ok(!line.circle && Array.isArray(pieces) && pieces.length>0 &&
    pieces.length<=6*targets.length,'invalid segment pieces')
  let prev=zero
  for (const piece of pieces) {
    assert.ok(Array.isArray(piece),'invalid segment piece')
    const [index,x,k,w,cap]=piece
    assert.ok(Number.isSafeInteger(index) && index>=0 && index<targets.length,'invalid segment target')
    let target=targets[index]
    const d=integer(w)
    assert.ok(d>0n,'invalid segment denominator')
    let end
    if (Array.isArray(k)) {
      assert.equal(k.length,4,'invalid nested cut')
      const [u,r,z,q]=Array.from(k,integer)
      assert.ok(abs(u)===1n && z && q>0n && surd(r,z,q)>0,'invalid nested radical')
      end={x:integer(x),w:d,u,r,z,q}
    } else end=cut(integer(x),d,integer(k))
    assert.ok(order(prev,end)<0 && order(end,one)<=0,'invalid segment order')
    if (target.circle) {
      assert.equal(piece.length,5,'invalid segment target cap')
      if (cap===0 || cap===1)
        target={a:cap?target.c:target.a,b:cap?target.d:target.b,dx:0n,dy:0n}
    } else assert.equal(piece.length,4,'invalid segment piece')
    const valid=target.circle?radial(line,target.circle,r,cap,prev,end):
      near(line,target,prev,r) && near(line,target,end,r)
    assert.ok(valid,'unproved segment piece')
    prev=end
  }
  assert.equal(order(prev,one),0,'incomplete segment pieces')
}
