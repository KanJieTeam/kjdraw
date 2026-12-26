// Exact-circle fixtures. The centers and radii are binary64 values.
// Native horizontal seam positions are mathematical sums, never rounded here.
import assert from 'node:assert/strict'
const O=99_000_000,Q=2**-26,H=3*2**28
const disk=(x,y,r,clockwise=false)=>{
  assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&Math.max(Math.abs(x),Math.abs(y))<=1e9&&r>0&&r<=1e9)
  return {center:[x,y,0],radius:r,clockwise}
}
function residual(x,y){
  const z=x+y,b=z-x
  return (x-(z-b))+(y-b)
}
function hidden(x,y,r,cw=false){
  // Error-free TwoSum checks that neither seam endpoint is a double.
  assert.ok(residual(x,r)!==0&&residual(x,-r)!==0)
  return disk(x,y,r,cw)
}
const box=(x,y,u,v)=>[[x,y,0],[u,y,0],[u,v,0],[x,v,0]]
const reverse=p=>p.map((_,i)=>{
  const j=(p.length-i)%p.length
  return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
})
const flip=p=>Array.isArray(p)?reverse(p):{...p,clockwise:!p.clockwise}
const eo=(...contours)=>({fillRule:'evenodd',contours})
const nz=(...contours)=>({fillRule:'nonzero',contours})
const invert=r=>({fillRule:r.fillRule,contours:r.contours.map(flip).reverse()})
// Answer order: union, intersection, A minus B, B minus A and xor.
const disjoint=[2,0,1,1,2], cross=[1,1,1,1,2], nested=[1,1,[1,1],0,[1,1]]
const equal=[1,1,0,0,0],subset=[1,1,1,0,1],emptyA=[1,0,0,1,1]
const operations=['union','intersection','difference','xor']
const answer=(table,i,swap)=>{
  const v=table[i===3?4:i===2&&swap?3:i]
  return Array.isArray(v)?v.slice():[v,0]
}
const vertical=(x,r)=>[[x,-r,1],[x,r,1]]
const levels=[Q/4,Q/8,Q/16,Q/32,Q/64,Q/128]
const stack=levels.map((r,i)=>hidden(O,O,r,i%2!==0))

// Distances between the two centers are exactly Q. For exterior contacts
// the sum of the radii is Q+d. For interior contacts the difference is Q-d.
// No subtraction of rounded vertex coordinates enters these expectations.
function* contacts(){
  const delta=Q*2**-44
  for(const axis of ['x','y'])for(const inner of [false,true])for(const s of [-1,0,1]){
    const d=s*delta
    const A=hidden(O,O,inner?5*Q/4:Q/2)
    const B=hidden(O+(axis==='x'?Q:0),O+(axis==='y'?Q:0),(inner?Q/4:Q/2)+d,true)
    const label=s<0?'gap':s===0?'touch':'cross'
    yield {name:[inner?'inner':'outer',axis,label].join('-'),axis,s,A,B,
      table:s>0?cross:inner?nested:disjoint}
  }
}
function* regions(){
  for(const {name,A,B,table} of contacts())yield [name,nz(A),eo(B),table]
  // Four simultaneously active sides. At equality the four corner
  // pockets are separated by contacts. Just above it there are 4 more
  // caps outside the square. Below it there is a genuine hole.
  for(const s of [-1,0,1]){
    const a=eo(box(O-Q,O-Q,O+Q,O+Q)), b=nz(disk(O,O,Q+s*Q*2**-44))
    yield ['square-'+s,a,b,s<0?nested:[1,1,4,s>0?4:0,s>0?8:4]]
    // At H the ULP is 2^-23. For r=1+2^-52 the right cut has
    // y-H = +/-sqrt(2^-51+2^-104), both strictly below half a ULP.
    const c=nz(disk(H,H,1+s*2**-52,true))
    const clip=eo(box(H+1,H-2,H+3,H+2))
    yield ['seam-cut-'+s,c,clip,s>0?cross:disjoint]
  }
  for(const r of [2**-48,1+2**-28]){
    const c=hidden(O,0,r),v=vertical(O,r)
    const half=[[O,r,1],[O,-r,0]]
    // A horizontal seam is unrepresentable, yet the same circle has
    // exactly representable vertical endpoints and a native half-disk.
    yield ['orthogonal-seams-'+r,nz(c),eo(v),equal]
    yield ['orthogonal-subarc-'+r,nz(c),nz(half),subset]
    yield ['parity-cancel-'+r,eo(c,v),nz(c),emptyA]
    yield ['winding-cancel-'+r,nz(c,reverse(v)),nz(c),emptyA]
    yield ['winding-double-'+r,nz(c,v),eo(c),equal]
  }
  const c=disk(0,0,5)
  yield ['major-and-minor',nz(c),eo([[-4,3,2],[4,3,.5]]),equal]
  yield ['minor-chord',eo(c),nz([[-4,3,0],[4,3,.5]]),subset]
  // Six circles in a single rounding cell. From the exterior inward
  // A has mask 101010 and B (circles 2 and 5) has mask 011100.
  // U=111110, I=001000, A-B=100010, B-A=010100, XOR=110110.
  yield ['one-cell-shells',eo(...stack),eo(stack[1],stack[4]),
    [[1,1],[1,1],[2,2],[2,2],[2,2]]]
  yield ['collapsed-duplicate',nz(stack[0],flip(stack[0])),eo(stack[2]),emptyA]
  yield ['deep-subulp',eo(hidden(-O,O,2**-90)),nz(hidden(-O,O,2**-91)),nested]
  yield ['radius-limit',nz(hidden(2**-52,0,1e9)),eo(disk(0,0,1)),nested]
  yield ['center-limit',nz(hidden(-1e9,1e9,2**-45)),eo(),[1,0,1,0,1]]
}
// Every result index is operands.length plus its zero-based step number.
function* sequences(){
  for(const [name,A,B] of [
    ['tiny',eo(stack[0]),eo(stack[1])],
    ['big-radius',eo(hidden(2**-52,0,1e9)),eo(disk(0,0,1))],
  ]){
    // Subtraction isolates an annulus. Removing the
    // clipping seam again must preserve both boundary circles.
    const C=eo(box(-1e9,-1e9,name==='tiny'?O:0,1e9))
    for(const op of operations){
      const operands=[A,B,C]
      const steps=[['difference',0,1],['intersection',3,2],['difference',3,2],[op,4,5]]
        .map(([operation,left,right])=>({operation,left,right}))
      yield {id:'sequence/'+name+'/'+op,request:{operands,steps},
        expected:op==='intersection'?[0,0]:op==='difference'?[1,0]:[1,1]}
    }
  }
  // The tiny positive overlap has two unrepresentable event points.
  // The perpendicular bisector cuts it into two nonempty halves.
  for(const {name,A,B,axis,s} of contacts())if(s>0){
    const clip=axis==='x'?box(O-1,O-1,O+1,O):box(O-1,O-1,O,O+1)
    for(const op of operations){
      const steps=[['intersection',0,1],['intersection',3,2],['difference',3,2],[op,4,5]]
        .map(([operation,left,right])=>({operation,left,right}))
      yield {id:'sequence/'+name+'/'+op,request:{operands:[nz(A),eo(B),eo(clip)],steps},
        expected:op==='intersection'?[0,0]:[1,0]}
    }
  }
}
export function* algebraicCircleCases(){
  for(const [name,A,B,table] of regions())for(const reversed of [false,true]){
    const pair=reversed?[invert(A),invert(B)]:[A,B]
    for(const [i,operation] of operations.entries())for(const swap of [false,true]){
      yield {id:[name,reversed?'rev':'base',swap?'ba':'ab',operation].join('/'),
        request:{operation,operands:swap?[...pair].reverse():pair},expected:answer(table,i,swap)}
    }
  }
  yield* sequences()
}

const line=(x,y,u,v)=>[x,y,0,u,v]
function network(id,raw,V,E,C=1){
  // Euler: bounded faces = E - V + connected components.
  assert.ok(V>0&&E-V+C>=0)
  return {id,raw,expected:[V,E,E-V+C]}
}
function* networks(){
  for(const {name,A,B,axis,s} of contacts()){
    // Axial tangency identifies two seam endpoints. At a vertical
    // tangency neither endpoint is a seam and both halves split.
    if(s<0)yield network(name,[A,B],4,4,2)
    else if(s===0)yield network(name,[A,B],axis==='x'?3:5,axis==='x'?4:6)
    else yield network(name,[A,B],6,8)
    if(axis==='y'){
      const bridge=line(O,O-1,O,O+1)
      // The bridge hits four axial poles, or three distinct ones
      // at contact. A transversal crossing pair remains off the axis.
      yield network(name+'-axis',[A,B,bridge],s===0?9:s<0?10:12,s===0?12:s<0?13:17)
    }
  }
  const n=stack.length
  const dx=line(O-1,O,O+1,O),dy=line(O,O-1,O,O+1)
  yield network('shells',stack,2*n,2*n,n)
  yield network('shells-seam',[...stack,dx],2*n+2,4*n+1)
  yield network('shells-cross',[...stack,dx,dy],4*n+5,8*n+4)
  yield network('shells-copies',[...stack,...stack.map(flip),dx,dy],4*n+5,8*n+4)
  for(const r of [2**-48,1+2**-28]){
    const c=hidden(O,0,r)
    const v=[[O,-r,1,O,r],[O,r,1,O,-r]]
    yield network('vertical-'+r,[c,...v],4,4)
    yield network('vertical-chord-'+r,[c,...v,line(O,r,O,-r)],4,5)
    yield network('vertical-repeat-'+r,[c,flip(c),v[0],[O,r,-1,O,-r]],4,4)
  }
  const c=disk(0,0,5)
  yield network('shared-major',[c,[4,3,.5,-4,3],[-4,3,2,4,3]],4,4)
  yield network('shared-and-chord',[c,[4,3,.5,-4,3],line(-4,3,4,3)],4,5)
  for(const s of [-1,0,1]){
    const raw=[disk(H,H,1+s*2**-52),line(H+1,H-2,H+1,H+2)]
    yield network('seam-cut-'+s,raw,s>0?6:4,s>0?7:s===0?4:3,s<0?2:1)
  }
  yield network('center-limit',[hidden(-1e9,1e9,2**-45)],2,2)
  yield network('radius-limit',[hidden(2**-52,0,1e9)],2,2)
}
export function* circleNetworkCases(){
  for(const row of networks()){
    yield row
    const raw=row.raw.map(e=>Array.isArray(e)?[e[3],e[4],-e[2],e[0],e[1]]:flip(e)).reverse()
    yield {...row,id:row.id+'/reverse',raw}
  }
}
