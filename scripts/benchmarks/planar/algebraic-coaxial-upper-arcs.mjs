// Analytic oracle for upper semicircles of a coaxial pencil. All
// contact tests use the original 1/1024 lattice. No SDK math is used.
import assert from 'node:assert/strict'
import {coaxialNetworkInput} from './algebraic-large-coaxial-network.mjs'

const H=2327925600 // Twice D on the 1/1024 grid
const index=(x,n)=>Number.isInteger(x)&&x>=0&&x<n
function size(n){
  assert.ok(Number.isInteger(n)&&n>=4&&n<=32768)
  return Math.floor(n/2)
}

export function coaxialUpperArcInput(n){
  size(n)
  const arcs=coaxialNetworkInput(n).map(c=>({...c,startAngle:0,endAngle:Math.PI,clockwise:false}))
  arcs.push({...arcs[0],startAngle:Math.PI,endAngle:0,clockwise:true})
  return arcs
}

export function coaxialUpperArcCounts(n){
  const m=size(n)
  // Negative-center upper arcs pass through both points A and B.
  // Positive-center upper arcs are isolated one-edge components.
  // The reverse copy of source zero adds one use, but no geometry.
  return {sources:n+1,vertices:2*n+2,edges:n+2*m,uses:n+2*m+1,arcs:n+2*m,
    faces:m,boundedFaces:m-1,walks:n,components:n-m+1,bridges:n+m,
    sharedVertices:2,sharedDegree:2*m,isolated:n-m,through:m}
}

function integer(x){
  assert.ok(typeof x==='string'&&x.length<=4096&&/^-?\d+$/.test(x))
  return BigInt(x)
}
function onGrid(p,e){
  const w=integer(p.w),r=integer(p.r),u=integer(p.u),v=integer(p.v)
  assert.ok(w>0n&&r>=0n)
  let t=0n
  if(r&&(u||v)) {
    t=1n<<BigInt(Math.ceil(r.toString(2).length/2))
    while(true) {
      const next=(t+r/t)>>1n
      if(next>=t)break
      t=next
    }
    assert.equal(t*t,r,'non-rational contact')
  }
  const den=w<<BigInt(Math.max(-e-10,0))
  const num=1n<<BigInt(Math.max(e+10,0))
  const coordinate=(a,b)=>{
    const value=(integer(a)+b*t)*num
    assert.equal(value%den,0n,'off-lattice endpoint')
    const i=Number(value/den)
    assert.ok(Number.isSafeInteger(i))
    return i
  }
  return coordinate(p.x,u)+','+coordinate(p.y,v)
}

export function checkCoaxialUpperArcs(n,g){
  const expected=coaxialUpperArcCounts(n)
  const {vertices:V,edges:E,faces:F,through:m}=expected
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [a,k] of [[g.sources,n+1],[g.points,V],[g.edges,E],[g.walks,n],
    [g.faces,F],[g.angleBounds,n+1]])assert.ok(Array.isArray(a)&&a.length===k,'wrong size')
  const raw=coaxialUpperArcInput(n)
  const points=new Map()
  for(const [i,p] of g.points.entries()){
    const key=onGrid(p,g.exponent)
    assert.ok(!points.has(key),'repeated point')
    points.set(key,i)
  }
  function at(x,y){
    const id=points.get(x+','+y)
    assert.ok(index(id,V),'missing contact or endpoint')
    return id
  }
  const A=at(-H,0),B=at(H,0),seen=new Set()
  const directions=Array.from({length:n+1},()=>[])
  const degree=new Uint32Array(V)
  let useCount=0,duplicateDart=-1
  for(const [i,{from,to,uses}] of g.edges.entries()){
    assert.ok(index(from,V)&&index(to,V)&&from!==to)
    degree[from]++;degree[to]++
    assert.ok(Array.isArray(uses)&&(uses.length===1||uses.length===2))
    if(uses.length===2) {
      assert.equal(duplicateDart,-1)
      assert.deepEqual(uses.map(u=>u.source).sort((a,b)=>a-b),[0,n])
      assert.notEqual(uses[0].reverse,uses[1].reverse)
      duplicateDart=2*i
    }
    for(const {source,reverse,half} of uses){
      assert.ok(index(source,n+1)&&typeof reverse==='boolean')
      assert.equal(half,source===n?0:1,'wrong seam index')
      directions[source].push({from:reverse?to:from,to:reverse?from:to,dart:2*i+Number(reverse)})
      useCount++
    }
  }
  assert.equal(useCount,expected.uses)
  assert.ok(duplicateDart>=0)
  for(let i=0;i<V;i++)assert.equal(degree[i],i===A||i===B?2*m:1,'wrong degree')

  const through=[],isolated=[]
  for(let i=0;i<=n;i++){
    assert.deepEqual(g.sources[i],raw[i])
    const t=raw[i].center[1]*1024,r=raw[i].radius*1024
    assert.ok(Number.isSafeInteger(t)&&Number.isSafeInteger(r)&&t!==0)
    assert.equal(BigInt(r)**2n-BigInt(t)**2n,BigInt(H)**2n,'not in this pencil')
    if(i<n) {
      assert.ok(!seen.has(t),'repeated support')
      seen.add(t)
    }
    const L=at(-r,t),R=at(r,t)
    const path=i===n?[L,R]:t<0?[R,B,A,L]:[R,L]
    const bound=g.angleBounds[i]
    assert.equal(bound.source,i)
    assert.equal(bound.start,path[0])
    assert.equal(bound.end,path.at(-1))
    assert.equal(bound.startExact,true)
    assert.equal(bound.endExact,true)
    assert.ok([96,192,384,768,1536,3072,6144].includes(bound.bits))
    const entries=directions[i]
    assert.equal(entries.length,path.length-1)
    const darts=path.slice(1).map((v,j)=>{
      const k=entries.findIndex(e=>e.from===path[j]&&e.to===v)
      assert.ok(k>=0,'wrong direction or partition')
      return entries.splice(k,1)[0].dart
    })
    if(i===n)assert.equal(darts[0],isolated[0]^1,'missing reverse use')
    else if(t>0)isolated.push(darts[0])
    else through.push({t,right:darts[0],mid:darts[1],left:darts[2]})
  }
  assert.equal(through.length,m)
  assert.equal(isolated.length,n-m)
  const owner=new Int32Array(2*E).fill(-1),visited=new Set()
  for(const [id,walk] of g.walks.entries()){
    assert.ok(Array.isArray(walk)&&walk.length>=2&&walk.length<=2*E)
    for(const h of walk) {
      assert.ok(index(h,2*E)&&owner[h]===-1,'duplicate or invalid dart')
      owner[h]=id
    }
  }
  assert.ok(!owner.includes(-1),'missing dart')
  let bridges=0
  for(let d=0;d<2*E;d+=2)if(owner[d]===owner[d+1])bridges++
  assert.equal(bridges,expected.bridges)
  function match(path){
    const id=owner[path[0]],walk=g.walks[id]
    assert.ok(!visited.has(id)&&walk.length===path.length,'wrong walk')
    const k=walk.indexOf(path[0])
    for(let i=0;i<path.length;i++)assert.equal(walk[(k+i)%path.length],path[i],'wrong contact order')
    visited.add(id)
    return id
  }
  // At x=0 each middle path has height t+sqrt(t²+H²), strictly
  // increasing in t. No two supports meet away from A and B. Thus
  // successive middle paths give the m-1 positively oriented shells.
  through.sort((a,b)=>a.t-b.t)
  const shells=new Set()
  for(let i=1;i<m;i++)shells.add(match([through[i].mid,through[i-1].mid^1]))
  const holes=new Set(isolated.map(h=>match([h,h^1])))
  // Follow the top path backwards from A to B. At B the stem
  // directions (−t,−H) occur in clockwise order of increasing t.
  // At A the stems (t,−H) occur in the reverse order. Each pendant
  // edge must be walked twice, in opposite directions.
  const outside=[through[m-1].mid^1]
  for(const e of through)outside.push(e.right^1,e.right)
  outside.push(through[0].mid)
  for(let i=m-1;i>=0;i--)outside.push(through[i].left,through[i].left^1)
  holes.add(match(outside))
  assert.equal(visited.size,n)
  assert.equal(g.faces[0].shell,null)
  assert.equal(g.faces[0].holes.length,expected.components)
  for(const w of g.faces[0].holes)assert.ok(holes.delete(w),'wrong exterior component')
  assert.equal(holes.size,0)
  for(let i=1;i<F;i++) {
    assert.ok(shells.delete(g.faces[i].shell),'invalid bounded face')
    assert.deepEqual(g.faces[i].holes,[])
  }
  assert.equal(shells.size,0)
  assert.equal(V-E+F,1+expected.components)
  return expected
}
