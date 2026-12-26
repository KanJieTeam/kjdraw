// Analytical ARC arrangements, independent of SDK trigonometry and clipping.
// Horizontal support seams are vertices of ARC and CIRCLE, never implicit
// vertical ones. Every distinct source endpoint survives overlap reduction.
const P=Math.PI, T=2*P, H=P/2, Q=P/4, tiny=Number.MIN_VALUE
const line=(x,y,u,v)=>[x,y,0,u,v]
const circle=(x,y,radius,clockwise=false)=>({center:[x,y,0],radius,clockwise})
const arc=(x,y,r,startAngle,endAngle,clockwise=false)=>({
  ...circle(x,y,r,clockwise),startAngle,endAngle,
})
const flip=a=>Array.isArray(a)?[a[3],a[4],-a[2],a[0],a[1]]:
  a.startAngle===undefined?{...a,clockwise:!a.clockwise}:
  {...a,clockwise:!a.clockwise,startAngle:a.endAngle,endAngle:a.startAngle}
function row(id,raw,V,E,C=1){
  const F=E-V+C
  if(!Number.isInteger(F)||F<0||C<1)throw Error(id)
  return {id:'angle/'+id,raw,expected:[V,E,F]}
}

// Count covered circular intervals in units of 2^-1074 radians, treating
// the binary64 value T as exactly one turn. No rounded remainder or sin/cos.
const bits=new DataView(new ArrayBuffer(8))
function units(x){
  bits.setFloat64(0,Math.abs(x))
  const b=bits.getBigUint64(0), e=b>>52n, f=b%(1n<<52n)
  return (x<0?-1n:1n)*(e?((1n<<52n)+f)<<(e-1n):f)
}
const turn=units(T)
const mod=x=>(x%turn+turn)%turn
function shared(id,raw){
  const cuts=new Set([0n,turn/2n])
  const spans=raw.map(a=>{
    if(a.startAngle===undefined)return [0n,turn]
    let s=mod(units(a.startAngle)),t=mod(units(a.endAngle))
    if(a.clockwise)[s,t]=[t,s]
    if(s===t)throw Error('zero sweep '+id)
    cuts.add(s); cuts.add(t)
    return [s,mod(t-s)]
  })
  const sorted=[...cuts].sort((a,b)=>a<b?-1:1)
  const used=new Set()
  let E=0
  for(const [i,x] of sorted.entries()){
    if(spans.some(([s,d])=>mod(x-s)<d)){
      used.add(x)
      used.add(sorted[(i+1)%sorted.length])
      E++
    }
  }
  // A single support bounds a face iff its full revolution is covered.
  return {id:'angle/support/'+id,raw,expected:[used.size,E,Number(E===sorted.length)]}
}

function* intervals(){
  const u=2**-51
  for(const [name,x,y,r] of [
    ['unit',0,0,1],['hidden',2**29,-(2**29),2**-48],
    ['large',-1e9,1e9,1e9],
  ]){
    const a=(s,t,cw=false)=>arc(x,y,r,s,t,cw)
    const c=circle(x,y,r)
    for(const [label,raw] of [
      ['quarter',[a(0,H)]],
      ['major',[a(Q,-Q)]],
      ['wrap',[a(-Q,Q)]],
      ['two-seams',[a(-Q,P+Q)]],
      ['negative',[a(-T-Q,-P-Q,true)]],
      ['turns',[a(8*T+Q,-4*T-Q)]],
      ['half-min',[a(0,tiny)]],
      ['near-turn',[a(tiny,0)]],
      ['micro-cross',[a(-tiny,tiny)]],
      ['micro-gap',[a(tiny,-tiny)]],
      ['left-cross',[a(P-u,P+u)]],
      ['left-gap',[a(P+u,P-u)]],
      ['left-partition',[a(P-u,P),a(-P,-P+u),a(P+u,P-u,true)]],
      ['detached',[a(Q,H),a(-Q,-H,true),a(P-u,P+u)]],
      ['closed',[a(Q,H),a(H,Q)]],
      ['reflected',[a(-Q,Q),a(Q,-Q,true),a(T,-T+H)]],
      ['loop-fragments',[a(0,H),a(H,P),a(-P,-H),a(-H,0)]],
      ['overlap',[a(Q,-H),a(P+Q,-Q),a(-Q,H),a(P,-P+u,true)]],
      ['circle',[c,a(-H,H),a(Q,H),a(Q,-Q,true)]],
      ['invisible-gap',[a(tiny,H),a(H,-tiny)]],
      ['invisible-closure',[a(tiny,H),a(H,-tiny),a(-tiny,tiny)]],
      ['aliased',[a(0,H),a(T,H-T),a(-T,H+T),a(H,-T,true)]],
      ['ulp-chain',[c,...[-2,-1,0,1].map(k=>a(P+k*u,P+(k+1)*u))]],
    ])yield shared(name+'/'+label,raw)
  }
}

function* contacts(){
  // Two opposing halves for external contact, facing the same direction
  // for internal contact. At centre distance R +/- r the seam pair
  // coalesces in the horizontal case, or both interiors split vertically.
  for(const [scale,o,d] of [['unit',0,1],['subulp',2**29,2**-23]]){
    for(const vertical of [false,true])for(const inner of [false,true]){
      for(const sign of [-1,0,1]){
        const r=inner?d:d/2
        const R=inner?2*d:d/2
        // Move the radius of the second support exactly one ulp either way.
        // In both families larger r gives two intersections.
        const b=r*(sign<0?1-2**-53:sign>0?1+2**-52:1)
        const x=vertical?o:o+d, y=vertical?o+d:o
        const A=vertical?arc(o,o,R,0,P):arc(o,o,R,-H,H)
        const B=vertical?arc(x,y,b,0,P,!inner):arc(x,y,b,-H,H,!inner)
        const id=['contact',scale,vertical?'y':'x',inner?'in':'out',sign].join('/')
        const C=sign<0?2:1
        const v=vertical?[4,5,6]:[6,5,8], e=vertical?[2,4,6]:[4,4,8]
        yield row(id,[A,B],v[sign+1],e[sign+1],C)
        // Completing the first circle adds the opposite half, with
        // exactly the same two endpoints and no extra intersections.
        yield row(id+'/disk',[A,circle(o,o,R),B],v[sign+1]+Number(!vertical),
          e[sign+1]+(vertical?1:2),C)
      }
    }
  }
}

function* lineCuts(){
  for(const k of [-1,0,1]){
    const w=k<0?1-2**-53:k>0?1+2**-52:1
    const C=k>0?2:1
    const h=line(-2,w,2,w),v=line(w,-2,w,2)
    // Horizontal line through upper half, vertical through right half.
    yield row('line/north/'+k,[arc(0,0,1,0,P),h],[6,5,4][k+1],[6,4,2][k+1],C)
    yield row('line/east/'+k,[arc(0,0,1,-H,H),v],[7,5,5][k+1],[7,4,3][k+1],C)
    // The ray x=y cuts at Q exactly. Before Q no intersection; at Q
    // only the ray splits; after Q both curve and ray split.
    yield row('line/diagonal/'+k,[arc(0,0,1,0,Q+k*2**-53),line(0,0,2,2)],
      k>0?5:4,k+3,k<0?2:1)
    // At +/- minimum subnormal the horizontal seam and the adjacent
    // endpoint are distinct even when both project to (1,0).
    yield row('line/axis/'+k,[arc(0,0,1,-Q,k*tiny),line(0,0,2,0)],
      k>0?5:4,k+3,k<0?2:1)
  }
  const small=arc(2**29,2**29,2**-46,-tiny,tiny)
  yield row('line/hidden',[small,line(2**29,2**29,2**29+1,2**29)],5,4)
  const closed=[arc(0,0,5,0,P),line(-5,0,5,0)]
  yield row('line/diameter',closed,2,2)
  yield row('line/diameter-and-radius',[...closed,line(0,0,0,5)],4,5)
  yield row('line/tangent-end',[arc(0,0,5,Q,H),line(-6,5,6,5)],4,3)
}

function* bulges(){
  const a=arc(0,0,5,0,P),b=arc(0,0,5,-H,H)
  const upper=[5,0,1,-5,0], lower=[-5,0,1,5,0],right=[0,-5,1,0,5]
  const top=[4,3,.5,-4,3],rest=[-4,3,2,4,3]
  yield row('bulge/equal',[a,upper,flip(upper)],2,1)
  yield row('bulge/complete',[a,lower,flip(upper)],2,2)
  yield row('bulge/vertical',[b,right],3,2)
  yield row('bulge/quarter',[a,right],4,3)
  yield row('bulge/cap',[a,top],4,3)
  yield row('bulge/chord',[a,top,line(-4,3,4,3)],4,4)
  yield row('bulge/complement',[a,rest],4,4)
  yield row('bulge/four',[a,b,top,rest],6,6)
  yield row('bulge/eight',[a,b,top,rest,line(-5,0,5,0),line(0,-5,0,5)],7,10)
}

export function* angleNetworkCases(){
  for(const suite of [intervals,contacts,lineCuts,bulges])for(const c of suite()){
    yield c
    yield {...c,id:c.id+'/reverse',raw:c.raw.map(flip).reverse()}
  }
}


export function* mixedAngleCases(count=512){
 let seed=0x5eedaa
 const rand=n=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>5)%n
 const P=Math.PI,H=P/2
 const angles=[0,P,H,-H,2*P,1,1+Number.EPSILON,1-Number.EPSILON,-3,3,-1,0.01,0.7,5.6,4.5,-P/4,P/4]
 const pick=()=>angles[rand(angles.length)]
 for(let i=0;i<count;i++){
  const x=[0,2**27,-1e8,17][rand(4)],y=[0,2**23,-1e6,11][rand(4)]
  const r=[1,2,3,4][rand(4)]
  const raw=[]
  const a=()=>{let s=pick(),e=pick();while(!(Math.abs(e-s)%(2*P)))e=pick()
    return {startAngle:s,endAngle:e,clockwise:!!rand(2)}}
  const circle=(x,y,radius)=>({center:[x,y,0],radius,clockwise:!!rand(2)})
  const add=()=>raw.push({...circle(x,y,r),...a()})
  add();add()
  const size=rand(8)+2
  for(let j=0;j<size;j++){
    const [u,v]=[x+rand(9)-4,y+rand(9)-4]
    const radius=1+rand(4)
    const circleAt=circle(u,v,radius)
    switch(rand(7)){
      case 0: raw.push([x-r,y,rand(2)?-1:1,x+r,y]);break
      case 1: raw.push([u,v,0,u+6,v+rand(4)]);break
      case 2: raw.push(circleAt);break
      case 3: raw.push([u,v,[1,-0.25,1.25,-3][rand(4)],u+2,v+1]);break
      case 4: add();break
      default:raw.push({...circleAt,...a()});break
    }
  }
  yield {id:'angle/random/'+i,raw}
 }
}
