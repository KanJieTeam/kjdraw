// Node 22. Independent witnesses for Boolean programs over exact regions.
// All geometry is supplied as raw [x,y,bulge] vertices, never clipped here.
import assert from 'node:assert/strict'
const eo=(...contours)=>({fillRule:'evenodd',contours})
const nz=(...contours)=>({fillRule:'nonzero',contours})
const box=(l,b,r,t)=>[[l,b,0],[r,b,0],[r,t,0],[l,t,0]]
const circle=(x,y,r,v=false)=>v?[[x,y-r,1],[x,y+r,1]]:[[x-r,y,1],[x+r,y,1]]
const rev=p=>p.map((_,i)=>{
  const j=(p.length-i)%p.length
  return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
})
const ops=['union','intersection','difference','xor']
function program(operands){
  const steps=[]
  const put=(operation,left,right)=>{
    const target=operands.length+steps.length
    assert.ok([left,right].every(v=>Number.isInteger(v)&&v>=0&&v<target))
    steps.push({operation,left,right})
    return target
  }
  const finish=(id,expected)=>{
    assert.ok(operands.length>=1&&operands.length<=256&&steps.length>=1&&steps.length<=1024)
    return {id,request:{operands,steps},expected}
  }
  return {put,finish}
}

// Local coordinates about (O,O), q=ulp(O). Intersect a unit disk with
// y >= 1 + m(x-q), m=q/32. The two exact x coordinates are
// (-m(1-mq) +/- (q/32) sqrt(65-q^2))/(1+m^2). The scaled radicand
// 65*2^52-1 is 3 mod 4. Both roots have |x|<10q/32 and |y-1|<q/2.
// Therefore flattening to f64 maps BOTH roots to (O,O+1).
function oblique(){
  const O=99_000_000,q=2**-26
  const cap=(w,s=1)=>eo([
    [O+s*q-w,O+1-s*q,0],[O+s*q+w,O+1+s*q,0],
    [O+s*q+w,O+3+s*q,0],[O+s*q-w,O+3-s*q,0],
  ])
  assert.equal(O+q-O,q)
  assert.equal((65n*(1n<<52n)-1n)%4n,3n)
  return [nz(circle(O,O,1)),cap(32),eo(box(O-2,O-2,O,O+2)),cap(64),cap(32,-1)]
}

// Equal disks. The two roots have y=r-d/2 and x=O +/- sqrt(rd-d^2/4).
// 0 < rd-d^2/4 < (ulp(O)/2)^2. The horizontal and vertical bisectors
// are themselves exactly representable. They divide the lens into quarters.
function twin(){
  const O=99_000_000,r=1/8,d=2**-54
  assert.ok(r*d-d*d/4>0&&r*d-d*d/4<2**-54)
  return [eo(circle(O,0,r,true)),nz(circle(O,2*r-d,r,true)),
    eo(box(O-1,-1,O,1)),nz(box(O-1,-1,O+1,r-d/2))]
}

function transform(operands,i){
  return operands.map(({contours,fillRule},j)=>({fillRule,contours:contours.map(p=>{
    const a=p.map(([x,y,k])=>i===1?[y,x,-k]:i===2?[-x,-y,k]:[x,y,k])
    const start=(i+j)%p.length
    const b=a.slice(start).concat(a.slice(0,start))
    return i===1?rev(b):b
  })}))
}

function* lensCases(){
  for(const [family,source] of [['oblique',oblique()],['twin',twin()]]){
    for(let frame=0;frame<3;frame++){
      const data=transform(source,frame)
      for(const name of ['left','right','seam','whole','xor-recover','reclip','notch']){
        const {put,finish}=program(data)
        const lens=put('intersection',0,1)
        const left=()=>put('intersection',lens,2)
        const right=()=>put('difference',lens,2)
        if(name==='left')left()
        if(name==='right')right()
        if(name==='seam')put('intersection',left(),right())
        if(name==='whole')put('union',left(),right())
        if(name==='xor-recover')put('xor',put('xor',lens,2),2)
        if(name==='reclip')put('intersection',put('xor',left(),right()),3)
        if(name==='notch')put('difference',0,put('union',left(),right()))
        yield finish([family,frame,name].join('/'),[name==='seam'?0:1,0])
      }

      if(family==='oblique'){
        // All cap points have x<q. Halving m cuts off a smaller cap.
        // The residual band has positive thickness on both sides of x=0.
        for(const name of ['band','left-band','split-band','mirror-xor','mirror-intersection','restore']){
          const {put,finish}=program(data)
          const big=put('intersection',0,1)
          const other=put('intersection',0,name.startsWith('mirror')?4:3)
          if(name==='mirror-xor')put('xor',big,other)
          else if(name==='mirror-intersection')put('intersection',big,other)
          else{
            const band=put('difference',big,other)
            if(name==='left-band')put('intersection',band,2)
            if(name==='split-band')put('xor',put('intersection',band,2),put('difference',band,2))
            if(name==='restore')put('union',band,other)
          }
          // The two mirrored slivers meet only at the line crossing.
          yield finish([family,frame,name].join('/'),[name==='mirror-xor'?2:1,0])
        }
      }else{
        for(const name of ['opposite','rebuild','missing-quarter','complement']){
          const {put,finish}=program(data)
          const lens=put('intersection',0,1)
          const west=put('intersection',lens,2),east=put('difference',lens,2)
          const sw=put('intersection',west,3),ne=put('difference',east,3)
          const diagonal=put('union',sw,ne)
          if(name==='rebuild')put('union',diagonal,put('difference',lens,diagonal))
          if(name==='missing-quarter')put('union',diagonal,put('intersection',east,3))
          if(name==='complement')put('difference',lens,diagonal)
          yield finish([family,frame,name].join('/'),[name==='opposite'||name==='complement'?2:1,0])
        }
      }
    }
  }
}

// Each bit identifies a known open cell. Only neighboring sectors share
// radial sides. Disks give a linear stack of shells, outside to inside.
// A transition 0->1 begins an exterior, 1->0 begins a hole.
const apply=(op,a,b)=>op==='union'?a|b:op==='intersection'?a&b:op==='difference'?a&~b:a^b
function expected(mask,n,cyclic){
  let on=cyclic&&!!(mask&(1n<<BigInt(n-1))),out=0,holes=0
  for(let i=0;i<n;i++){
    const next=!!(mask&(1n<<BigInt(i)))
    if(next&&!on)out++
    if(!next&&on&&!cyclic)holes++
    on=next
  }
  if(cyclic&&!out&&on)out=1
  return [out,holes]
}
function shapeProgram(id,items,n,cyclic,rounds){
  const {put,finish}=program(items.map(x=>x.region))
  const masks=items.map(x=>x.mask)
  function step(op,l,r){
    const target=put(op,l,r)
    masks[target]=apply(op,masks[l],masks[r])
    return target
  }
  let last=0
  for(let i=1;i<items.length;i++)last=step('xor',last,i)
  // X = (X minus Y) union (X intersect Y), with Y changing every time.
  // Both branches always reference the same upstream, non-input result.
  for(let i=0;i<rounds;i++){
    const k=i%items.length
    const split=step('difference',last,k)
    const inside=step('intersection',last,k)
    last=step('union',split,inside)
  }
  return {step,finish:()=>finish(id,expected(masks.at(-1),n,cyclic)),last}
}
function maskOf(weights,rule,radial){
  let winding=0,mask=0n
  for(const [i,w] of weights.entries()){
    winding=radial?winding+w:w
    if(rule==='evenodd'?winding%2!==0:winding!==0)mask|=1n<<BigInt(i)
  }
  return mask
}
function* atomCases(){
  const radii=[12,10,10-2**-24,8,7,7-2**-24,3,2,1]
  const samples=[
    [1,-1,1,0,-1,1,-1,0,1],
    [0,2,-1,1,-1,0,0,-1,0],
    [0,0,1,-1,0,1,0,-1,0],
    [0,1,-1,1,1,-1,-1,0,1],
  ]
  const fan=[[5,0],[3,4],[0,5],[-3,4],[-5,0],[-3,-4],[0,-5],[3,-4]]
  for(const cyclic of [false,true])for(let variant=0;variant<4;variant++){
    const n=cyclic?8:9
    const items=samples.map((weights,j)=>{
      const rule=(j+variant)%2?'evenodd':'nonzero'
      const w=weights.slice(0,n)
      const rings=w.flatMap((k,i)=>Array.from({length:Math.abs(k)},(_,s)=>{
        const p=cyclic?[[0,0,0],[...fan[i],.125],[...fan[(i+1)%n],0]]:
          circle(0,0,radii[i],(i+j+s)%2)
        return k<0?rev(p):p
      }))
      // Alternating fan inputs revisit the hub in a single closed walk.
      const region={fillRule:rule,contours:cyclic&&j%2?[rings.flat()]:rings}
      return {region,mask:maskOf(w,rule,!cyclic)}
    })
    for(const op of ops){
      const p=shapeProgram([cyclic?'fan':'shell',variant,op].join('/'),items,n,cyclic,variant+1)
      p.step(op,p.last,(variant+1)%items.length)
      yield p.finish()
    }
  }

  // Exercise the upper index limits. Every operand and step contributes.
  const items=Array.from({length:256},(_,j)=>({
    region:eo(circle(0,0,256-j,j%2)),
    mask:((1n<<256n)-1n)^((1n<<BigInt(j))-1n)
  }))
  const limit=shapeProgram('limits/256/1024',items,256,false,256)
  limit.step('union',limit.last,limit.last)
  yield limit.finish()
}

function* crossingCases(){
  // Two self-crossing bow ties partition a square into four sectors.
  const a=[[-4,-4,0],[4,4,0],[-4,4,0],[4,-4,0]]
  const b=a.map(([x,y])=>[-y,x,0])
  const square=box(-4,-4,4,4)
  for(const rule of ['evenodd','nonzero']){
    const raw={fillRule:rule,contours:[a]}
    const single=program([raw])
    single.put('union',0,0)
    yield single.finish('single/'+rule,[2,0])
    for(const op of ops){
      const {put,finish}=program([raw,nz(b),eo(square)])
      const full=put('xor',0,1)
      const restored=put('difference',full,0)
      const same=put('intersection',restored,1)
      put(op,same,2)
      yield finish('bowtie/'+rule+'/'+op,[op==='difference'?0:op==='union'?1:2,0])
    }
  }
}

export function* algebraicSequenceCases(){
  yield* lensCases()
  yield* atomCases()
  yield* crossingCases()
}
