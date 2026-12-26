// Analytic networks of mutually disjoint components. Each short wire
// requires its own vertical section, cutting *every* full-width wire.
// In plain mode before rotation the old active-list scan visits exactly
// n*(n+1) sources: 15,996,000 at n=3999, 16,004,000 at n=4000.
import assert from 'node:assert/strict'

function config(n,{mode='plain',groups=1,alternate=true,twist=false,rotate=false,far=false}={}){
  assert.ok(Number.isInteger(n)&&n>=1&&n<=65536)
  assert.ok(Number.isInteger(groups)&&groups>0&&groups<=n)
  assert.ok(['plain','frame','pockets'].includes(mode))
  assert.ok([alternate,twist,rotate,far].every(k=>typeof k==='boolean'))
  const frames=mode==='plain'?0:groups+1,circles=mode==='pockets'?2*n:0
  assert.ok(2*n+4*frames+2*circles<=131072)
  return {frames,circles,groups,alternate,twist,rotate,o:far?99000000:0}
}

export function sectionNetworkCounts(n,options){
  const {frames:f,circles:c}=config(n,options)
  const rings=f+c
  return {sources:2*n+4*f+c,vertices:4*n+4*f+2*c,edges:2*n+4*f+2*c,
    bridges:2*n,components:2*n+rings,walks:2*n+2*rings,faces:rings+1,
    boundedFaces:rings,arcs:2*c,uses:2*n+4*f+2*c}
}

function scene(n,options){
  const {frames,circles,groups,alternate,twist,rotate,o}=config(n,options)
  const world=(x,y)=>rotate?[o-y,x-o,0]:[o+x,y-o,0]
  const input=[],parts=[]
  function part(parent,wire=false){
    const p={parent,wire,links:[]}
    parts.push(p)
    return p
  }
  function line(p,a,b){
    const i=input.length,rev=alternate&&i%3===1
    input.push({start:rev?b:a,end:rev?a:b,bulge:0})
    p.links.push(2*i+Number(rev))
  }
  function rect(parent,x,y,u,v){
    const p=part(parent),corners=[world(x,y),world(u,y),world(u,v),world(x,v)]
    for(let i=0;i<4;i++)line(p,corners[i],corners[(i+1)%4])
    return p
  }
  function disk(parent,x,r,k){
    const p=part(parent),source=input.length,cw=alternate&&k%2===1
    input.push({center:world(x,0),radius:r,clockwise:cw})
    // Codes -(source+1) refer to a whole circle with two world seams.
    p.links.push(-source-1)
    return p
  }
  const outer=frames?rect(null,-48,-48,64*n+48,4*n+60):null
  for(let g=0;g<groups;g++){
    const first=Math.floor(g*n/groups),stop=Math.floor((g+1)*n/groups)
    const row=frames?rect(outer,64*first+4,-30,64*stop-4,30):null
    for(let j=first;j<stop;j++){
      const x=64*j+32,h=48+4*j,s=twist?(j%2?1:-1):0
      // Long wires are separated by at least 2. Short projections have
      // width 10 and consecutive gaps of 54, all inside every long wire.
      line(part(outer,true),world(-16,h-s),world(64*n+16,h+s))
      const big=circles?disk(row,x,22,j):null
      const small=circles?disk(big,x+(j%2?2:-2),9,j+1):null
      // In order: core, annulus, row cavity, outer cavity, exterior.
      // The core wire stays within sqrt(50)<9 of the shifted centre.
      // The annulus wire has 15<=y<=17 and x within 5 of the centre.
      const k=j%5,y=[0,16,-26,-39,-58][k]
      const host=[small??row,big??row,row,outer,null][k]
      line(part(host,true),world(x-5,y+s),world(x+5,y-s))
    }
  }
  return {input,parts}
}
export function sectionNetworkInput(n,options){return scene(n,options).input}

function integer(x){
  assert.ok(typeof x==='string'&&x.length<=4096&&/^-?\d+$/.test(x),'invalid integer')
  return BigInt(x)
}
function exactPoint(p,exponent){
  const r=integer(p.r), w=integer(p.w), u=integer(p.u), v=integer(p.v)
  assert.ok(w>0n&&r>=0n)
  let root=0n
  if(r&&(u||v)){
    // All true events in this fixture are integers.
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
    assert.equal(value%d,0n,'noninteger vertex')
    const z=Number(value/d)
    assert.ok(Number.isSafeInteger(z))
    return z
  })
}

const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n
const reverse=a=>a.slice().reverse().map(h=>h^1)

// Every ring contributes one CCW shell and one CW walk. The latter
// belongs to the face of its immediate parent. A detached wire instead
// contributes a single out-and-back walk in its prescribed host face.
export function checkSectionNetwork(n,g,options){
  const {input,parts}=scene(n,options)
  const counts=sectionNetworkCounts(n,options)
  const {vertices:V,edges:E,walks:W,faces:F}=counts
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.deepEqual(g.sources,input)
  assert.ok(!Object.hasOwn(g,'angleBounds'))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [list,len] of [[g.points,V],[g.edges,E],[g.walks,W],[g.faces,F]])
    assert.ok(Array.isArray(list)&&list.length===len,'invalid subdivision size')
  const points=g.points.map(p=>exactPoint(p,g.exponent))
  assert.equal(new Set(points.map(p=>p.join(','))).size,V,'coincident vertices')
  const direct=new Int32Array(2*input.length).fill(-1)
  const matchXY=(i,x,y)=>points[i][0]===x&&points[i][1]===y
  for(const [id,{from,to,uses}] of g.edges.entries()){
    assert.ok(index(from,V)&&index(to,V)&&from!==to)
    assert.ok(Array.isArray(uses)&&uses.length===1)
    const {source,reverse,half}=uses[0]
    assert.ok(index(source,input.length)&&typeof reverse==='boolean')
    const c=input[source],a=reverse?to:from,b=reverse?from:to
    let slot=2*source
    if(c.center){
      assert.ok(half===0||half===1)
      const [x,y]=c.center,dx=half?-c.radius:c.radius
      assert.ok(matchXY(a,x-dx,y)&&matchXY(b,x+dx,y),'incorrect circle seam')
      slot+=half
    }else{
      assert.ok(!Object.hasOwn(uses[0],'half'))
      assert.ok(matchXY(a,...c.start)&&matchXY(b,...c.end),'wrong source or direction')
    }
    assert.equal(direct[slot],-1,'repeated source interval')
    direct[slot]=2*id+Number(reverse)
  }
  const owner=new Int32Array(2*E).fill(-1)
  for(const [id,walk] of g.walks.entries()){
    assert.ok(Array.isArray(walk)&&walk.length>=2)
    for(const h of walk){
      assert.ok(index(h,2*E)&&owner[h]===-1,'invalid or repeated dart')
      owner[h]=id
    }
  }
  assert.ok(!owner.includes(-1),'missing dart')
  const seen=new Set()
  function match(path){
    const id=owner[path[0]],walk=g.walks[id]
    assert.ok(walk.length===path.length&&!seen.has(id),'repeated or broken component walk')
    seen.add(id)
    const start=walk.indexOf(path[0])
    for(let j=0;j<path.length;j++)assert.equal(walk[(start+j)%walk.length],path[j],'wrong walk order')
    return id
  }
  const hosts=new Map([[null,new Set()]])
  for(const part of parts){
    const first=part.links[0]
    let path
    if(first<0){
      const i=-first-1
      const raw=[direct[2*i],direct[2*i+1]]
      path=input[i].clockwise?reverse(raw):raw
    }else path=part.links.map(k=>direct[k&~1]^(k&1))
    assert.ok(path.every(h=>h>=0),'incomplete primitive')
    let outside
    if(part.wire){
      outside=match([path[0],path[0]^1])
    }else{
      part.shell=match(path)
      hosts.set(part.shell,new Set())
      outside=match(reverse(path))
    }
    hosts.get(part.parent?.shell??null).add(outside)
  }
  assert.equal(seen.size,W)
  for(const [i,{shell,holes}] of g.faces.entries()){
    assert.equal(shell===null,i===0,'exterior face must be first')
    const children=hosts.get(shell)
    assert.ok(children&&Array.isArray(holes)&&holes.length===children.size,'wrong shell or hole count')
    for(const h of holes)assert.ok(children.delete(h),'wrong immediate parent or duplicate hole')
    hosts.delete(shell)
  }
  assert.equal(hosts.size,0,'face omitted')
  return counts
}
