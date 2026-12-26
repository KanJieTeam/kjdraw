// All rays meet at a common endpoint. Distinct slopes ensure no overlap.
// At y=n the optional crossbar has rational intersections x=(2*i+1-n)/3.
// No SDK import and no floating-point intersection computation.
import assert from 'node:assert/strict'

const origin=99000000
function layout(n,{cross=true,alternate=false,rotate=false}={}){
  assert.ok(Number.isInteger(n)&&n>=2&&n+Number(cross)<=131072)
  assert.ok([cross,alternate,rotate].every(x=>typeof x==='boolean'))
  return {cross,alternate,rotate}
}
export function fanNetworkCounts(n,options){
  const {cross}=layout(n,options)
  const vertices=cross?2*n+3:n+1, edges=cross?3*n+1:n
  const faces=cross?n:1
  assert.equal(vertices-edges+faces,2)
  return {vertices,edges,faces,boundedFaces:faces-1,walks:faces,
    components:1,bridges:cross?n+2:n,
    candidatePairs:n*(n-1)/2+(cross?n:0)}
}

export function fanNetworkInput(n,options){
  const {cross,alternate,rotate}=layout(n,options)
  const world=(x,y)=>rotate?[origin+3*x-4*y,-origin+4*x+3*y,0]:[x,y,0]
  const rays=[]
  for(let i=0;i<n;i++){
    const a=world(0,0), b=world(2*i+1-n,3*n)
    const reverse=alternate&&i%2===1
    rays.push({start:reverse?b:a,end:reverse?a:b,bulge:0})
  }
  if(cross){
    const a=world(-n,n),b=world(n,n)
    rays.push({start:alternate?b:a,end:alternate?a:b,bulge:0})
  }
  return rays
}

function integer(x){
  assert.ok(typeof x==='string'&&x.length<=4096&&/^-?\d+$/.test(x),'invalid integer')
  return BigInt(x)
}
function triplePoint(p,exponent){
  const r=integer(p.r), w=integer(p.w), u=integer(p.u), v=integer(p.v)
  assert.ok(w>0n&&r>=0n)
  let root=0n
  if(r&&(u||v)){
    // All true events are rational, with denominators dividing three.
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
    const value=3n*(integer(x)+b*root)<<shift
    assert.equal(value%d,0n,'off the one-third lattice')
    const z=Number(value/d)
    assert.ok(Number.isSafeInteger(z))
    return z
  })
}

const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n
const key=(x,y)=>x+','+y

// The graph may number points, edges, walks and bounded faces arbitrarily.
// The orientation of each source, all incident darts, and the unbounded
// boundary are prescribed. Work and memory are both linear in n.
export function checkFanNetwork(n,g,options){
  const {cross,alternate,rotate}=layout(n,options)
  const expected=fanNetworkCounts(n,options)
  const {vertices:V,edges:E,faces:F}=expected
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.deepEqual(g.sources,fanNetworkInput(n,options))
  assert.ok(!Object.hasOwn(g,'angleBounds'))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [a,count] of [[g.points,V],[g.edges,E],[g.faces,F],[g.walks,F]])
    assert.ok(Array.isArray(a)&&a.length===count,'incorrect graph cardinality')
  const ids=new Map()
  for(const [i,p] of g.points.entries()){
    const k=key(...triplePoint(p,g.exponent))
    assert.ok(!ids.has(k),'duplicate vertex')
    ids.set(k,i)
  }
  // Use tripled world coordinates throughout. No 1/3 is rounded to f64.
  function locate(x,y){
    const k=rotate?key(3*origin+3*x-4*y,-3*origin+4*x+3*y):key(x,y)
    const i=ids.get(k)
    assert.ok(i!==undefined,'missing rational event')
    return i
  }
  const O=locate(0,0),P=[],Q=[]
  for(let i=0;i<n;i++){
    const x=2*i+1-n
    P.push(locate(3*x,9*n))
    if(cross)Q.push(locate(x,3*n))
  }
  const fromTo=(a,b)=>a*V+b
  const darts=new Map()
  for(const [i,{from,to,uses}] of g.edges.entries()){
    assert.ok(index(from,V)&&index(to,V)&&from!==to&&!darts.has(fromTo(from,to)))
    assert.ok(Array.isArray(uses)&&uses.length===1)
    darts.set(fromTo(from,to),2*i)
    darts.set(fromTo(to,from),2*i+1)
  }
  function dart(a,b){
    const h=darts.get(fromTo(a,b))
    assert.ok(h!==undefined,'missing radial or crossbar span')
    return h
  }
  const covered=new Set()
  function interval(a,b,source){
    const h=dart(a,b)
    const backwards=alternate&&(source===n||source%2===1)
    assert.deepEqual(g.edges[h>>1].uses[0],{source,reverse:Boolean(h&1)!==backwards})
    covered.add(h>>1)
  }
  for(let i=0;i<n;i++){
    if(cross)interval(O,Q[i],i)
    interval(cross?Q[i]:O,P[i],i)
  }
  const outside=[O]
  if(cross){
    const left=locate(-3*n,3*n),right=locate(3*n,3*n)
    interval(left,Q[0],n)
    for(let i=1;i<n;i++)interval(Q[i-1],Q[i],n)
    interval(Q[n-1],right,n)
    // Clockwise walk: traverse every outgoing stub twice, including
    // both ends of the bar. At its two outer junctions the order matters.
    outside.push(Q[0],left)
    for(let i=0;i<n;i++)outside.push(Q[i],P[i],Q[i])
    outside.push(right,Q[n-1])
  }else{
    for(let i=0;i<n;i++)outside.push(P[i],O)
    outside.pop()
  }
  assert.equal(covered.size,E)
  const owner=new Int32Array(2*E).fill(-1)
  for(const [j,walk] of g.walks.entries()){
    assert.ok(Array.isArray(walk)&&walk.length>=2)
    for(const h of walk){
      assert.ok(index(h,2*E)&&owner[h]===-1,'duplicate or invalid dart')
      owner[h]=j
    }
  }
  assert.ok(!owner.includes(-1),'absent dart')
  let bridges=0
  for(let j=0;j<E;j++)if(owner[2*j]===owner[2*j+1])bridges++
  assert.equal(bridges,expected.bridges)
  const visited=new Set()
  function match(points){
    const first=dart(points[0],points[1])
    const id=owner[first],walk=g.walks[id]
    assert.ok(!visited.has(id)&&walk.length===points.length,'unexpected walk')
    visited.add(id)
    const start=walk.indexOf(first)
    for(let i=0;i<points.length;i++){
      assert.equal(walk[(start+i)%walk.length],dart(points[i],points[(i+1)%points.length]),
        'incorrect winding or sequence of stubs')
    }
    return id
  }
  assert.deepEqual(g.faces[0],{shell:null,holes:[match(outside)]})
  const shells=new Set()
  if(cross)for(let i=1;i<n;i++)shells.add(match([O,Q[i],Q[i-1]]))
  for(let i=1;i<F;i++){
    const {shell,holes}=g.faces[i]
    assert.ok(shells.delete(shell),'missing or repeated triangle')
    assert.deepEqual(holes,[])
  }
  assert.equal(shells.size,0)
  assert.equal(visited.size,F)
  return expected
}
