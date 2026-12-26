// Node.js 22. Raw cases only. No dependency on a particular API transport.
import assert from 'node:assert/strict'
const reverse=p=>p.map((_,i)=>{
 const j=p.length-1-i
 return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
})
const flipY=p=>reverse(p.map(([x,y,k])=>[x,-y,-k]))
const rot=p=>p.map(([x,y,k])=>[-y,x,k])
const rect=(x,y,u,v)=>[[x,y,0],[u,y,0],[u,v,0],[x,v,0]]
// Every profile uses disjoint x intervals. Arc chords are horizontal
// and |k|<=1, so x is monotone, including the straight connectors.
function strip(spec,above) {
 const end=14*spec.length
 const p=spec.flatMap(([dx,v,w,z],j)=>[[14*j+7+dx-w,v,z],[14*j+7+dx+w,v,0]])
 const band=[[0,spec[0][1],0],...p,[end,spec.at(-1)[1],0]]
 return above?[...band,[end,18,0],[0,18,0]]:[[0,-18,0],[end,-18,0],...reverseOpen(band)]
}
function reverseOpen(p){
 return p.map((_,i)=>{const j=p.length-1-i;return [p[j][0],p[j][1],j?-p[j-1][2]:0]})
}
function profile(n,kind) {
 const upper=[],lower=[]
 for(let i=0;i<n;i++){
   const t=i%2?-1:1
   const q=[0,i%3-1,5,-t]
   upper.push(q)
   const h=q[1]
   const other=[
    [0,h+t*3,4,-t/2], // same circle, shorter subarc
    [0,h+t*10,5,t], // exact external tangency
    [0,h+t*3,5,-t], // parallel shifted circles
    [0,h,5,t], // complementary semicircles
    [0,h,5,-t], // same support and endpoints
    [1,h,5,-t], // cross at a non-rational ordinate
    [0,h+t*5,5,0], // tangent line
   ]
   lower.push(other[kind<0?i%other.length:kind])
 }
 return [upper,lower]
}
function comb(n) {
 const L=3*n+2
 const p=[[-L,-L-8,0],[L,-L-8,0],[L,-L-4,0]]
 for(let j=n-1;j>=0;j--){
   const x=6*j-3*(n-1)
   p.push([x+1,-L-4,0],[x+1,L,j%2?1:-1],[x-1,L,0],[x-1,-L-4,0])
 }
 p.push([-L,-L-4,0])
 return p
}
function* families(){
 for(const n of [2,5,11]){
  for(const kind of [-1,0,1,3,6]){
   const [a,b]=profile(n,kind)
   for(const above of [true,false]){
    yield {name:'profile-'+n+'-'+kind+'-'+above,a:strip(a,false),b:strip(b,above)}
   }
  }
 }
 for(const n of [3,7,11,15]){
   const a=comb(n)
   yield {name:'cross-combs-'+n,a,b:rot(a),n}
   yield {name:'tangent-combs-'+n,a,b:flipY(a).map(([x,y,k])=>[x,y+2*(3*n+3),k])}
 }
 let state=981731
 const next=n=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return (state>>>8)%n}
 const k=[-1,-.75,-.375,-.0625,0,0,.25,.5,.875,1]
 const random=()=>[next(3)-1,next(9)-4,2+next(4),k[next(k.length)]]
 for(let i=0;i<24;i++){
  const n=3+next(8)
  const A=Array.from({length:n},random), B=A.map(a=>next(4)?random():a)
  yield {name:'random-'+i,a:strip(A,false),b:strip(B,i%2===0)}
 }
 const control=rect(-2,-2,3,3)
 yield {name:'dense-cross-combs',a:comb(35),b:rot(comb(35)),n:35}
 // Keep the original IDs so the former budget controls can be compared directly.
 yield {name:'oversize',a:comb(46),b:rot(comb(46)),n:46}
 yield {name:'subdivision-limit',a:comb(54),b:rot(comb(54)),n:54}
 yield {name:'self-cross',a:[[0,0,0],[2,2,0],[2,0,0],[0,2,0]],b:control,kind:'invalid'}
 yield {name:'repeated',a:[[0,0,0],[1,0,0],[0,1,0],[1,0,0],[1,1,0]],b:control,kind:'invalid'}
 yield {name:'overlap',a:[[0,0,0],[2,0,0],[1,0,0],[1,1,0]],b:control,kind:'invalid'}
}

function* extreme(){
 for(const e of [16,128,600,970,1022,1074]){
  const d=2**-e
  // Two shallow caps crossing near their apices.
  yield {name:'shallow-'+e,a:[[-1,0,0],[1,0,d]],b:[[-1,d,d],[1,d,0]]}
  // Two full disks whose centers differ by a subnormal shift.
  yield {name:'coaxial-'+e,a:[[-1,0,1],[1,0,1]],b:[[-1,d,1],[1,d,1]]}
  // A line sharing one tangent endpoint while the second root approaches it.
  yield {name:'sliver-'+e,a:[[-1,-1,1],[1,-1,1]],b:[[-2,-d,0],[2,d,0],[2,2,0],[-2,2,0]]}
  // Huge sagitta-to-chord ratio at a very short chord.
  yield {name:'major-'+e,a:[[-d,0,0],[d,0,2**19]],b:[[-1,d,0],[1,d,0],[1,2,0],[-1,2,0]]}
 }
}

function* graphCases(familyList,frames){
 for(const {name,a,b,n,kind='simple'} of familyList){
  for(const i of frames.keys()){
   const [u,v,o,s]=frames[i]
   const transform=(p,j)=>{
    const q=p.map(([x,y,k])=>{
      const r=u*x-v*y,t=s*(v*x+u*y)
      assert.ok(o+r-o===r && -o+t+o===t)
      return [o+r,-o+t,s*k]
    })
    const start=(i*7+j*3)%p.length
    const raw=q.slice(start).concat(q.slice(0,start))
    return i&(1<<j)?reverse(raw):raw
   }
   const contours=[transform(a,0),transform(b,1)]
   if(i>=2)contours.reverse()
   for(const operation of ['intersection','difference','union']){
     // Euler characteristic of two disks minus n^2 distinct bar intersections: 2-n^2.
     const expected=!n?undefined:operation==='intersection'?[n*n,0]:operation==='union'?[1,n*n-1]:[1+n*n,0]
     yield {id:[name,i,operation].join('/'),kind,expected,request:{operation,contours,tolerance:1e-7}}
   }
  }
 }
}

function* wide(){
 for(const j of [1,42,50,51,52,53]){
  const d=(2**j-1)*Number.MIN_VALUE
  const w=2**28
  yield {name:'closed-caps-'+j,a:[[-w,0,0],[w,0,d]],b:[[-w,w*d,d],[w,w*d,0]]}
  yield {name:'oblique-cross-'+j,a:[[-w,0,0],[w,0,d]],b:[[Number.MIN_VALUE,-w,d],[0,w,0]]}
  yield {name:'skew-shallow-'+j,a:[[-w,0,0],[w,0,d]],b:[[-w,Number.MIN_VALUE,d],[w,w*d,0]]}
 }
}

export function* algebraicStressCases(){
 for(const row of graphCases(families(),[[1,0,0,1],[1,0,0,-1],[3,4,99000000,1],[5,-12,-181000000,-1]]))
   yield {...row,suite:'mixed'}
 for(const row of graphCases(extreme(),[[1,0,0,1],[1,0,0,-1],[0,1,0,1],[0,1,0,-1]]))
   yield {...row,suite:'extreme'}
 for(const row of graphCases(wide(),[[1,0,0,1]]))
   yield {...row,suite:'wide'}
}
