// A coaxial pencil of genuine CIRCLE sources, not sampled polylines.
// With p*q=D^2, centre (0,t), t=(p-q)/1024 and radius r=(p+q)/1024,
// r^2-t^2=(D/512)^2. Subtract any two equations to obtain y=0;
// the only contacts are the two rational points x=+/-D/512.
import assert from 'node:assert/strict'

const D=1163962800n, K=D*D, bound=2**38
const H=2*Number(D) // coordinates below use units of 1/1024
let cache
function factors(){
  if(cache)return cache
  // Enumerate divisors of D^2 strictly above D. The cap keeps p, q,
  // p+q and p-q integral in binary64, and the largest radius below 3e8.
  let values=[1]
  for(const [prime,power] of [[2,8],[3,4],[5,4],[7,2],[11,2],[13,2],[17,2],[19,2]]){
    const next=[]
    for(const x of values){
      for(let j=0,p=x;j<=power&&p<bound;j++,p*=prime)next.push(p)
    }
    values=next
  }
  cache=values.filter(p=>p>Number(D)).sort((a,b)=>a-b)
  assert.equal(cache.length,17830)
  return cache
}

function layout(n,{alternate=true,rotate=false,far=false}={}){
  assert.ok(Number.isInteger(n)&&n>=2&&n<=32768)
  assert.ok([alternate,rotate,far].every(v=>typeof v==='boolean'))
  return {alternate,rotate,o:far?99000000:0}
}
function row(i,cfg){
  const list=factors()
  // 8191 is coprime to 17830. Swap p and q every second source,
  // interleaving equal radii on opposite sides of the common chord.
  const d=list[(i>>1)*8191%list.length], e=Number(K/BigInt(d))
  const p=i%2?e:d, q=i%2?d:e
  assert.equal(BigInt(p)*BigInt(q),K)
  const t=p-q,r=p+q,{o,rotate}=cfg
  const center=rotate?[o-t/1024,0-o,0]:[o,t/1024-o,0]
  return {t,r,source:{center,radius:r/1024,clockwise:cfg.alternate&&i%4>=2}}
}
export function coaxialNetworkInput(n,options){
  const cfg=layout(n,options)
  return Array.from({length:n},(_,i)=>row(i,cfg).source)
}
export function coaxialNetworkCounts(n,options){
  layout(n,options)
  // Per circle, two private horizontal seams and the shared pair.
  // Every pair of circles has two proper intersections, but there are
  // just two distinct non-seam vertices in the entire arrangement.
  return {sources:n,vertices:2*n+2,edges:4*n,uses:4*n,arcs:4*n,
    faces:2*n,boundedFaces:2*n-1,walks:2*n,components:1,bridges:0,
    sourcePairs:n*(n-1)/2,sharedVertices:2,sharedDegree:2*n}
}

function integer(x){
  assert.ok(typeof x==='string'&&x.length<=4096&&/^-?\d+$/.test(x),'invalid integer')
  return BigInt(x)
}
function exactPoint(p,exponent){
  const r=integer(p.r), w=integer(p.w), u=integer(p.u), v=integer(p.v)
  assert.ok(w>0n&&r>=0n)
  let root=0n
  if(r&&(u||v)){
    // Every point in this arrangement is exactly dyadic.
    root=1n<<BigInt(Math.ceil(r.toString(2).length/2))
    for(;;){
      const next=(root+r/root)>>1n
      if(next>=root)break
      root=next
    }
    assert.equal(root*root,r,'unexpected irrational point')
  }
  const d=w<<BigInt(Math.max(0,-exponent)), shift=BigInt(Math.max(exponent,0))
  return [[p.x,u],[p.y,v]].map(([x,b])=>{
    const value=(integer(x)+b*root)<<(shift+10n)
    assert.equal(value%d,0n,'off the 1/1024 lattice')
    const z=Number(value/d)
    assert.ok(Number.isSafeInteger(z))
    return z
  })
}

const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n
const key=(x,y)=>x+','+y
const backwards=a=>a.slice().reverse().map(h=>h^1)

export function checkCoaxialNetwork(n,g,options){
  const expected=coaxialNetworkCounts(n,options),cfg=layout(n,options)
  const {vertices:V,edges:E,faces:F}=expected
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.ok(!Object.hasOwn(g,'angleBounds'))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [a,len] of [[g.sources,n],[g.points,V],[g.edges,E],[g.walks,F],[g.faces,F]])
    assert.ok(Array.isArray(a)&&a.length===len,'incorrect network size')
  const ids=new Map(),o=1024*cfg.o
  for(let i=0;i<V;i++){
    const [x,y]=exactPoint(g.points[i],g.exponent)
    assert.ok(Math.abs(x)<=1024e9&&Math.abs(y)<=1024e9)
    const k=key(x-o,y+o)
    assert.ok(!ids.has(k),'duplicate geometric vertex')
    ids.set(k,i)
  }
  function at(x,y){
    const id=ids.get(key(x,y))
    assert.ok(id!==undefined,'missing rational vertex')
    return id
  }
  const A=cfg.rotate?at(0,-H):at(-H,0),B=cfg.rotate?at(0,H):at(H,0)
  const bySource=Array.from({length:n},()=>[])
  const degree=new Uint32Array(V)
  for(const [i,{from,to,uses}] of g.edges.entries()){
    assert.ok(index(from,V)&&index(to,V)&&from!==to)
    assert.ok(Array.isArray(uses)&&uses.length===1)
    const {source,reverse,half}=uses[0]
    assert.ok(index(source,n)&&typeof reverse==='boolean'&&(half===0||half===1))
    const cw=g.sources[source].clockwise
    const flipped=cw!==reverse
    bySource[source].push({a:flipped?to:from,b:flipped?from:to,
      half:half^Number(cw),dart:2*i+Number(flipped)})
    degree[from]++
    degree[to]++
  }
  for(let i=0;i<V;i++)assert.equal(degree[i],i===A||i===B?2*n:2,'wrong vertex degree')
  const circles=[]
  for(let i=0;i<n;i++){
    const {source,t,r}=row(i,cfg)
    assert.deepEqual(g.sources[i],source)
    const L=cfg.rotate?at(-t-r,0):at(-r,t)
    const R=cfg.rotate?at(-t+r,0):at(r,t)
    const uses=bySource[i]
    assert.equal(uses.length,4)
    function take(a,b,half){
      const j=uses.findIndex(v=>v.a===a&&v.b===b&&v.half===half)
      assert.ok(j>=0,'wrong seam, interval, source, half or direction')
      return uses.splice(j,1)[0].dart
    }
    // Canonical CCW lower path A -> B through (0,-2q), and
    // upper B -> A through (0,2p). A 90-degree rotation preserves these
    // paths but changes the world-horizontal seam partition.
    let lower,upper
    if(cfg.rotate){
      lower=[take(A,R,0),take(R,B,1)]
      upper=[take(B,L,1),take(L,A,0)]
    }else if(t>0){
      lower=[take(A,B,0)]
      upper=[take(B,R,0),take(R,L,1),take(L,A,0)]
    }else{
      lower=[take(A,L,1),take(L,R,0),take(R,B,1)]
      upper=[take(B,A,1)]
    }
    circles.push({t,lower,upper})
  }
  const owner=new Int32Array(2*E).fill(-1)
  for(const [id,walk] of g.walks.entries()){
    assert.ok(Array.isArray(walk)&&walk.length>=2)
    for(const h of walk){
      assert.ok(index(h,2*E)&&owner[h]===-1,'duplicate or invalid dart')
      owner[h]=id
    }
  }
  assert.ok(!owner.includes(-1),'missing dart')
  const visited=new Set()
  function match(path){
    const id=owner[path[0]],walk=g.walks[id]
    assert.ok(walk.length===path.length&&!visited.has(id),'invalid cell boundary')
    visited.add(id)
    const start=walk.indexOf(path[0])
    for(let i=0;i<path.length;i++)
      assert.equal(walk[(start+i)%path.length],path[i],'wrong order at common chord')
    return id
  }
  // At x=0 the lower levels -2q and upper levels 2p both increase
  // strictly with t. No swaps are possible away from A and B. Thus
  // adjacent levels give the 2(n-1) bands plus a single central lens.
  circles.sort((a,b)=>a.t-b.t)
  const lo=circles[0],hi=circles.at(-1)
  const outside=match(backwards(lo.lower.concat(hi.upper)))
  assert.deepEqual(g.faces[0],{shell:null,holes:[outside]})
  const shells=new Set([match(hi.lower.concat(lo.upper))])
  for(let i=1;i<n;i++){
    const prev=circles[i-1],next=circles[i]
    assert.ok(prev.t<next.t,'repeated circle')
    shells.add(match(prev.lower.concat(backwards(next.lower))))
    shells.add(match(next.upper.concat(backwards(prev.upper))))
  }
  for(let i=1;i<F;i++){
    const {shell,holes}=g.faces[i]
    assert.ok(shells.delete(shell),'missing or repeated shell')
    assert.deepEqual(holes,[])
  }
  assert.equal(visited.size,F)
  assert.equal(shells.size,0)
  return expected
}
