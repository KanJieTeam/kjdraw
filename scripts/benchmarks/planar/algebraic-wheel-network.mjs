// Power-of-two angular wheel. Native centre-angle ARCs split the support
// into n adjacent spans. The optional second chord meets the circle at
// (+/-4,3), strictly between two adjacent tips on either side.
// Work and storage of the analytic checker are linear in n.
import assert from 'node:assert/strict'

import {phase,trig,integer,checkPrecision,checkDistance,allowed,octant} from './algebraic-phase-check.mjs'

const tau=2*Math.PI
const angle=(n,i)=>(i/n)*tau
function layout(n,{alternate=true,duplicate=false,cover=false,semis=false,circle=false,
  diameter=false,secant=false,far=false}={}){
  assert.ok(Number.isInteger(n)&&n>=8&&n<=131072&&(n&(n-1))===0)
  assert.ok([alternate,duplicate,cover,semis,circle,diameter,secant,far].every(x=>typeof x==='boolean'))
  const chains=duplicate?2:1
  let next=chains*n
  const overlay=cover?next++:-1
  const bounds=next
  const upper=semis?next++:-1,lower=semis?next++:-1
  const disk=circle?next++:-1
  const bar=diameter?next++:-1,cut=secant?next++:-1
  return {n,alternate,chains,overlay,upper,lower,disk,bar,cut,bounds,sources:next,o:far?99000000:0}
}

export function wheelNetworkCounts(n,options){
  const q=layout(n,options)
  const s=Number(q.cut>=0),m=Number(q.bar>=0)+s
  const arcs=n+2*s
  // The cover goes from 225 degrees to 135 through zero. It contains
  // the east secant hit at ~37 degrees, but not the west one at ~143.
  const uses=arcs*(q.chains+Number(q.upper>=0)+Number(q.disk>=0))+
    (q.overlay>=0?3*n/4+s:0)+3*m
  return {sources:q.sources,angleBounds:q.bounds,vertices:arcs+2*m,edges:arcs+3*m,
    arcs,uses,bridges:2*m,walks:2+m,faces:2+m,boundedFaces:1+m,components:1}
}

function ends(s,q){
  if(s===q.overlay)return [3*q.n/8,5*q.n/8,true]
  const i=s%q.n,cw=(q.alternate&&i%2===1)!==(s>=q.n)
  return cw?[i+1,i,true]:[i,i+1,false]
}

function source(s,q){
  const {n,o}=q
  const xy=(x,y)=>[o+x,y-o,0]
  if(s<q.bounds){
    const [a,b,clockwise]=ends(s,q)
    return {center:xy(0,0),radius:5,clockwise,startAngle:angle(n,a),endAngle:angle(n,b)}
  }
  if(s===q.disk)return {center:xy(0,0),radius:5,clockwise:true}
  if(s===q.upper||s===q.lower)return {start:xy(5,0),end:xy(-5,0),bulge:s===q.upper?1:-1}
  const y=s===q.bar?0:3
  return {start:xy(-8,y),end:xy(8,y),bulge:0}
}
export function wheelNetworkInput(n,options){
  const q=layout(n,options)
  return Array.from({length:q.sources},(_,s)=>source(s,q))
}

function normalize(p,e,o){
  const scale=1n<<BigInt(Math.max(0,e)),d=integer(p.w)<<BigInt(Math.max(0,-e))
  const x=integer(p.x)*scale,y=integer(p.y)*scale
  const u=integer(p.u)*scale,v=integer(p.v)*scale,r=integer(p.r)
  const h=BigInt(o)*d
  assert.ok(d>0n&&r>=0n)
  if(r===2n)return {x:x-h,y:y+h,u,v,w:d*5n}
  // A line/circle intersection can encode the rational 3-4-5 hit as a
  // square radical. Reduce its value exactly, without numeric sqrt.
  let root=0n
  if(r!==0n&&(u||v)){
    root=1n<<BigInt(Math.ceil(r.toString(2).length/2))
    for(;;){
      const next=(root+r/root)>>1n
      if(next>=root)break
      root=next
    }
    assert.equal(root*root,r,'unexpected irrational crossing')
  }
  return {x:x-h+u*root,y:y+h+v*root,u:0n,v:0n,w:d*5n}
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
  checkDistance(x,y,w,precision,trig(t,precision))
}

// atan2 only proposes the sector. Strict interval bounds below prove the
// two actual neighbouring tips lie on opposite sides of x=+/-4.
function sector(n,side){
  const i=Math.floor(n*Math.atan2(3,side*4)/tau)
  const a=trig(phase(angle(n,i)),96),b=trig(phase(angle(n,i+1)),96)
  assert.ok(5n*a.X[0]>BigInt(4*side)*a.S&&5n*b.X[1]<BigInt(4*side)*b.S)
  return i
}
const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n
const back=path=>path.slice().reverse().map(h=>h^1)
export function checkWheelNetwork(n,g,options){
  const q=layout(n,options),expected=wheelNetworkCounts(n,options)
  const {vertices:V,edges:E,faces:F}=expected
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [arr,len] of [[g.points,V],[g.edges,E],[g.walks,F],[g.faces,F],
    [g.sources,q.sources],[g.angleBounds,q.bounds]])
    assert.ok(Array.isArray(arr)&&arr.length===len,'incorrect graph size')
  for(let i=0;i<q.sources;i++)assert.deepEqual(g.sources[i],source(i,q))
  const ids=new Int32Array(n).fill(-1),seen=new Uint8Array(V),precision=new Uint16Array(n)
  const listed=new Uint8Array(q.bounds)
  function endpoint(k,i,bits,exact){
    k%=n
    assert.ok(index(i,V)&&allowed.has(bits))
    assert.equal(exact,k%(n/8)===0)
    if(ids[k]===-1){
      assert.ok(!seen[i],'distinct tips collapsed')
      ids[k]=i;seen[i]=1
    }else assert.equal(ids[k],i,'same tip split')
    precision[k]=Math.max(precision[k],bits)
  }
  for(const b of g.angleBounds){
    assert.ok(index(b.source,q.bounds)&&!listed[b.source]&&allowed.has(b.bits))
    listed[b.source]=1
    const [s,t]=ends(b.source,q)
    checkPrecision(b)
    endpoint(s,b.start,b.startBits??b.bits,b.startExact)
    endpoint(t,b.end,b.endBits??b.bits,b.endExact)
  }
  // Minimum phase gap exceeds 2^-15 radians for n<=131072, even after
  // rounding the supplied angles. The largest allowed tip error is 2^-93.
  for(let j=0;j<n;j++){
    const p=normalize(g.points[ids[j]],g.exponent,q.o)
    checkPoint(p,phase(angle(n,j)),precision[j])
  }
  const extras=new Map()
  for(let i=0;i<V;i++)if(!seen[i]){
    const {x,y,u,v,w}=normalize(g.points[i],g.exponent,q.o)
    assert.ok(!u&&!v&&5n*x%w===0n&&5n*y%w===0n,'unexpected line intersection')
    const k=[5n*x/w,5n*y/w].join(',')
    assert.ok(!extras.has(k),'repeated position')
    extras.set(k,i)
  }
  function xy(x,y){
    const i=extras.get(x+','+y)
    assert.ok(index(i,V),'missing exact secant event')
    return i
  }
  const pairs=new Map()
  for(let i=0;i<E;i++){
    const {from,to}=g.edges[i]
    assert.ok(index(from,V)&&index(to,V)&&from!==to)
    const key=Math.min(from,to)*V+Math.max(from,to)
    assert.ok(!pairs.has(key),'duplicate geometric interval')
    pairs.set(key,i)
  }
  let uses=0
  function dart(a,b,owners){
    const k=Math.min(a,b)*V+Math.max(a,b)
    const i=pairs.get(k)
    assert.ok(i!==undefined,'absent or repeated interval')
    pairs.delete(k)
    const e=g.edges[i],flip=e.from!==a
    assert.ok(Array.isArray(e.uses)&&e.uses.length===owners.length)
    let mask=0
    for(const use of e.uses){
      const j=owners.findIndex(v=>v[0]===use.source)
      assert.ok(j>=0&&!(mask&(1<<j)),'wrong source attribution')
      mask|=1<<j
      const [,cw,half]=owners[j]
      assert.equal(use.reverse,cw!==flip,'wrong orientation')
      if(half===undefined)assert.ok(!Object.hasOwn(use,'half'))
      else assert.equal(use.half,half,'wrong native half')
      uses++
    }
    return 2*i+Number(flip)
  }
  const east=q.cut>=0?sector(n,1):-1,west=q.cut>=0?sector(n,-1):-1
  const ring=[],stubs=new Map()
  const pos=new Int32Array(n)
  let rightCut=-1,leftCut=-1
  for(let i=0;i<n;i++){
    pos[i]=ring.length
    const upper=i<n/2,owners=[]
    function native(s,cw){owners.push([s,cw,Number(upper!==cw)])}
    for(let j=0;j<q.chains;j++){
      const s=i+j*n
      native(s,ends(s,q)[2])
    }
    if(q.overlay>=0&&(i<3*n/8||i>=5*n/8))native(q.overlay,true)
    if(q.disk>=0)native(q.disk,true)
    if(q.upper>=0)owners.push([upper?q.upper:q.lower,!upper])
    let start=ids[i]
    if(i===east||i===west){
      const p=xy(i===east?4:-4,3)
      ring.push(dart(start,p,owners))
      if(i===east)rightCut=ring.length
      else leftCut=ring.length
      start=p
    }
    ring.push(dart(start,ids[(i+1)%n],owners))
  }
  function line(s,y,l,r,a,b){
    const owner=[[s,false]]
    stubs.set(a,dart(xy(-8,y),l,owner)^1)
    stubs.set(b,dart(r,xy(8,y),owner))
    return dart(l,r,owner)
  }
  const mid=pos[n/2]
  const diameter=q.bar>=0?line(q.bar,0,ids[n/2],ids[0],mid,0):null
  const secant=q.cut>=0?line(q.cut,3,xy(-4,3),xy(4,3),leftCut,rightCut):null
  assert.equal(ring.length,expected.arcs)
  assert.equal(uses,expected.uses)
  assert.equal(pairs.size,0)
  const exterior=[]
  for(let j=0;j<ring.length;j++){
    const h=stubs.get(j)
    if(h!==undefined)exterior.push(h,h^1)
    exterior.push(ring[j])
  }

  const owner=new Int32Array(2*E).fill(-1)
  for(const [id,walk] of g.walks.entries()){
    assert.ok(Array.isArray(walk)&&walk.length>=2)
    for(const h of walk){
      assert.ok(index(h,2*E)&&owner[h]===-1)
      owner[h]=id
    }
  }
  assert.ok(!owner.includes(-1))
  const seenWalks=new Set()
  function match(path){
    const id=owner[path[0]],walk=g.walks[id]
    assert.ok(walk.length===path.length&&!seenWalks.has(id),'wrong cell length')
    seenWalks.add(id)
    const start=walk.indexOf(path[0])
    for(let k=0;k<path.length;k++)
      assert.equal(walk[(start+k)%path.length],path[k],'wrong boundary or tail order')
    return id
  }
  assert.deepEqual(g.faces[0],{shell:null,holes:[match(back(exterior))]})
  const shells=new Set()
  if(secant!==null)shells.add(match(ring.slice(rightCut,leftCut).concat(secant)))
  if(diameter!==null)shells.add(match(ring.slice(mid).concat(diameter^1)))
  const stop=diameter!==null?mid:ring.length
  const remainder=secant!==null?
    ring.slice(0,rightCut).concat(secant^1,ring.slice(leftCut,stop)):ring.slice(0,stop)
  if(diameter!==null)remainder.push(diameter)
  shells.add(match(remainder))
  for(let i=1;i<F;i++){
    assert.ok(shells.delete(g.faces[i].shell),'wrong shell')
    assert.deepEqual(g.faces[i].holes,[])
  }
  assert.equal(shells.size,0)
  assert.equal(seenWalks.size,F)
  return expected
}

// Two independently trimmed circles. Every trim has a distinct
// angular interval. Support-center distance is 2*c, with radius 5.
// Intersections in local coordinates are (0,+/-sqrt(25-c^2)).
function pairLayout(n,{mode='cross',far=false,alternate=true}={}){
  assert.ok(Number.isInteger(n)&&n>=8&&n<=65536&&(n&(n-1))===0)
  assert.ok(typeof far==='boolean'&&typeof alternate==='boolean'&&typeof mode==='string')
  const scale=2**24,o=far?2**26:0
  const c={cross:4,near:5-1/scale,tangent:5,gap:5+1/scale}[mode]
  assert.ok(Number.isFinite(c))
  const crossing=c<5,tangent=c===5
  const vertices=2*n+(crossing?2:tangent?-1:0)
  const edges=2*n+(crossing?4:0),faces=crossing?4:3
  return {o,c,scale,crossing,tangent,alternate,counts:{
    sources:2*n,vertices,edges,arcs:edges,uses:edges,
    components:c>5?2:1,walks:faces+Number(c>5),faces,boundedFaces:faces-1,
  }}
}
export function arcPairInput(n,options){
  const {c,o,alternate}=pairLayout(n,options)
  return Array.from({length:2*n},(_,s)=>{
    const i=s>>1,clockwise=alternate&&Boolean((i+s)%2)
    return {center:[o+(s%2?c:-c),-o||0,0],radius:5,clockwise,
      startAngle:angle(n,i+Number(clockwise)),endAngle:angle(n,i+Number(!clockwise))}
  })
}
export function checkArcPair(n,g,options){
  const {o,c,scale,crossing,tangent,counts}=pairLayout(n,options)
  const {vertices:V,edges:E,walks:W,faces:F}=counts
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.ok(Number.isInteger(g.exponent)&&g.exponent<=0&&g.exponent>=-1074)
  assert.deepEqual(g.sources,arcPairInput(n,options))
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,g.angleBounds.length],
    [V,E,W,F,2*n])
  const ids=[new Int32Array(n).fill(-1),new Int32Array(n).fill(-1)]
  const seen=new Uint8Array(V), listed=new Uint8Array(2*n)
  const center=BigInt(c*scale)
  for(const b of g.angleBounds){
    assert.ok(index(b.source,2*n)&&!listed[b.source]&&allowed.has(b.bits))
    listed[b.source]=1
    checkPrecision(b)
    const side=b.source%2,i=b.source>>1,cw=g.sources[b.source].clockwise
    function tip(k,id,bits,exact){
      k%=n
      assert.ok(index(id,V)&&allowed.has(bits))
      assert.equal(exact,k%(n/8)===0)
      if(ids[side][k]===-1){
        ids[side][k]=id
        seen[id]++
      } else assert.equal(ids[side][k],id)
      const p=normalize(g.points[id],g.exponent,o)
      const shift=BigInt(scale),offset=(side?center:-center)*(p.w/5n)
      checkPoint({x:p.x*shift-offset,y:p.y*shift,u:p.u*shift,v:p.v*shift,w:p.w*shift},phase(angle(n,k)),bits)
    }
    tip(i+Number(cw),b.start,b.startBits??b.bits,b.startExact)
    tip(i+Number(!cw),b.end,b.endBits??b.bits,b.endExact)
  }
  const roots=new Map()
  for(const [i,count] of seen.entries()){
    if(count===1)continue
    if(count){
      assert.ok(count===2&&tangent&&i===ids[0][0]&&i===ids[1][n/2])
      continue
    }
    assert.ok(crossing)
    const p=g.points[i],d=integer(p.w)<<BigInt(-g.exponent),h=BigInt(o)*d
    const r=integer(p.r),x=integer(p.x)-h,y=integer(p.y)+h,u=integer(p.u),v=integer(p.v)
    assert.ok(r>=0n&&d>0n&&x===0n&&u===0n&&y*v===0n)
    assert.equal((y*y+r*v*v)*BigInt(scale)**2n,(25n*BigInt(scale)**2n-center**2n)*d*d)
    const upper=(y||v)>0n
    assert.ok(!roots.has(upper))
    roots.set(upper,i)
  }
  assert.equal(roots.size,crossing?2:0)
  const parts=Array.from({length:2*n},()=>[])
  for (const [j,e] of g.edges.entries()){
    assert.equal(e.uses.length,1)
    const [{source,half,reverse}]=e.uses
    assert.ok(index(source,2*n)&&typeof reverse==='boolean')
    const flip=reverse!==g.sources[source].clockwise
    assert.equal(half,Number(((source>>1)<n/2)!==g.sources[source].clockwise))
    parts[source].push({a:flip?e.to:e.from,b:flip?e.from:e.to,h:2*j+Number(flip)})
  }
  const paths=ids.map((tips,side)=>{
    // Verify both neighbors around each non-endpoint contact using
    // independent sine/cosine intervals. acos only proposes the index.
    const cuts=new Map(),sign=side?-1n:1n
    if(crossing){
      const alpha=Math.acos(Number(sign)*c/5)
      for(const upper of [true,false]){
        const i=Math.floor(n*(upper?alpha:tau-alpha)/tau)
        const a=trig(phase(angle(n,i)),96),b=trig(phase(angle(n,i+1)),96)
        const before=upper?a:b,after=upper?b:a
        assert.ok(5n*BigInt(scale)*before.X[0]>sign*center*before.S)
        assert.ok(5n*BigInt(scale)*after.X[1]<sign*center*after.S)
        cuts.set(i,roots.get(upper))
      }
    }
    const path=[]
    for(let i=0;i<n;i++){
      const p=parts[2*i+side]
      const chain=cuts.has(i)?[tips[i],cuts.get(i),tips[(i+1)%n]]:[tips[i],tips[(i+1)%n]]
      assert.equal(p.length,chain.length-1)
      for(let k=1;k<chain.length;k++){
        const edge=p.find(e=>e.a===chain[k-1]&&e.b===chain[k])
        assert.ok(edge,'wrong source interval')
        path.push(edge.h)
      }
    }
    return path
  })
  const walks=new Int32Array(2*E).fill(-1)
  for(const [i,walk] of g.walks.entries())for(const h of walk){
    assert.ok(index(h,2*E)&&walks[h]===-1)
    walks[h]=i
  }
  assert.ok(!walks.includes(-1))
  const used=new Set()
  function match(path){
    const id=walks[path[0]],w=g.walks[id]
    assert.ok(w.length===path.length&&!used.has(id))
    used.add(id)
    const start=w.indexOf(path[0])
    for(let i=0;i<path.length;i++)assert.equal(path[i],w[(start+i)%path.length])
    return id
  }
  const shift=(path,i)=>path.slice(i).concat(path.slice(0,i))
  const [a,b]=paths
  let outside,shells
  if(crossing){
    const between=(path,upper)=>{
      const start=path.findIndex(h=>(h%2?g.edges[h>>1].to:g.edges[h>>1].from)===roots.get(upper))
      assert.ok(start>=0)
      return start
    }
    const [aOut,bIn]=paths.map(p=>p.slice(between(p,true),between(p,false)))
    const [aIn,bOut]=paths.map(p=>p.slice(between(p,false)).concat(p.slice(0,between(p,true))))
    outside=[match(back(aOut.concat(bOut)))]
    shells=[match(aOut.concat(back(bIn))),match(bOut.concat(back(aIn))),match(aIn.concat(bIn))]
  }else{
    outside=tangent?[match(back(a.concat(shift(b,n/2))))]:[match(back(a)),match(back(b))]
    shells=[match(a),match(b)]
  }
  assert.equal(used.size,W)
  assert.equal(g.faces[0].shell,null)
  assert.deepEqual(g.faces[0].holes.slice().sort(),outside.sort())
  assert.deepEqual(g.faces.slice(1).map(f=>f.shell).sort(),shells.sort())
  for(const f of g.faces.slice(1))assert.deepEqual(f.holes,[])
  return counts
}
