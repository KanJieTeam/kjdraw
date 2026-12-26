// Exact dyadic coordinates. Every source is already an elementary span.
// Separate components have no common vertex, tangency or overlap.
import assert from 'node:assert/strict'

function geometry(n,{mode='caps',alternate=true,shuffle=true,rotate=false,far=false}={}){
  const cost={caps:2,forest:26,wires:1}[mode]
  assert.ok(Number.isInteger(cost)&&Number.isInteger(n)&&n>0&&cost*n<=4096)
  assert.ok([alternate,shuffle,rotate,far].every(x=>typeof x==='boolean'))
  const offset=far?99000000:0
  const world=([x,y])=>rotate?[offset-y,x-offset,0]:[x+offset,y-offset,0]
  const parts=[],segments=[]
  function add(parent,p,bulges){
    const wire=bulges.length===1
    const part={parent,wire,links:[]}
    for(let j=0;j<bulges.length;j++){
      const i=segments.length,backward=alternate&&i%3===1
      const a=world(p[j]),b=world(p[(j+1)%p.length]),k=bulges[j]
      const curve=backward?{start:b,end:a,bulge:0-k}:{start:a,end:b,bulge:k}
      const link={curve,backward,rank:shuffle?i*1741%4099:i}
      segments.push(link)
      part.links.push(link)
    }
    parts.push(part)
    return part
  }
  for(let j=0;j<n;j++){
    if(mode==='caps'){
      // 256 <= w < 512. Roof height <= w. All rows are 1024 apart.
      // A section x=0 hits the line and native arc in every component.
      // Left extents are all distinct, perturbing a left-to-right sweep.
      const y=1024*j,w=256+j/8,c=(j%3-1)/32
      add(null,[[c-w,y],[c+w,y]],[0,(1+j%4)/4])
    }else if(mode==='wires'){
      // One transverse section y=0 meets every vertical segment.
      add(null,[[3*j,-512-j/4],[3*j,512+(j%5)/4]],[0])
    }else{
      // The outer ring contains two disjoint sibling rings. Their
      // grandchildren and detached wires give four distinct depth levels.
      // Each footprint contains its chord rectangle, and differs only
      // by outward caps of height <= 3*w/64 < 7. All widths are < 140.
      const y=256*j,delta=j/16
      function ring(parent,lane,w,h,seed){
        const c=((j+seed)%5-2)/4,u=w+delta,v=y+lane
        const left=c-u,right=c+u
        return add(parent,[[left,v-h],[right,v-h],[right,v+h],[left,v+h]],
          [(j+seed)%2?(1+seed%2)/64:0,0,(1+(j+seed)%3)/64,0])
      }
      function wire(parent,x,a,b){add(parent,[[x,y+a],[x,y+b]],[0])}
      const root=ring(null,0,128,100,0)
      const top=ring(root,45,88,29,1),bottom=ring(root,-45,88,29,2)
      const north=ring(top,43,47,10,3),south=ring(bottom,-43,47,10,4)
      wire(null,1,118,123)
      wire(root,4,-6,6)
      wire(top,7,61,70)
      wire(bottom,10,-70,-61)
      wire(north,13,38,48)
      wire(south,16,-48,-38)
    }
  }
  assert.equal(segments.length,cost*n)
  segments.sort((a,b)=>a.rank-b.rank)
  segments.forEach((s,i)=>{s.source=i})
  return {input:segments.map(s=>s.curve),parts}
}

export function scanNetworkInput(n,options){return geometry(n,options).input}
export function scanNetworkCounts(n,{mode='caps'}={}){
  assert.ok(['caps','forest','wires'].includes(mode))
  const ringCount=(mode==='forest'?5:mode==='caps'?1:0)*n
  const bridges=(mode==='forest'?6:mode==='wires'?1:0)*n
  const edges=(mode==='forest'?26:mode==='caps'?2:1)*n
  assert.ok(Number.isInteger(n)&&n>0&&edges<=4096)
  return {vertices:edges+bridges,edges,bridges,components:ringCount+bridges,
    walks:2*ringCount+bridges,faces:1+ringCount,boundedFaces:ringCount}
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
    // All true events in this fixture are exact dyadics.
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
    const value=(integer(x)+b*root)<<(shift+6n)
    assert.equal(value%d,0n,'point not on the 1/64 grid')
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
export function checkScanNetwork(n,g,options){
  const {input,parts}=geometry(n,options)
  const counts=scanNetworkCounts(n,options)
  const {vertices:V,edges:E,walks:W,faces:F}=counts
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.deepEqual(g.sources,input)
  assert.ok(!Object.hasOwn(g,'angleBounds'))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [list,len] of [[g.points,V],[g.edges,E],[g.walks,W],[g.faces,F]])
    assert.ok(Array.isArray(list)&&list.length===len,'invalid subdivision size')
  const points=g.points.map(p=>exactPoint(p,g.exponent))
  assert.equal(new Set(points.map(p=>p.join(','))).size,V,'coincident vertices')
  const source=new Int32Array(E).fill(-1)
  const matches=(i,p)=>points[i][0]===64*p[0]&&points[i][1]===64*p[1]
  for(const [i,{from,to,uses}] of g.edges.entries()){
    assert.ok(index(from,V)&&index(to,V)&&from!==to)
    assert.ok(Array.isArray(uses)&&uses.length===1)
    const {source:s,reverse:back}=uses[0]
    assert.ok(index(s,E)&&source[s]===-1&&typeof back==='boolean'&&!Object.hasOwn(uses[0],'half'))
    assert.ok(matches(back?to:from,input[s].start)&&matches(back?from:to,input[s].end),
      'edge ownership, direction or endpoint changed')
    source[s]=2*i+Number(back)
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
    const path=part.links.map(s=>source[s.source]^Number(s.backward))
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
