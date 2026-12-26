// Analytic family of native bulge arcs, all from (-1,0) to (1,0).
// Each has a different signed sagitta. A transverse line through the
// chord midpoint hits each arc at exactly one point, including major arcs.
import assert from 'node:assert/strict'

const origin=99000000
function layout(n,{cross=true,major=false,both=false,alternate=false,rotate=false,horizontal=false}={}){
  assert.ok([cross,major,both,alternate,rotate,horizontal].every(v=>typeof v==='boolean'))
  assert.ok(Number.isInteger(n)&&n>=2&&n+Number(cross)<=4096)
  return {cross,major,both,alternate,rotate,horizontal}
}

export function pencilNetworkCounts(n,options){
  const {cross}=layout(n,options)
  const vertices=cross?n+4:2,edges=cross?3*n+1:n
  const faces=cross?2*n-1:n
  assert.equal(vertices-edges+faces,2)
  return {vertices,edges,faces,boundedFaces:faces-1,walks:faces,
    components:1,bridges:cross?2:0,arcs:cross?2*n:n,sharedPairs:n*(n-1)/2}
}

export function pencilNetworkInput(n,options){
  const {cross,major,both,alternate,rotate,horizontal}=layout(n,options)
  const world=(a,b)=>{
    const [x,y]=horizontal?[-b,a]:[a,b]
    return rotate?[origin+3*x-4*y,-origin+4*x+3*y,0]:[x||0,y||0,0]
  }
  const raw=[]
  for(let i=0;i<n;i++){
    const k=(i+1)*(both&&i%2?-1:1)/(major?1:1024)
    const sign=alternate&&i%2?-1:1
    raw.push({start:world(-sign,0),end:world(sign,0),bulge:k*sign})
  }
  if(cross){
    const span=(major?n+1:1+n/1024)*(alternate?-1:1)
    raw.push({start:world(0,-span),end:world(0,span),bulge:0})
  }
  return raw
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
    // Every event is rational with denominator dividing 1024.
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
    assert.equal(value%d,0n,'point outside sagitta lattice')
    const z=Number(value/d)
    assert.ok(Number.isSafeInteger(z))
    return z
  })
}

const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n
const key=(x,y)=>x+','+y

// A nonzero signed bulge k gives centre (0,(1-k*k)/(2*k)) and
// perpendicular-bisector hits -k and 1/k. Only -k belongs to this arc.
// Two distinct circles on the common chord meet only at its endpoints.
// If k*l=-1 the circles coincide but their arcs are complementary.
// Hence sorting the sagitta points orders all arcs, even when |k|>1.
export function checkPencilNetwork(n,g,options){
  const {cross,major,both,alternate,rotate,horizontal}=layout(n,options)
  const expected=pencilNetworkCounts(n,options)
  const {vertices:V,edges:E,faces:F}=expected
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.deepEqual(g.sources,pencilNetworkInput(n,options))
  assert.ok(!Object.hasOwn(g,'angleBounds'))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [a,count] of [[g.points,V],[g.edges,E],[g.faces,F],[g.walks,F]])
    assert.ok(Array.isArray(a)&&a.length===count,'wrong graph size')
  const ids=new Map()
  for(const [i,p] of g.points.entries()){
    const k=key(...exactPoint(p,g.exponent))
    assert.ok(!ids.has(k),'coincident vertices')
    ids.set(k,i)
  }
  function locate(a,b){
    const [x,y]=horizontal?[-b,a]:[a,b]
    const o=origin*1024
    const i=ids.get(rotate?key(o+3*x-4*y,-o+4*x+3*y):key(x,y))
    assert.ok(i!==undefined,'missing sagitta or endpoint')
    return i
  }
  const L=locate(-1024,0),R=locate(1024,0)
  const scale=major?1024:1
  const levels=Array.from({length:n},(_,i)=>({
    source:i,y:(both&&i%2?1:-1)*(i+1)*scale
  })).sort((a,b)=>a.y-b.y)

  // With no bar all arcs have exactly the same pair of endpoints.
  // Identity and orientation therefore include the source, not only XY.
  const darts=new Map()
  const slot=(s,a,b)=>(s*V+a)*V+b
  for(const [i,{from,to,uses}] of g.edges.entries()){
    assert.ok(index(from,V)&&index(to,V)&&from!==to)
    assert.ok(Array.isArray(uses)&&uses.length===1)
    const s=uses[0].source
    assert.ok(index(s,g.sources.length)&&!darts.has(slot(s,from,to)),'invalid use')
    darts.set(slot(s,from,to),2*i)
    darts.set(slot(s,to,from),2*i+1)
  }
  const used=new Set()
  function dart(s,a,b){
    const h=darts.get(slot(s,a,b))
    assert.ok(h!==undefined&&!used.has(h>>1),'missing or repeated source interval')
    const reversed=alternate&&(s===n||s%2===1)
    assert.deepEqual(g.edges[h>>1].uses[0],{source:s,reverse:Boolean(h&1)!==reversed})
    used.add(h>>1)
    return h
  }
  const left=[],right=[],bar=[]
  if(cross){
    const end=(major?n+1:1024+n)*scale
    let last=locate(0,-end)
    for(const {source,y} of levels){
      const p=locate(0,y)
      left.push(dart(source,L,p))
      right.push(dart(source,p,R))
      bar.push(dart(n,last,p))
      last=p
    }
    bar.push(dart(n,last,locate(0,end)))
  }else{
    for(const {source} of levels)left.push(dart(source,L,R))
  }
  assert.equal(used.size,E)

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
  function match(path){
    const id=owner[path[0]],walk=g.walks[id]
    assert.ok(!visited.has(id)&&walk.length===path.length,'unexpected perimeter')
    visited.add(id)
    const start=walk.indexOf(path[0])
    for(let i=0;i<path.length;i++){
      assert.equal(walk[(start+i)%walk.length],path[i],'wrong arc, winding or stub order')
    }
    return id
  }
  const outside=cross?
    [left[n-1],bar[n],bar[n]^1,right[n-1],right[0]^1,bar[0]^1,bar[0],left[0]^1]:
    [left[n-1],left[0]^1]
  assert.deepEqual(g.faces[0],{shell:null,holes:[match(outside)]})
  const shells=new Set()
  for(let i=1;i<n;i++){
    if(cross){
      shells.add(match([left[i-1],bar[i],left[i]^1]))
      shells.add(match([right[i-1],right[i]^1,bar[i]^1]))
    }else shells.add(match([left[i-1],left[i]^1]))
  }
  for(let i=1;i<F;i++){
    const {shell,holes}=g.faces[i]
    assert.ok(shells.delete(shell),'missing or repeated cell')
    assert.deepEqual(holes,[])
  }
  assert.equal(shells.size,0)
  assert.equal(visited.size,F)
  return expected
}
