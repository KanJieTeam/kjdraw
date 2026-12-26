// Exact rectangular arrangements with dangling ends, optional nested holes
// and a 3-4-5 rotation. No engine, clipping or graph traversal dependencies.
// n=255, rows=256 and extra=0,1,2 yield 131071,131072,131073 unit spans.
import assert from 'node:assert/strict'

const pitch=16, offset=99000000
const square=(lo,hi)=>[[lo,lo],[hi,lo],[hi,hi],[lo,hi]]
const outer=square(18,30), inner=square(20,28), island=[[23,24],[25,24]]
function settings(n,{rows=n,extra=0,rotate=false,holes=false}={}){
  assert.ok([n,rows].every(k=>Number.isInteger(k)&&k>=2&&k<=512))
  assert.ok([0,1,2].includes(extra)&&typeof holes==='boolean'&&typeof rotate==='boolean')
  return {rows,extra,rotate,holes}
}

export function gridNetworkCounts(n,options){
  const {rows:m,extra,holes}=settings(n,options)
  const h=Number(holes)
  // Each support meets all opposite supports strictly in the interior.
  // Two nested squares and one isolated bridge add three components.
  const vertices=n*m+2*(n+m)+extra+10*h
  const edges=2*n*m+n+m+extra+9*h
  const faces=1+(n-1)*(m-1)+2*h
  const components=1+3*h
  assert.equal(vertices-edges+faces,1+components)
  return {vertices,edges,faces,boundedFaces:faces-1,walks:faces+3*h,
    components,bridges:2*(n+m)+extra+h}
}

function* supports(n,{rows:m,extra,holes}){
  for(let j=1;j<=m;j++)yield [[0,j*pitch],[(n+1)*pitch,j*pitch],n+1]
  for(let i=1;i<=n;i++)yield [[i*pitch,0],[i*pitch,(m+1)*pitch],m+1]
  if(extra>=1)yield [[0,pitch],[-pitch,pitch],1]
  if(extra>=2)yield [[(n+1)*pitch,pitch],[(n+2)*pitch,pitch],1]
  if(holes){
    for(const box of [outer,inner])for(let i=0;i<4;i++)yield [box[i],box[(i+1)%4],1]
    yield [...island,1]
  }
}

export function gridNetworkInput(n,options){
  const cfg=settings(n,options)
  const world=([x,y])=>cfg.rotate?[offset+3*x-4*y,-offset+4*x+3*y,0]:[x,y,0]
  return Array.from(supports(n,cfg),([a,b],i)=>({
    start:world(i%2?b:a),end:world(i%2?a:b),bulge:0,
  }))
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
    // All true events in this fixture have integral coordinates.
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
    const value=(integer(x)+b*root)<<shift
    assert.equal(value%d,0n,'nonintegral point')
    const z=Number(value/d)
    assert.ok(Number.isSafeInteger(z))
    return z
  })
}

const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n

// Canonical boundary of the unbounded face, traversed clockwise. Each
// dangling tip is visited and immediately retraced, including both tails
// at each corner. Additional collinear extensions retain the join vertex.
function exterior(n,m,extra,at){
  const path=[]
  const limb=(x,y,dx,dy,extend=false)=>{
    const a=at(x,y),b=at(x+dx,y+dy)
    if(path.at(-1)!==a)path.push(a)
    path.push(b)
    if(extend)path.push(at(x+2*dx,y+2*dy),b)
    path.push(a)
  }
  for(let j=1;j<=m;j++)limb(1,j,-1,0,j===1&&extra>=1)
  for(let i=1;i<=n;i++)limb(i,m,0,1)
  for(let j=m;j>=1;j--)limb(n,j,1,0,j===1&&extra>=2)
  for(let i=n;i>=1;i--)limb(i,1,0,-1)
  assert.equal(path.at(-1),path[0])
  path.pop()
  return path
}

export function checkGridNetwork(n,g,options){
  const cfg=settings(n,options),{rows:m,rotate,extra,holes}=cfg
  const expected=gridNetworkCounts(n,cfg),{vertices:V,edges:E,faces:F,walks:W}=expected
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.deepEqual(g.sources,gridNetworkInput(n,cfg))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  assert.ok(!Object.hasOwn(g,'angleBounds'))
  for(const [a,count] of [[g.points,V],[g.edges,E],[g.walks,W],[g.faces,F]])
    assert.ok(Array.isArray(a)&&a.length===count,'wrong subdivision or face count')

  // Exact BigInt rational decoding, then invert the integer similarity.
  // The coordinate bounds make all following small integer keys exact.
  const stride=(m+2)*pitch
  const key=(x,y)=>(x+pitch)*stride+y
  const ids=new Map()
  for(const [i,p] of g.points.entries()){
    let [x,y]=exactPoint(p,g.exponent)
    assert.ok(Math.abs(x)<=1e9&&Math.abs(y)<=1e9)
    if(rotate){
      x-=offset; y+=offset
      ;[x,y]=[(3*x+4*y)/25,(3*y-4*x)/25]
    }
    assert.ok(Number.isInteger(x)&&Number.isInteger(y)&&x>=-pitch&&x<=(n+2)*pitch&&y>=0&&y<stride)
    assert.ok(!ids.has(key(x,y)),'coincident vertices')
    ids.set(key(x,y),i)
  }
  const vertex=(x,y)=>{
    const i=ids.get(key(x,y))
    assert.ok(i!==undefined,'absent lattice node')
    return i
  }
  const at=(x,y)=>vertex(x*pitch,y*pitch)
  const pair=(a,b)=>a*V+b
  const halves=new Map()
  for(const [i,{from,to,uses}] of g.edges.entries()){
    assert.ok(index(from,V)&&index(to,V)&&from!==to&&!halves.has(pair(from,to)))
    assert.ok(Array.isArray(uses)&&uses.length===1)
    halves.set(pair(from,to),2*i)
    halves.set(pair(to,from),2*i+1)
  }
  const covered=new Uint8Array(E)
  let source=0
  for(const [[x,y],[a,b],steps] of supports(n,cfg)){
    const dx=(a-x)/steps,dy=(b-y)/steps
    let start=vertex(x,y)
    for(let j=1;j<=steps;j++){
      const end=vertex(x+j*dx,y+j*dy)
      const h=halves.get(pair(start,end))
      assert.ok(h!==undefined&&!covered[h>>1],'missing or repeated support interval')
      covered[h>>1]=1
      const use=g.edges[h>>1].uses[0]
      assert.ok(use.source===source&&use.reverse===Boolean((h^source)&1)&&!Object.hasOwn(use,'half'),
        'wrong source or orientation')
      start=end
    }
    source++
  }
  assert.ok(!covered.includes(0))

  // Compare every oriented cycle against the known cells. Walk and face
  // numbering and each cycle's starting dart may vary independently.
  const owner=new Int32Array(2*E).fill(-1),next=new Int32Array(2*E)
  for(const [id,walk] of g.walks.entries()){
    assert.ok(Array.isArray(walk)&&walk.length>=2)
    for(let i=0;i<walk.length;i++){
      const h=walk[i]
      assert.ok(index(h,2*E)&&owner[h]===-1,'invalid or duplicate half-edge')
      owner[h]=id
      next[h]=walk[(i+1)%walk.length]
    }
  }
  assert.ok(!owner.includes(-1),'unused half-edge')
  let bridges=0
  for(let i=0;i<E;i++)if(owner[2*i]===owner[2*i+1])bridges++
  assert.equal(bridges,expected.bridges)
  const visited=new Uint8Array(W)
  function cycle(path){
    const first=halves.get(pair(path.at(-1),path[0]))
    assert.ok(first!==undefined)
    const id=owner[first]
    assert.ok(!visited[id]&&g.walks[id].length===path.length,'unexpected perimeter')
    visited[id]=1
    let h=first
    for(let i=0;i<path.length;i++){
      const after=halves.get(pair(path[i],path[(i+1)%path.length]))
      assert.equal(next[h],after,'wrong order or winding')
      h=after
    }
    return id
  }
  const byShell=new Map()
  for(const [i,{shell,holes:children}] of g.faces.entries()){
    assert.ok(i===0?shell===null:index(shell,W))
    assert.ok(!byShell.has(shell)&&Array.isArray(children))
    byShell.set(shell,children)
  }
  function face(path,hole){
    const shell=path===null?null:cycle(path)
    const children=byShell.get(shell)
    assert.ok(children&&children.length===(hole?1:0),'missing face or wrong hole count')
    if(hole)assert.equal(children[0],cycle(hole),'wrong hole ownership')
    byShell.delete(shell)
  }
  face(null,exterior(n,m,extra,at))
  const idsOf=points=>points.map(([x,y])=>vertex(x,y))
  for(let y=1;y<m;y++)for(let x=1;x<n;x++){
    const box=[at(x,y),at(x+1,y),at(x+1,y+1),at(x,y+1)]
    face(box,holes&&x===1&&y===1?idsOf(outer).reverse():null)
  }
  if(holes){
    face(idsOf(outer),idsOf(inner).reverse())
    face(idsOf(inner),idsOf(island))
  }
  assert.ok(!visited.includes(0)&&byShell.size===0,'unassigned face or walk')
  return expected
}
