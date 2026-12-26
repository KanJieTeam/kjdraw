import assert from 'node:assert/strict'
import {test} from 'node:test'
import {verifySeparation} from './algebraic-audit-sweep-hausdorff.mjs'

const sq=x=>x*x
const add=([x,y],[u,v])=>[x+u,y+v]
const sub=([x,y],[u,v])=>[x-u,y-v]
const mul=([x,y],k)=>[x*k,y*k]
const rot=([x,y])=>[-y,x]
const dot=([x,y],[u,v])=>x*u+y*v
const norm=v=>dot(v,v)
const cross=(u,v)=>dot(rot(u),v)

function atom(a,b,k=0) {
  let t=k,q=1n
  while (!Number.isInteger(t)) { t*=2; q*=2n }
  const A=a.map(BigInt),B=b.map(BigInt),D=sub(B,A),p=BigInt(t)
  if (!k) return {A,B,D,k}
  // C/H is the center. U/H goes from the center to the arc midpoint.
  const s=p<0n?-1n:1n,H=4n*s*p*q
  const C=add(mul(add(A,B),H/2n),mul(rot(D),s*(sq(q)-sq(p))))
  const U=mul(rot(D),-s*(sq(q)+sq(p)))
  return {A,B,D,k,p,q,C,H,U}
}

function sample({A,B,k,p,q,C,H,U},m,n) {
  if (!k) return [add(mul(A,n-m),mul(B,n+m)),2n*n]
  // Rotate the midpoint radius through 2 atan(k m/n).
  const u=q*n,v=p*m,g=sq(u)+sq(v)
  const V=add(mul(U,sq(u)-sq(v)),mul(rot(U),2n*u*v))
  return [add(mul(C,g),V),H*g]
}

function root(n) {
  if (!n) return 0n
  let x=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  for (;;) {
    const y=(x+n/x)>>1n
    if (y>=x) return x
    x=y
  }
}

// Floor the distance in units of 2^-80. For d² = (a - 2 sqrt(b))/w,
// rounding the subtracted radical up gives the exact floor of 2^160 d².
const bits=80,grid=1n<<BigInt(bits)
function ticks(a,w,b=0n) {
  const scale=sq(grid)
  const ceil=b?root(4n*b*sq(scale)-1n)+1n:0n
  return root((a*scale-ceil)/w)
}

function radialOnArc(a,r,b,d) {
  if (a<0n) return b>=0n || sq(a)*r>=sq(b)*d
  return b>=0n && sq(a)*r<=sq(b)*d
}

function distance([X,W],{A,B,D,k,p,C,H,U}) {
  const PA=sub(X,mul(A,W)),PB=sub(X,mul(B,W))
  const end=()=>ticks(norm(PA)<norm(PB)?norm(PA):norm(PB),sq(W))
  if (!norm(D)) return end()
  if (!k) {
    const t=dot(PA,D)
    if (t<=0n || t>=W*norm(D)) return end()
    return ticks(sq(cross(D,PA)),sq(W)*norm(D))
  }

  const V=sub(mul(X,H),mul(C,W)),d=norm(V),r=norm(U)
  if (!d) return ticks(r,sq(H))
  // The radial foot lies on the closed arc iff a sqrt(r) <= b sqrt(d).
  // This signed chord-side test also selects the correct major arc.
  const a=p*cross(D,V),b=p*cross(D,sub(mul(A,H),C))
  if (!radialOnArc(a,r,b,d)) return end()
  return ticks(d+r*sq(W),sq(H*W),d*r*sq(W))
}

function check(src,targets,{m=0,n=1,scale=0,side=0,edge=0,expected}) {
  const P=sample(src,BigInt(m),BigInt(n))
  const lo=targets.map(t=>distance(P,t)).reduce((x,y)=>x<y?x:y)
  if (expected!==undefined) assert.equal(lo,BigInt(expected)*grid)
  const graph={edges:targets.map((_,i)=>({from:2*i,to:2*i+1}))}
  const image=atoms=>({
    points:atoms.flatMap(({A,B})=>[A,B].map(v=>v.map(x=>Number(x)*2**scale))),
    bulges:atoms.map(t=>t.k)
  })
  const images=[image(targets.with(edge,src)),image(targets)]
  if (side) images.reverse()
  const witness={side,edge,numerator:m,denominator:n}
  function verify(t) {
    const bit=t&-t
    const radius={mantissa:String(t/bit),exponent:scale-bits+bit.toString(2).length-1}
    verifySeparation(graph,...images,witness,radius)
  }
  if (lo) verify(lo)
  assert.throws(()=>verify(lo+1n),/unproved separation/)
}

test('radial foot at an endpoint, excluded foot, center and exact contact',()=>{
  for (const s of [-1,1]) {
    const minor=atom([-8,0],[8,0],s/2),major=atom([-8,0],[8,0],2*s)
    const point=(x,y)=>atom([x,s*y],[x,s*y],-3)
    // Centers (0, ±6s), radius 10. The first ray hits the right endpoint.
    check(point(12,-3),[minor],{expected:5})
    check(point(0,-1),[minor],{expected:3})
    check(point(0,6),[major],{side:1,expected:10})
    check(major,[point(0,-6)],{m:-7,n:11,expected:10})
    check(point(0,-6),[major],{side:1,expected:10})
    check(point(0,-16),[minor,major],{scale:-1074,side:1,edge:1,expected:0})
  }
})

test('seeded radial and segment distances bracket separation to one grid step',()=>{
  let seed=0x1690122
  const rand=n=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return Math.floor(seed/2**32*n)
  }
  const pick=a=>a[rand(a.length)]
  const pair=()=>[rand(401)-200,rand(401)-200]
  function randomAtom() {
    const a=pair(),k=rand(64)?pick([0,0,1,2,0.5,rand(2048)*2**-rand(20),rand(4096)/1024]):
      pick([Number.MIN_VALUE,Number.MAX_VALUE])
    return atom(a,rand(13)?pair():a,rand(2)?k:-k)
  }
  for (let i=0;i<8192;i++) {
    const targets=Array.from({length:i%4?1:2+rand(4)},randomAtom)
    const n=pick([7,65536,1+rand(1000),Number.MAX_SAFE_INTEGER])
    const m=pick([-n,n,0,n-1,1-n,rand(n),-rand(n)])
    const scale=pick([-1074,-500,0,64,1015])
    try {
      check(randomAtom(),targets,{m,n,scale,side:rand(2),edge:rand(targets.length)})
    } catch (error) {
      throw new Error('radial separation sample '+i,{cause:error})
    }
  }
})
