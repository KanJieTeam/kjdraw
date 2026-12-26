// n full lines meet strictly inside every segment. The rational variant
// y=(3*i+1)*x-i has the same centre (1/3,1/3) for every integer i.
// Exact network expectations, with no SDK or arrangement dependencies.
import assert from 'node:assert/strict'

const origin=99000000
function layout(n,{rational=false,cross=false,rotate=false,alternate=false}={}){
  assert.ok([rational,cross,rotate,alternate].every(x=>typeof x==='boolean'))
  assert.ok(Number.isInteger(n)&&n>=2&&n+Number(cross)<=131072)
  return {rational,cross,rotate,alternate}
}

export function concurrentNetworkCounts(n,options){
  const {rational,cross}=layout(n,options)
  // y=1/2 misses the horizontal spoke i=0. The rational case uses
  // y=0, intersecting every line. No bar passes through the centre.
  const k=cross?n-Number(!rational):0
  const vertices=2*n+1+k+(cross?2:0)
  const edges=2*n+2*k+Number(cross)
  const faces=Math.max(1,k)
  assert.equal(vertices-edges+faces,2)
  return {vertices,edges,faces,boundedFaces:faces-1,walks:faces,components:1,
    bridges:k>=2?2*n+2:edges,concurrentPairs:n*(n-1)/2,crossingsOnBar:k}
}

export function concurrentNetworkInput(n,options){
  const {rational,cross,rotate,alternate}=layout(n,options)
  const world=(x,y)=>rotate?[origin+3*x-4*y,-origin+4*x+3*y,0]:[x,y,0]
  const lines=[]
  for(let i=0;i<n;i++){
    const a=world(-1,rational?-1-4*i:0-i),b=world(1,rational?1+2*i:i)
    const reverse=alternate&&i%2===1
    lines.push({start:reverse?b:a,end:reverse?a:b,bulge:0})
  }
  if(cross){
    const y=rational?0:.5, a=world(-1,y),b=world(1,y)
    lines.push({start:alternate?b:a,end:alternate?a:b,bulge:0})
  }
  return lines
}

const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n
function integer(x){
  assert.ok(typeof x==='string'&&x.length<=4096&&/^-?\d+$/.test(x),'invalid integer')
  return BigInt(x)
}
function pointKey(x,y,w){
  function gcd(a,b){
    while(b)[a,b]=[b,a%b]
    return a<0n?-a:a
  }
  const d=gcd(gcd(x,y),w)
  return [x/d,y/d,w/d].join(',')
}
function exactPoint(p,exponent){
  const r=integer(p.r),w=integer(p.w),u=integer(p.u),v=integer(p.v)
  assert.ok(w>0n&&r>=0n)
  let root=0n
  if(r&&(u||v)){
    root=1n<<BigInt(Math.ceil(r.toString(2).length/2))
    for(;;){
      const next=(root+r/root)>>1n
      if(next>=root)break
      root=next
    }
    assert.equal(root*root,r,'irrational line intersection')
  }
  const shift=BigInt(Math.max(0,exponent))
  return pointKey((integer(p.x)+u*root)<<shift,(integer(p.y)+v*root)<<shift,
    w<<BigInt(Math.max(0,-exponent)))
}

// The support equations supply all events analytically. Only the star's
// incident directions and the fixed left/right order on the bar matter.
// Runtime and memory linear in n, including for the 4096-way concurrence.
export function checkConcurrentNetwork(n,g,options){
  const {rational,cross,alternate,rotate}=layout(n,options)
  const expected=concurrentNetworkCounts(n,options)
  const {vertices:V,edges:E,faces:F}=expected
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.deepEqual(g.sources,concurrentNetworkInput(n,options))
  assert.ok(!Object.hasOwn(g,'angleBounds'))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [a,count] of [[g.points,V],[g.edges,E],[g.faces,F],[g.walks,F]])
    assert.ok(Array.isArray(a)&&a.length===count,'incorrect graph cardinality')
  const ids=new Map()
  for(const [i,p] of g.points.entries()){
    const k=exactPoint(p,g.exponent)
    assert.ok(!ids.has(k),'duplicate vertex')
    ids.set(k,i)
  }
  function locate(x,y,w=1){
    const [a,b,d]=[x,y,w].map(BigInt)
    const z=BigInt(origin)*d
    const k=rotate?pointKey(z+3n*a-4n*b,-z+4n*a+3n*b,d):pointKey(a,b,d)
    const i=ids.get(k)
    assert.ok(i!==undefined,'missing exact event '+k)
    return i
  }
  const O=rational?locate(1,1,3):locate(0,0)
  const L=[],R=[],Q=[],first=rational?0:1
  for(let i=0;i<n;i++){
    const slope=rational?3*i+1:i, intercept=rational?-i:0
    L.push(locate(-1,intercept-slope))
    R.push(locate(1,intercept+slope))
    if(cross&&i>=first)Q[i]=rational?locate(i,0,3*i+1):locate(1,i,2*i)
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
  const near=rational?L:R, far=rational?R:L
  for(let i=0;i<n;i++){
    const path=[L[i],O,R[i]]
    if(cross&&i>=first)path.splice(rational?1:2,0,Q[i])
    for(let j=1;j<path.length;j++)interval(path[j-1],path[j],i)
  }
  const outside=[O]
  if(cross){
    const left=rational?locate(-1,0):locate(-2,1,2)
    const right=rational?locate(1,0):locate(2,1,2)
    const cuts=Q.slice(first)
    if(!rational)cuts.reverse()
    const bar=[left,...cuts,right]
    for(let i=1;i<bar.length;i++)interval(bar[i-1],bar[i],n)
    // The rational bar is below the centre and is walked right-to-left.
    // The ordinary bar is above the centre and is walked left-to-right.
    outside.push(Q[n-1],rational?right:left)
    for(let i=n-1;i>=first;i--)outside.push(Q[i],near[i],Q[i])
    outside.push(rational?left:right,Q[first],O)
    if(!rational)outside.push(R[0],O)
  }else{
    for(let i=n-1;i>=0;i--)outside.push(near[i],O)
  }
  for(let i=n-1;i>=0;i--)outside.push(far[i],O)
  outside.pop()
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
  if(cross)for(let i=first+1;i<n;i++)shells.add(match([O,Q[i-1],Q[i]]))
  for(let i=1;i<F;i++){
    const {shell,holes}=g.faces[i]
    assert.ok(shells.delete(shell),'missing or repeated triangle')
    assert.deepEqual(holes,[])
  }
  assert.equal(shells.size,0)
  assert.equal(visited.size,F)
  return expected
}
