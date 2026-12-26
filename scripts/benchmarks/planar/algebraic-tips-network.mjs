// Same-circle angular chains. The exact angular unit is 2^-1074 radians,
// one turn is precisely the input binary64 value 2*Math.PI.
import assert from 'node:assert/strict'

const tau=2*Math.PI, tiny=Number.MIN_VALUE
const bits=new DataView(new ArrayBuffer(8))
function units(x){
  bits.setFloat64(0,Math.abs(x))
  const b=bits.getBigUint64(0), e=b>>52n, f=b%(1n<<52n)
  return (x<0?-1n:1n)*(e?((1n<<52n)+f)<<(e-1n):f)
}
const turn=units(tau), half=turn/2n, octant=turn/8n
const phase=x=>(units(x)%turn+turn)%turn
function neighbor(x,sign){
  assert.ok(x>0)
  bits.setFloat64(0,x)
  bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(sign))
  return bits.getFloat64(0)
}

export function tipsNetworkInput(n,{mode='chain',alternate=true,duplicate=false,far=false}={}){
  assert.ok(Number.isInteger(n)&&n>=4&&n*(duplicate?2:1)<=4096)
  assert.ok(['chain','gap','overlap','ulp','micro','micro-gap','micro-overlap','seam','wrap'].includes(mode))
  const centre=far?2**29:0, radius=far?2**-27:1
  const at=j=>{
    switch(mode){
      case 'ulp':return 1+j*2**-52
      case 'micro':return (2*j-n)*tiny
      case 'seam':return Math.PI+(2*j-n)*2**-51
      case 'wrap':return (j/n-.25)*tau
      default:return j/n*tau
    }
  }
  function arc(startAngle,endAngle,clockwise){
    return {center:[centre,0-centre,0],radius,startAngle,endAngle,clockwise}
  }
  const raw=[]
  for(let i=0;i<n;i++){
    let a=at(i),b=at(i+1)
    if(i===1&&(mode==='gap'||mode==='overlap'))a=neighbor(a,mode==='gap'?1:-1)
    if(i===0&&(mode==='micro-gap'||mode==='micro-overlap'))a=mode==='micro-gap'?tiny:-tiny
    const reverse=alternate&&i%2===1
    raw.push(reverse?arc(b,a,true):arc(a,b,false))
    if(duplicate)raw.push(reverse?arc(a,b,false):arc(b,a,true))
  }
  return raw
}

function arrangement(raw){
  const cuts=new Set([0n,half])
  const ranges=raw.map(({startAngle,endAngle,clockwise})=>{
    const a=phase(startAngle), b=phase(endAngle)
    assert.notEqual(a,b)
    cuts.add(a);cuts.add(b)
    return clockwise?[b,a]:[a,b]
  })
  const phases=[...cuts].sort((a,b)=>a<b?-1:1)
  const slot=new Map(phases.map((a,j)=>[a,j]))
  const spans=phases.map(()=>[]),size=phases.length
  const tips=new Set()
  let uses=0
  for(const [source,[s,t]] of ranges.entries()){
    for(let i=slot.get(s);i!==slot.get(t);i=(i+1)%size){
      spans[i].push(source)
      tips.add(phases[i]);tips.add(phases[(i+1)%size])
      uses++
    }
  }
  const vertices=tips.size,edges=spans.filter(a=>a.length).length
  const full=edges===size
  const components=full?1:vertices-edges
  const counts={vertices,edges,uses,components,walks:full?2:components,
    bridges:full?0:edges,faces:full?2:1,boundedFaces:Number(full)}
  return {phases,spans,size,tips,counts,full}
}
export function tipsNetworkCounts(n,options){
  return arrangement(tipsNetworkInput(n,options)).counts
}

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
function normalize(p,e,far){
  const step=e+27
  const scale=1n<<BigInt(Math.max(0,step)),d=integer(p.w)<<BigInt(Math.max(0,-step))
  const x=integer(p.x)*scale,y=integer(p.y)*scale
  const u=integer(p.u)*scale,v=integer(p.v)*scale,r=integer(p.r)
  const o=far?d<<56n:0n,w=far?d:d<<27n
  assert.ok(d>0n&&((!u&&!v&&r===0n)||r===2n))
  return {x:x-o,y:y+o,u,v,w}
}
function checkPoint(p,t,precision){
  const {x,y,u,v,w}=p
  const k=Number(t/octant)
  const signs=[1n,1n,0n,-1n,-1n,-1n,0n,1n]
  const a=signs[k], b=signs[(k+6)%8]
  if(t%octant===0n){
    assert.ok(k%2===0?x===a*w&&y===b*w&&!u&&!v:
      !x&&!y&&2n*u===a*w&&2n*v===b*w,'incorrect exact octant')
    return
  }
  assert.ok(!u&&!v&&x*x+y*y===w*w,'endpoint off the circle')
  const {X,Y,S}=trig(t,precision)
  const margin=8n*S>>BigInt(precision)
  for (const a of X) for (const b of Y) {
    const dx=x*S-a*w, dy=y*S-b*w
    assert.ok(dx*dx+dy*dy<(margin*w)**2n,'tip outside declared angular error bound')
  }
}
function sign(a){return a<0n?-1:a>0n?1:0}
function direction(p,q){
  const a=q.x*p.w-p.x*q.w,b=q.u*p.w-p.u*q.w
  return !b||sign(a)===sign(b)?sign(a):sign(a*a-2n*b*b)*sign(a||-b)
}

const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n
export function checkTipsNetwork(n,g,options){
  const raw=tipsNetworkInput(n,options)
  const {phases,spans,size,tips,counts,full}=arrangement(raw)
  const {vertices:V,edges:E,walks:W,faces:F}=counts
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.deepEqual(g.sources,raw)
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [a,len] of [[g.points,V],[g.edges,E],[g.faces,F],[g.walks,W],[g.angleBounds,raw.length]])
    assert.ok(Array.isArray(a)&&a.length===len,'incorrect cardinality')
  const points=g.points.map(p=>normalize(p,g.exponent,options?.far))
  const ids=new Map(),seen=new Set(),precision=new Map()
  function put(t,i,bits){
    assert.ok(index(i,V)&&tips.has(t))
    if(ids.has(t))assert.equal(ids.get(t),i,'split common endpoint')
    else{
      assert.ok(!seen.has(i),'collapsed angular gap')
      seen.add(i);ids.set(t,i)
    }
    precision.set(t,Math.max(bits,precision.get(t)??0))
  }
  for(const [source,b] of g.angleBounds.entries()){
    assert.ok(b.source===source&&[96,192,384,768,1536,3072,6144].includes(b.bits))
    if ('startBits' in b || 'endBits' in b) {
      assert.ok(!b.startExact&&!b.endExact && b.startBits!==b.endBits)
      assert.ok([b.startBits,b.endBits].every(n=>[96,192,384,768,1536,3072,6144].includes(n)))
      assert.equal(Math.min(b.startBits,b.endBits),b.bits)
    }
    for(const k of ['start','end']){
      const t=phase(raw[source][k+'Angle'])
      assert.equal(b[k+'Exact'],t%octant===0n)
      put(t,b[k],b[k+'Bits']??b.bits)
    }
  }
  // Only horizontal seams are allowed without an original source tip.
  for(const [i,p] of points.entries())if(!seen.has(i)){
    assert.ok(p.y===0n&&p.u===0n&&p.v===0n)
    put(p.x>0n?0n:half,i,96)
  }
  assert.equal(ids.size,V)
  for(const [t,i] of ids)checkPoint(points[i],t,precision.get(t))

  // Every source contributes exactly once on each covered interval.
  // Upper/lower half indices switch when the source direction switches.
  const lookup=new Map(),dart=[]
  const pair=(a,b)=>a*V+b
  for(const [j,{from,to}] of g.edges.entries()){
    assert.ok(index(from,V)&&index(to,V)&&from!==to&&!lookup.has(pair(from,to)))
    lookup.set(pair(from,to),2*j)
    lookup.set(pair(to,from),2*j+1)
  }
  for(let i=0;i<size;i++){
    const owners=spans[i]
    if(!owners.length)continue
    const a=ids.get(phases[i]),b=ids.get(phases[(i+1)%size]),upper=phases[i]<half
    assert.equal(direction(points[a],points[b]),upper?-1:1,'tip order changed')
    const h=lookup.get(pair(a,b))
    assert.ok(h!==undefined,'missing circular interval')
    dart[i]=h
    const uses=g.edges[h>>1].uses
    assert.ok(Array.isArray(uses)&&uses.length===owners.length)
    const sources=new Set(owners)
    for(const {source,reverse,half} of uses){
      assert.ok(sources.delete(source),'unexpected or repeated source')
      const cw=raw[source].clockwise
      assert.equal(half,Number(upper!==cw),'wrong source half')
      assert.equal(reverse,Boolean(h&1)!==cw,'wrong source direction')
    }
  }
  const owner=new Int32Array(2*E).fill(-1)
  for(const [i,w] of g.walks.entries()){
    assert.ok(Array.isArray(w)&&w.length>=2)
    for(const h of w){
      assert.ok(index(h,2*E)&&owner[h]===-1,'duplicate or invalid dart')
      owner[h]=i
    }
  }
  assert.ok(!owner.includes(-1),'unused dart')
  const used=new Set()
  function cycle(path){
    const id=owner[path[0]],w=g.walks[id]
    assert.ok(!used.has(id)&&w.length===path.length)
    used.add(id)
    const start=w.indexOf(path[0])
    for(let j=0;j<w.length;j++)assert.equal(w[(start+j)%w.length],path[j],'incorrect walk')
    return id
  }
  const reverse=a=>a.slice().reverse().map(h=>h^1)
  const outside=new Set()
  if(full){
    outside.add(cycle(reverse(dart)))
    assert.deepEqual(g.faces[1],{shell:cycle(dart),holes:[]})
  }else{
    // Start after an uncovered interval. Every component is a wire,
    // traversed once in each direction and attached only to the exterior.
    const gap=spans.findIndex(a=>!a.length)
    let run=[]
    for(let j=1;j<=size;j++){
      const i=(gap+j)%size
      if(spans[i].length)run.push(dart[i])
      else if(run.length){outside.add(cycle(run.concat(reverse(run))));run=[]}
    }
  }
  const {shell,holes}=g.faces[0]
  assert.ok(shell===null&&Array.isArray(holes)&&holes.length===outside.size)
  for(const id of holes)assert.ok(outside.delete(id))
  assert.equal(used.size,W)
  return counts
}
