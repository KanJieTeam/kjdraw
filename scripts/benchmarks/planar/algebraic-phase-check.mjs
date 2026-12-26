// Independent angle enclosures for the analytic ARC benchmarks.
import assert from 'node:assert/strict'

const tau=2*Math.PI
const bits=new DataView(new ArrayBuffer(8))
function units(x){
  bits.setFloat64(0,Math.abs(x))
  const b=bits.getBigUint64(0), e=b>>52n, f=b%(1n<<52n)
  return (x<0?-1n:1n)*(e?((1n<<52n)+f)<<(e-1n):f)
}
const turn=units(tau), octant=turn/8n
const phase=x=>(units(x)%turn+turn)%turn

// Independent coordinate enclosure. Use atan(1/2)+atan(1/3)=pi/4 and
// directly sum sine and cosine with outward integer division. The SDK's
// rational half-angle projection is not used here.
const scales=new Map()
const ceil=(a,b)=>(a+b-1n)/b
function atan(q,S){
  let lo=0n, hi=0n
  for(let i=0n,p=q;;i++,p*=q*q){
    const v=S/((2n*i+1n)*p)
    if(i%2n){lo-=v+1n;hi-=v}
    else{lo+=v;hi+=v+1n}
    if(!v)return [lo,hi]
  }
}
function trig(t,precision){
  const S=1n<<BigInt(precision+48)
  if(!scales.has(S)){
    const a=atan(2n,S),b=atan(3n,S)
    scales.set(S,[a[0]+b[0],a[1]+b[1]])
  }
  const [lo,hi]=scales.get(S),quarter=turn/4n,r=t%quarter
  const l=2n*lo*r/quarter,h=ceil(2n*hi*r,quarter)
  const low2=l*l/S, high2=ceil(h*h,S)
  function series(odd){
    let a=odd?l:S,b=odd?h:S,x=a,y=b
    for(let j=1n;;j++){
      const k=2n*j+BigInt(odd),d=k*(k-1n)*S
      a=a*low2/d;b=ceil(b*high2,d)
      // The omitted alternating tail lies between zero and its first term.
      if(b<=1n)return j%2n?[x-b,y]:[x,y+b]
      if(j%2n){x-=b;y-=a}else{x+=a;y+=b}
    }
  }
  const c=series(false),s=series(true)
  const neg=([a,b])=>[-b,-a]
  const [X,Y]=[[c,s],[neg(s),c],[neg(c),neg(s)],[s,neg(c)]][Number(t/quarter)]
  return {X,Y,S}
}
function integer(x){
  assert.ok(typeof x==='string'&&x.length<=8192&&/^-?\d+$/.test(x))
  return BigInt(x)
}
const allowed=new Set([96,192,384,768,1536,3072,6144])

function checkPrecision(b){
  if('startBits' in b||'endBits' in b){
    assert.ok(!b.startExact&&!b.endExact&&b.startBits!==b.endBits)
    assert.ok(allowed.has(b.startBits)&&allowed.has(b.endBits))
    assert.equal(b.bits,Math.min(b.startBits,b.endBits))
  }
}
function checkDistance(x,y,w,precision,{X,Y,S}){
  const margin=8n*S>>BigInt(precision)
  function squared(z,[l,h]){
    const a=(z*S-l*w)**2n,b=(z*S-h*w)**2n
    return a>b?a:b
  }
  assert.ok(squared(x,X)+squared(y,Y)<(margin*w)**2n,'tip outside declared angular error bound')
}

export {phase,trig,integer,checkPrecision,checkDistance,allowed,octant}
