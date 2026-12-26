// Independent grid oracle for orthogonal algebraic regions.
// The only dependency is node:assert. No CAD or clipping helper is used.
import assert from 'node:assert/strict'

const rules=['evenodd','nonzero']
const ops=['union','intersection','difference','xor']
const rect=(x,y,u,v)=>[[x,y,0],[u,y,0],[u,v,0],[x,v,0]]
const reverse=c=>c.slice().reverse()
const line=p=>p.map(([x,y])=>[x,y,0])
const move=(c,dx,dy)=>c.map(([x,y])=>[x+dx,y+dy,0])
const pairs=p=>p.map((v,i)=>[v,p[(i+1)%p.length]])

export function orthogonalRegionCases(){
  const square=rect(-3,-3,3,3),inner=rect(-2,-2,2,2),island=rect(-1,-1,1,1)
  const H=rect(-4,-1,4,1),V=rect(-1,-4,1,4)
  // Each walk implicitly closes. No two adjacent vertices coincide.
  const cross=line([[-3,-2],[2,-2],[2,2],[-2,2],[-2,-3],[3,-3],[3,3],[-3,3]])
  const eight=line([[0,0],[3,0],[3,3],[0,3],[0,0],[-3,0],[-3,-3],[0,-3]])
  const spur=line([[0,0],[3,0],[3,2],[4,2],[1,2],[3,2],[3,3],[0,3]])
  const fold=line([[-4,0],[4,0],[-1,0],[0,0]])
  const checker=[rect(-1,0,0,1),rect(0,-1,1,0),rect(0,1,1,2),rect(1,0,2,1)]
  const sets=[
    ['empty',[],[]],
    ['empty-left',[],[cross]],
    ['empty-right',[eight],[]],
    ['double-lap',[[...square,...square]],[V]],
    ['same-twice',[square,square],[H,inner]],
    ['opposite',[square,reverse(square)],[inner,inner]],
    ['collapse',[fold],[line([[0,-3],[0,3]])]],
    ['cross-cross',[cross],[move(reverse(cross),1,0)]],
    ['backtrack',[spur],[rect(1,2,4,3)]],
    ['common-span',[square],[rect(0,-3,4,3)]],
    ['common-seam',[square],[reverse(square)]],
    ['alternating',[square,reverse(inner),island],[V,H]],
    ['nested',[square,inner,island],[rect(0,-4,4,4)]],
    ['checker',checker,[]],
    ['multiway',[eight,reverse(eight),V],[eight,H]],
    ['touching-voids',[square],[rect(-2,-2,0,0),rect(0,0,2,2)]],
  ]
  let state=0x6b6a6431
  const rand=n=>{
    state^=state<<13;state^=state>>>17;state^=state<<5
    return (state>>>0)%n
  }
  function walk(){
    const p=[[rand(9)-4,rand(9)-4]]
    const count=4+rand(10)
    for(let step=0;step<count;step++){
      const point=p.at(-1).slice(),axis=rand(2)
      let q=rand(8)-4
      if(q>=point[axis])q++
      point[axis]=q
      p.push(point)
    }
    const [x,y]=p.at(-1),[a,b]=p[0]
    if(x===a&&y===b)p.pop()
    else if(x!==a&&y!==b)p.push(rand(2)?[a,y]:[x,b])
    return line(p)
  }
  for(let i=0;i<64;i++){
    const A=Array.from({length:1+rand(3)},walk)
    const B=Array.from({length:1+rand(3)},walk)
    if(i%4===0)A.push(reverse(A[0]))
    if(i%4===1)B.push(B[0])
    if(i%4===2)B.push(reverse(A[0]))
    sets.push(['walk-'+i,A,B])
  }
  const cases=[]
  for(const [family,A,B] of sets)for(const a of rules)for(const b of rules)for(const operation of ops){
    const id=[family,a,b,operation].join('-')
    const clone=r=>r.map(c=>c.map(v=>v.slice()))
    const operands=[{fillRule:a,contours:clone(A)},{fillRule:b,contours:clone(B)}]
    cases.push({id,family,request:{operation,operands}})
  }
  return cases
}

// Source truth at half-integer cell centres. The horizontal ray passes
// through no vertex and cannot overlap a horizontal edge.
function truth(request){
  const {operation,operands}=request
  assert(ops.includes(operation)&&operands.length===2)
  const rings=operands.flatMap(o=>o.contours)
  const axes=[0,...rings.flatMap(r=>r.flatMap(([x,y])=>[x,y]))]
  const low=Math.min(...axes)-1,high=Math.max(...axes)+1
  const tests=operands.map(({fillRule,contours})=>{
    assert(rules.includes(fillRule))
    const sides=[]
    for(const ring of contours){
      assert(ring.length>=2)
      for(const [[x,y,k],[u,v]] of pairs(ring)){
        assert(Number.isSafeInteger(x)&&Number.isSafeInteger(y)&&k===0)
        assert((x===u)!==(y===v),'not a nonzero orthogonal edge')
        if(x===u)sides.push([x,Math.min(y,v),Math.max(y,v),Math.sign(v-y)])
      }
    }
    return (i,j)=>{
      let winding=0
      for(const [x,y,v,sign] of sides)if(x>i&&y<=j&&j<v)winding+=sign
      return fillRule==='evenodd'?winding%2!==0:winding!==0
    }
  })
  const cells=new Set()
  for(let i=low;i<high;i++)for(let j=low;j<high;j++){
    const a=tests[0](i,j),b=tests[1](i,j)
    if(({union:a||b,intersection:a&&b,difference:a&&!b,xor:a!==b})[operation])cells.add([i,j].join())
  }
  const boundary=new Set(),starts=new Set(),junctions=new Set()
  for(let i=low;i<high;i++)for(let j=low;j<high;j++){
    if(!cells.has([i,j].join()))continue
    for(const [[x,y],[u,v]] of pairs(rect(i,j,i+1,j+1))){
      if(cells.has([i+v-y,j+x-u].join()))continue
      boundary.add([x,y,u,v].join())
      const key=[x,y].join()
      if(starts.has(key))junctions.add(key)
      starts.add(key)
    }
  }
  return {low,high,cells,boundary,junctions,rings}
}

// Compute 4-neighbour connected components, including the padded outside.
// At a corner contact, separate simple loops may touch and their number
// need not equal the number of foreground or background components.
function connected(cells,low,high){
  const seen=new Set(),sizes=[[],[]]
  for(let i=low;i<high;i++)for(let j=low;j<high;j++){
    const seed=[i,j].join()
    if(seen.has(seed))continue
    const filled=cells.has(seed)
    const queue=[[i,j]]
    seen.add(seed)
    for(let k=0;k<queue.length;k++){
      const [x,y]=queue[k]
      for(const [a,b] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){
        const key=[a,b].join()
        if(a<low||a>=high||b<low||b>=high||seen.has(key)||cells.has(key)!==filled)continue
        seen.add(key)
        queue.push([a,b])
      }
    }
    sizes[Number(filled)].push(queue.length)
  }
  return sizes.map(s=>s.sort((a,b)=>a-b))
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

function sourceVertices(ring){
  if(Array.isArray(ring))return ring
  assert.equal(ring.closed,true)
  return ring.vertices.map(({point:[x,y,z],bulge=0})=>{
    assert.equal(z,0)
    return [x,y,bulge]
  })
}

export function checkOrthogonalRegion(row,graph){
  const {request,id}=row
  const {low,high,cells,boundary,junctions,rings}=truth(request)
  assert.equal(graph.schema,'kjdraw.algebraic-region.v1',id)
  assert.equal(graph.operation,request.operation,id)
  assert.deepEqual(graph.operands,request.operands.map(o=>({fillRule:o.fillRule,count:o.contours.length})),id)
  assert.deepEqual(graph.sources.map(sourceVertices),rings,id)
  assert(Number.isInteger(graph.exponent)&&Math.abs(graph.exponent)<=16384)
  const points=graph.points.map(p=>integral(p,graph.exponent))
  assert.equal(new Set(points.map(p=>p.join())).size,points.length,id+' duplicate point')
  const edges=graph.edges,used=new Set(),ends=new Set(),remaining=new Set(boundary)
  assert.equal(graph.holes.length,graph.loops.length,id)
  const vertical=new Map()
  let twiceArea=0
  for(const [n,loop] of graph.loops.entries()){
    assert(loop.length>=4,id+' short orthogonal loop')
    const visits=new Set()
    let area=0
    for(const [j,i] of loop.entries()){
      assert(Number.isInteger(i)&&edges[i]&&!used.has(i),id+' bad edge index')
      used.add(i)
      const {from,to,ring,index,reverse}=edges[i]
      assert.equal(to,edges[loop[(j+1)%loop.length]].from,id+' open walk')
      assert(Number.isInteger(from)&&Number.isInteger(to)&&points[from]&&points[to]&&from!==to)
      ends.add(from)
      assert(Number.isInteger(ring)&&rings[ring]&&Number.isInteger(index)&&rings[ring][index])
      assert.equal(typeof reverse,'boolean')
      const src=rings[ring]
      const [a,b]=src[index],[c,d]=src[(index+1)%src.length]
      const [x,y]=points[from],[u,v]=points[to]
      for(const [p,q] of [[x,y],[u,v]]){
        assert(Math.min(a,c)<=p&&p<=Math.max(a,c)&&Math.min(b,d)<=q&&q<=Math.max(b,d),
          id+' edge outside its source')
      }
      assert.equal(reverse,(c-a)*(u-x)+(d-b)*(v-y)<0,id+' wrong direction flag')
      area+=x*v-y*u
      const dx=Math.sign(u-x),dy=Math.sign(v-y)
      for(let p=x,q=y;p!==u||q!==v;p+=dx,q+=dy){
        const key=[p,q].join()
        assert(!visits.has(key),id+' self-touching walk at '+key)
        visits.add(key)
        const unit=[p,q,p+dx,q+dy].join()
        assert(remaining.delete(unit),id+' unexpected directed side '+unit)
        if(dy)vertical.set([p,Math.min(q,q+dy)].join(),dy)
      }
    }
    assert(area!==0,id+' empty loop')
    assert.equal(graph.holes[n],area<0,id+' wrong winding')
    twiceArea+=area
  }
  assert.equal(used.size,edges.length,id+' unused edge')
  assert.equal(ends.size,points.length,id+' unused point')
  assert.equal(remaining.size,0,id+' missing side '+remaining.values().next().value)
  assert.equal(twiceArea,2*cells.size,id+' area')
  // Integrate the output in the opposite direction from the source ray.
  const observed=new Set()
  for(let j=low;j<high;j++){
    let winding=0
    for(let i=low;i<high;i++){
      const key=[i,j].join()
      winding-=vertical.get(key)??0
      assert(winding===0||winding===1,id+' non-unit winding')
      if(winding)observed.add(key)
    }
    assert.equal(winding,0,id+' nonzero exterior winding')
  }
  assert.deepEqual(observed,cells,id+' cell occupancy')
  const sizes=connected(observed,low,high)
  assert.deepEqual(sizes,connected(cells,low,high),id+' connectivity')
  const components=sizes[1].length,boundedVoids=sizes[0].length-1
  const holes=graph.holes.filter(Boolean).length,exteriors=graph.loops.length-holes
  if(!junctions.size){
    assert.equal(components,exteriors,id+' exterior count')
    assert.equal(boundedVoids,holes,id+' hole count')
  }
  return {area:cells.size,perimeter:boundary.size,components,boundedVoids,
    exteriors,holes,junctions:junctions.size}
}
