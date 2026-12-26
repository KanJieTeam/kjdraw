// Independent grid oracle for open orthogonal networks, with no SDK imports.
// The raw source segments act as barriers between integer unit cells.
import assert from 'node:assert/strict'

const link=(a,b)=>[a[0],a[1],0,b[0],b[1]]
const chain=(...p)=>p.slice(1).map((v,i)=>link(p[i],v))
const box=(a,b,c,d)=>chain([a,b],[c,b],[c,d],[a,d],[a,b])
const square=n=>box(-n,-n,n,n)
const reverse=([x,y,k,u,v])=>[u,v,k,x,y]
const H=(x,y,u)=>[x,y,0,u,y]
const V=(x,y,v)=>[x,y,0,x,v]

export function orthogonalNetworkCases(){
  const L=box(-5,-2,-1,2),R=box(1,-2,5,2)
  const plus=[H(-4,0,4),V(0,-4,4)]
  const forest=[H(-3,-3,-1),V(2,-2,2),H(-3,2,-2),V(-2,2,3)]
  const curated=[
    ['single',[H(-4,0,4)]],
    ['forest',forest],
    ['cross',plus],
    ['tee',[H(-4,0,4),V(0,0,3)]],
    ['chain',chain([-3,0],[-1,0],[0,0],[2,0],[4,0])],
    ['reverse-copy',[H(-3,1,4),H(4,1,-3),H(-3,1,4)]],
    ['nested-spans',[H(-5,1,5),H(3,1,-2),H(-3,1,1),H(-4,1,4)]],
    ['partial-cross',[...plus,H(-3,0,2),V(0,1,-3)]],
    ['free-box',square(4)],
    ['inside-tree',[...square(5),...plus]],
    ['inside-forest',[...square(5),...forest]],
    ['outside-forest',[...square(1),...forest]],
    ['nested',[...square(5),...square(3),...square(1)]],
    ['layered-forest',[...square(6),...square(4),...square(2),H(-1,0,1),V(3,-1,1),V(-5,-2,2),H(7,1,9)]],
    ['siblings',[...L,...R]],
    ['sibling-bridge',[...L,...R,H(-1,0,1)]],
    ['hole-bridge',[...square(5),...square(2),H(-5,0,-2)]],
    ['double-bridge',[...square(5),...square(2),H(-5,0,-2),H(2,0,5)]],
    ['pinch',[...box(-4,-4,0,0),...box(0,0,4,4)]],
    ['shared-side',[...box(-4,-3,0,3),...box(0,-3,4,3)]],
    ['shared-subspan',[...box(-4,-3,0,3),...box(0,-1,4,1),V(0,-2,2)]],
    ['cut-and-spurs',[...square(3),...plus,H(1,2,3),H(-4,-1,-2)]],
    ['shared-frame',[...square(4),...square(4).map(reverse),...plus]],
    ['grid',Array.from({length:9},(_,i)=>[H(-5,i-4,5),V(i-4,-5,5)]).flat()],
  ]
  let seed=0x6e657431
  const random=n=>{
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5
    return (seed>>>0)%n
  }
  for(let i=0;i<232;i++){
    const pieces=[]
    if(i%3===0)pieces.push(...square(5))
    if(i%5===0)pieces.push(...square(3))
    if(i%7===0)pieces.push(...L,...R)
    const n=4+random(16)
    for(let j=0;j<n;j++){
      const x=random(11)-5,y=random(11)-5,h=random(2)
      let end=random(10)-5
      if(end>=(h?x:y))end++
      const seg=h?H(x,y,end):V(x,y,end)
      pieces.push(seg)
      if(random(7)===0)pieces.push(reverse(seg))
    }
    curated.push(['random-'+i,pieces])
  }
  const rows=[]
  for(const [family,segments] of curated){
    rows.push({id:family,raw:segments.map(v=>v.slice())})
    // Exchange axes, translate, reverse alternate directions, permute inputs.
    const raw=segments.map(([x,y,k,u,v],i)=>{
      const e=[y-1,x+2,k,v-1,u+2]
      return i%2?reverse(e):e
    }).reverse()
    rows.push({id:family+'-mirror',raw})
  }
  return rows
}

// Every possible input event lies on the integer grid. If a nonzero
// coefficient multiplies a radical, that radical must be a perfect square.
function integral(p,exponent){
  let [x,y,u,v,r,w]=['x','y','u','v','r','w'].map(k=>{
    assert(typeof p[k]==='string'&&/^-?\d+$/.test(p[k]))
    return BigInt(p[k])
  })
  assert(r>=0n&&w>0n)
  if(r&&(u||v)){
    let z=1n<<BigInt(Math.ceil(r.toString(2).length/2))
    for(;;){
      const t=(z+r/z)>>1n
      if(t>=z)break
      z=t
    }
    assert.equal(z*z,r,'unexpected irrational event')
    x+=u*z;y+=v*z
  }
  if(exponent<0)w<<=BigInt(-exponent)
  return [x,y].map(n=>{
    if(exponent>0)n<<=BigInt(exponent)
    assert.equal(n%w,0n,'off-grid event')
    const a=Number(n/w)
    assert(Number.isSafeInteger(a))
    return a
  })
}

const key=(x,y)=>x+','+y
const dir=[[1,0],[0,1],[-1,0],[0,-1]]
const heading=(dx,dy)=>dx>0?0:dy>0?1:dx<0?2:3
const wall=(x,y,u,v)=>x<u||y<v?[x,y,u,v].join():[u,v,x,y].join()
const leftCell=(x,y,dx,dy)=>key(x+(dx-dy-1)/2,y+(dx+dy-1)/2)

function lattice(raw){
  const walls=new Map(),nodes=new Set(),ports=new Map()
  let low=0,high=0
  function register(x,y,d){
    const name=key(x,y)
    if(!ports.has(name))ports.set(name,new Set())
    ports.get(name).add(d)
  }
  for(const [source,[a,b,k,u,v]] of raw.entries()){
    assert(k===0&&(a===u)!==(b===v)&&[a,b,u,v].every(Number.isSafeInteger))
    low=Math.min(low,a,b,u,v);high=Math.max(high,a,b,u,v)
    nodes.add(key(a,b));nodes.add(key(u,v))
    const dx=Math.sign(u-a),dy=Math.sign(v-b),d=heading(dx,dy)
    for(let x=a,y=b;x!==u||y!==v;x+=dx,y+=dy){
      const name=wall(x,y,x+dx,y+dy)
      if(!walls.has(name))walls.set(name,new Map())
      walls.get(name).set(source,d)
      register(x,y,d);register(x+dx,y+dy,(d+2)%4)
    }
  }
  // Every raw endpoint, non-collinear joint and crossing must survive.
  for(const [p,ds] of ports)if(ds.size!==2||(!ds.has(0)!==!ds.has(2)))nodes.add(p)
  const parts=new Map()
  let count=0
  for(const p of ports.keys()){
    if(parts.has(p))continue
    const q=[p]
    parts.set(p,count)
    for(let i=0;i<q.length;i++){
      const [x,y]=q[i].split(',').map(Number)
      for(const d of ports.get(q[i])){
        const [a,b]=dir[d],next=key(x+a,y+b)
        if(!parts.has(next)){parts.set(next,count);q.push(next)}
      }
    }
    count++
  }
  return {walls,nodes,ports,parts,count,low:low-1,high:high+1}
}

// A one-cell halo guarantees that component zero is the unbounded face.
function flood({walls,low,high}){
  const regions=new Map(),sizes=[]
  for(let x=low;x<high;x++)for(let y=low;y<high;y++){
    if(regions.has(key(x,y)))continue
    const id=sizes.length,q=[[x,y]]
    regions.set(key(x,y),id)
    for(let i=0;i<q.length;i++){
      const [u,v]=q[i]
      for(const [dx,dy] of dir){
        const a=u+dx,b=v+dy
        if(a<low||a>=high||b<low||b>=high||regions.has(key(a,b)))continue
        const p=Math.max(u,a),r=Math.max(v,b)
        if(walls.has(wall(p,r,p+Math.abs(dy),r+Math.abs(dx))))continue
        regions.set(key(a,b),id)
        q.push([a,b])
      }
    }
    sizes.push(q.length)
  }
  return {regions,sizes}
}

export function checkOrthogonalNetwork(row,graph){
  const {id,raw}=row
  assert.equal(graph.schema,'kjdraw.algebraic-network.v1',id)
  assert.equal(graph.sources.length,raw.length,id)
  for(const [i,[x,y,k,u,v]] of raw.entries()){
    const s=graph.sources[i]
    assert.deepEqual(s.start,[x,y,0],id)
    assert.deepEqual(s.end,[u,v,0],id)
    assert.equal(s.bulge,k,id)
  }
  assert(Number.isInteger(graph.exponent)&&Math.abs(graph.exponent)<=16384)
  const grid=lattice(raw)
  const {nodes,walls,ports,count,parts}=grid
  const {regions,sizes}=flood(grid)
  const {edges,walks,faces}=graph
  const points=graph.points.map(p=>integral(p,graph.exponent))
  assert.equal(points.length,nodes.size,id+' node count')
  assert.deepEqual(new Set(points.map(p=>p.join())),nodes,id+' endpoints and junctions')
  assert.equal(faces.length,sizes.length,id+' face count')
  assert.equal(points.length-edges.length+faces.length,1+count,id+' Euler characteristic')
  const remaining=new Set(walls.keys()),halves=[],seen=new Set()
  let bridges=0
  for(const [edgeId,{from,to,uses}] of edges.entries()){
    assert(Number.isInteger(from)&&Number.isInteger(to)&&points[from]&&points[to]&&from!==to,id)
    const [a,b]=points[from],[u,v]=points[to]
    assert((a===u)!==(b===v),id+' non-orthogonal edge')
    const dx=Math.sign(u-a),dy=Math.sign(v-b),d=heading(dx,dy)
    const left=regions.get(leftCell(a,b,dx,dy)),right=regions.get(leftCell(u,v,-dx,-dy))
    assert(Number.isInteger(left)&&Number.isInteger(right),id)
    if(left===right)bridges++
    halves.push({from,to,d,left},{from:to,to:from,d:(d+2)%4,left:right})
    const owners=new Map()
    for(const {source,reverse} of uses){
      assert(Number.isInteger(source)&&raw[source]&&!owners.has(source)&&typeof reverse==='boolean',id+' invalid use')
      owners.set(source,reverse?(d+2)%4:d)
    }
    for(let x=a,y=b;x!==u||y!==v;x+=dx,y+=dy){
      if(x!==a||y!==b)assert(!nodes.has(key(x,y)),id+' edge passed a junction')
      const name=wall(x,y,x+dx,y+dy)
      assert(remaining.delete(name),id+' unexpected or duplicate side '+name)
      assert.deepEqual(owners,walls.get(name),id+' incorrect uses '+edgeId)
      assert.equal(regions.get(leftCell(x,y,dx,dy)),left,id+' inconsistent left face')
      assert.equal(regions.get(leftCell(x+dx,y+dy,-dx,-dy)),right,id+' inconsistent right face')
    }
  }
  assert.equal(remaining.size,0,id+' uncovered unit sides')
  const perimeters=walks.map((walk,j)=>{
    assert(Array.isArray(walk)&&walk.length>=2,id+' invalid walk '+j)
    let area2=0,region,part
    for(const [i,h] of walk.entries()){
      assert(Number.isInteger(h)&&halves[h]&&!seen.has(h),id+' duplicate or absent half-edge')
      seen.add(h)
      const {from,to,d,left}=halves[h]
      const next=halves[walk[(i+1)%walk.length]]
      assert(next&&next.from===to,id+' discontinuous walk')
      const [x,y]=points[from],[u,v]=points[to]
      const rays=ports.get(key(u,v))
      // Keep material on the left. Only turn back at a degree-one tip.
      const turn=[1,0,3,2].map(t=>(d+t)%4).find(t=>rays.has(t))
      assert.equal(next.d,turn,id+' wrong turn at '+key(u,v))
      region??=left
      part??=parts.get(key(x,y))
      assert.equal(left,region,id+' walk crosses faces')
      assert.equal(parts.get(key(x,y)),part,id+' walk crosses components')
      area2+=x*v-y*u
    }
    return {area2,region,part}
  })
  assert.equal(seen.size,edges.length*2,id+' missing half-edge')
  const visited=new Set(),assigned=new Set(),outerParts=new Set()
  for(const [i,{shell,holes}] of faces.entries()){
    assert.equal(shell===null,i===0,id+' unbounded face must be first')
    assert(Array.isArray(holes),id)
    const face=i===0?0:perimeters[shell]?.region
    assert(Number.isInteger(face)&&!assigned.has(face),id+' duplicate or missing face')
    assigned.add(face)
    let area2=0
    for(const j of (i?[shell,...holes]:holes)){
      assert(Number.isInteger(j)&&perimeters[j]&&!visited.has(j),id+' repeated or invalid walk reference')
      visited.add(j)
      const p=perimeters[j]
      assert.equal(p.region,face,id+' walk assigned to the wrong face')
      assert.equal(p.area2>0,j===shell,id+' wrong shell orientation')
      if(j!==shell){
        assert(!outerParts.has(p.part),id+' duplicate exterior for a component')
        outerParts.add(p.part)
      }
      area2+=p.area2
    }
    const area=i?sizes[face]:-sizes.slice(1).reduce((s,v)=>s+v,0)
    assert.equal(area2,area===0?0:2*area,id+' incorrect signed face area')
  }
  assert.equal(visited.size,walks.length,id+' unassigned walk')
  assert.equal(outerParts.size,count,id+' missing component exterior')
  return {vertices:points.length,edges:edges.length,walks:walks.length,faces:faces.length,
    components:count,bridges,boundedArea:sizes.slice(1).reduce((s,v)=>s+v,0)}
}
