// Closed-form oracle for the orthogonal pair in algebraic-stress-cases.
// O(n*m) expected time and memory, linear in the emitted graph. No clipping.
import assert from 'node:assert/strict'

const frames=[[1,0,0,1],[1,0,0,-1],[3,4,99000000,1],[5,-12,-181000000,-1]]
const key=([x,y])=>x+','+y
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

// A scalar requests two regular combs. A pair specifies independent,
// irregular tooth counts before the frame rotates and swaps the inputs.
function profile(size){
  const uneven=Array.isArray(size)
  const ns=uneven?size:[size,size]
  assert.ok(ns.length===2&&ns.every(n=>Number.isInteger(n)&&n>=2&&n<=128))
  const sides=ns.map((n,k)=>{
    if(!uneven)return Array.from({length:n},(_,j)=>{
      const x=6*j-3*(n-1)
      return [x-1,x+1]
    }).flat()
    // The gap sequence is asymmetric. A sign error when rotating the
    // cutting intervals cannot be hidden by a reflection of the profile.
    let x=0
    const bars=[]
    for(let j=0;j<n;j++){
      const width=2+2*((j+2*k)%3)
      bars.push(x,x+width)
      x+=width+3+(j*5+k)%7
    }
    const shift=Math.floor(bars.at(-1)/2)+k+1
    return bars.map(t=>t-shift)
  })
  const L=uneven?Math.max(...sides.flat().map(Math.abs))+8:3*ns[0]+2
  const rings=sides.map(cuts=>{
    const p=[[-L,-L-8,0],[L,-L-8,0],[L,-L-4,0]]
    for(let j=cuts.length/2-1;j>=0;j--){
      const left=cuts[2*j],right=cuts[2*j+1]
      p.push([right,-L-4,0],[right,L,j%2?1:-1],[left,L,0],[left,-L-4,0])
    }
    p.push([-L,-L-4,0])
    return p
  })
  return {ns,L,sides,rings}
}

const reverse=p=>p.map((_,i)=>{
  const j=p.length-1-i
  return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
})

// Same requests and IDs as algebraic-stress-cases for 35, 46 and 54.
// In this suite a refusal is never an expected success.
export function* denseCombCases(sizes=[54,72,96,[17,23],[53,71],[91,67]]){
  for(const size of sizes){
    const {rings,ns}=profile(size)
    const cells=ns[0]*ns[1]
    const name=Array.isArray(size)?'irregular-combs-'+ns.join('x'):
      size===54?'subdivision-limit':size===46?'oversize':
      size===35?'dense-cross-combs':'cross-combs-'+size
    for(const [i,[u,v,o,s]] of frames.entries()){
      const pair=rings.map((p,j)=>{
        const q=p.map(([a,b,k])=>{
          const [x,y]=j?[-b,a]:[a,b]
          return [o+(u*x-v*y),-o+s*(v*x+u*y),s*k]
        })
        const start=(7*i+3*j)%q.length
        const raw=q.slice(start).concat(q.slice(0,start))
        return i&(1<<j)?reverse(raw):raw
      })
      if(i>=2)pair.reverse()
      for(const operation of ['intersection','difference','union']){
        const expected=operation==='intersection'?[cells,0]:
          operation==='difference'?[cells+1,0]:[1,cells-1]
        yield {id:[name,i,operation].join('/'),kind:'simple',suite:'dense',expected,
          request:{operation,contours:pair,tolerance:1e-7}}
      }
    }
  }
}

function boundary(row,size) {
  const {operation,contours}=row.request
  const frame=Number(row.id.split('/').at(-2))
  assert.ok(Number.isInteger(frame)&&frame>=0&&frame<4)
  const [u,v,o,s]=frames[frame]
  const rotated=ring=>(frame>=2)!==(ring===1)
  const counts=contours.map(p=>p.length/4-1)
  const ns=frame>=2?counts.slice().reverse():counts
  const irregular=row.id.startsWith('irregular-combs-')||ns[0]!==ns[1]
  const spec=profile(size??(irregular?ns:ns[0]))
  assert.deepEqual(ns,spec.ns)
  const {L,rings,sides}=spec
  const world=(ring,x,y)=>{
    if(rotated(ring))[x,y]=[-y,x]
    return [o+u*x-v*y,-o+s*(v*x+u*y)]
  }
  // Require the exact ordered teeth, tips and source bulges. Permit
  // arbitrary cyclic starts and either traversal direction.
  let arcCount=0
  const edges=new Map()
  assert.equal(contours.length,2)
  for(const [ring,p] of contours.entries()){
    const canonical=rings[Number(rotated(ring))]
    // In the rotated comb's own coordinates the other comb cuts y'=-x.
    const levels=rotated(ring)?sides[0].map(x=>-x).reverse():sides[1]
    const m=canonical.length
    assert.equal(p.length,m)
    const same=(q,j)=>key(q)===key(world(ring,...canonical[j]))
    const start=canonical.findIndex((_,j)=>same(p[0],j))
    assert.ok(start>=0)
    const dir=same(p[1],(start+1)%m)?1:-1
    const subtract=operation==='difference'&&ring===1
    const reverse=(s*dir<0)!==subtract
    for(let index=0;index<m;index++){
      const at=(start+dir*index+m)%m, next=(at+dir+m)%m
      const [x,y]=canonical[at], [a,b]=canonical[next]
      const k=s*dir*canonical[dir>0?at:next][2]
      assert.ok(same(p[index],at)&&p[index].length===3&&p[index][2]===k,'not a canonical comb')
      // The other ring crosses only long sides. In local coordinates
      // each consecutive pair of levels bounds an interior interval.
      // Caps are outside the last bar even when they curve inward.
      const path=[[x,y]]
      if(x===a&&Math.abs(y-b)===2*L+4){
        const cuts=y<b?levels:levels.slice().reverse()
        for(const z of cuts)path.push([x,z])
      }
      path.push([a,b])
      for(let j=1;j<path.length;j++){
        const inside=j%2===0
        if(inside!==(operation==='intersection'||subtract))continue
        const from=key(world(ring,...path[reverse?j:j-1]))
        const to=key(world(ring,...path[reverse?j-1:j]))
        assert.ok(!edges.has(from),'ambiguous expected successor')
        edges.set(from,{to,ring,index,reverse})
        if(k)arcCount++
      }
    }
  }
  return {edges,arcCount,counts}
}

export function checkDenseComb(row,g,size){
  const {request}=row, {operation,contours}=request
  assert.ok(['intersection','difference','union'].includes(operation))
  assert.equal(g.schema,'kjdraw.algebraic-boundary.v1')
  assert.equal(g.operation,operation)
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  assert.equal(g.sources.length,2)
  for(const [i,src] of g.sources.entries()){
    assert.ok(src.closed===true&&src.vertices.length===contours[i].length)
    for(const [j,z] of src.vertices.entries()){
      const [x,y,k]=contours[i][j]
      assert.ok(z.point.length===3&&z.point[0]===x&&z.point[1]===y&&z.point[2]===0&&z.bulge===k)
    }
  }
  const {edges,arcCount,counts:[n,m]}=boundary(row,size)
  const inside=operation==='intersection', subtract=operation==='difference'
  const cells=n*m, crossings=4*cells
  const vertices=crossings+(inside?0:4*n+4)+(inside||subtract?0:4*m+4)
  assert.equal(edges.size,vertices)
  assert.equal(g.points.length,vertices)
  assert.equal(g.edges.length,vertices)
  assert.equal(arcCount,inside?0:subtract?n:n+m)
  const points=Array.from(g.points,p=>exactPoint(p,g.exponent))
  const keys=points.map(key)
  assert.equal(new Set(keys).size,vertices)
  for(const e of g.edges){
    assert.ok([e.from,e.to].every(j=>Number.isInteger(j)&&j>=0&&j<vertices))
    const a=edges.get(keys[e.from])
    assert.ok(a&&a.to===keys[e.to]&&a.ring===e.ring&&a.index===e.index&&a.reverse===e.reverse,
      'unexpected, repeated or misattributed directed edge')
    edges.delete(keys[e.from])
  }
  assert.equal(edges.size,0)
  assert.equal(g.holes.length,g.loops.length)
  const seen=new Set()
  for(const [i,loop] of g.loops.entries()){
    assert.ok(Array.isArray(loop)&&loop.length>=3)
    let area2=0n, allowance=0n
    for(const [j,id] of loop.entries()){
      assert.ok(Number.isInteger(id)&&id>=0&&id<vertices&&!seen.has(id))
      seen.add(id)
      const e=g.edges[id]
      assert.equal(e.to,g.edges[loop[(j+1)%loop.length]].from,'open cycle')
      const [x,y]=points[e.from].map(BigInt), [a,b]=points[e.to].map(BigInt)
      area2+=x*b-y*a
      // Twice the semicircle correction is pi/4 times chord length squared.
      if(contours[e.ring][e.index][2])allowance+=(x-a)**2n+(y-b)**2n
    }
    assert.ok((area2<0n?-area2:area2)>allowance,'inconclusive winding')
    assert.equal(g.holes[i],area2<0n,'hole flag')
  }
  assert.equal(seen.size,vertices)
  // n*m disconnected overlap rectangles. Subtraction leaves m detached
  // pieces per tooth plus one base. Union is connected with chi=2-n*m.
  const holes=g.holes.filter(Boolean).length, exteriors=g.loops.length-holes
  assert.deepEqual([exteriors,holes],inside?[cells,0]:subtract?[cells+1,0]:[1,cells-1])
  return {crossings,points:vertices,edges:vertices,arcs:arcCount,exteriors,holes}
}
