import assert from 'node:assert/strict'
import {test} from 'node:test'
import {polygonImage} from './algebraic-audit-sweep-polygon.mjs'

const bits=new DataView(new ArrayBuffer(8))
const lo=Number.MIN_VALUE,hi=Number.MAX_VALUE

// Exact signed multiples of 2^-1074, including subnormals.
function ticks(x) {
  assert.ok(Number.isFinite(x))
  bits.setFloat64(0,Math.abs(x))
  const e=bits.getUint16(0)>>4,m=bits.getBigUint64(0)&((1n<<52n)-1n)
  const n=e?((1n<<52n)+m)<<BigInt(e-1):m
  return x<0?-n:n
}

function neighbor(x,dir) {
  if (!x) return dir*lo
  bits.setFloat64(0,x)
  bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(dir*Math.sign(x)))
  return bits.getFloat64(0)
}

const cross=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v
const half=([x,y])=>Number(y<0n || y===0n && x<0n)

function inspect(graph,path,{points,bulges},sense) {
  assert.equal(points.length,5)
  assert.equal(bulges.length,5)
  const xy=Array.from(points,p=>{
    assert.equal(p.length,2)
    return Array.from(p,ticks)
  })
  const arcs=path.map(h=>{
    const i=h>>1,{from,to}=graph.edges[i]
    const [a,b]=h%2?[to,from]:[from,to]
    const [x,y]=xy[a],[u,v]=xy[b],dx=u-x,dy=v-y
    assert.ok(dx || dy,'collapsed chord')
    let k=bulges[i]
    assert.ok(Number.isFinite(k) && k!==0)
    if (h%2) k=-k
    // Write k=p/q exactly. The tangent directions are the chord
    // rotated by -/+2 atan(k). Keep the center homogeneous.
    let q=1n
    while (!Number.isInteger(k)) {
      k*=2
      q*=2n
    }
    const p=BigInt(k),c=q*q-p*p,s=2n*p*q
    return {x,y,sign:Math.sign(k),w:2n*s,cx:s*(x+u)-c*dy,cy:s*(y+v)+c*dx,
      start:[c*dx+s*dy,c*dy-s*dx],end:[c*dx-s*dy,c*dy+s*dx]}
  })
  const {cx,cy,w}=arcs[0]
  const rays=arcs.map(({x,y})=>[w*x-cx,BigInt(sense)*(w*y-cy)])
  const rr=dot(rays[0],rays[0])
  // Reflect CW walks, then count crossings of the polar angle cut.
  // Equal rays are forbidden. A locally smooth walk can wind twice.
  let wraps=0,distinct=true
  for (const [i,a] of rays.entries()) {
    const b=rays[(i+1)%5]
    if (half(a)===half(b)) {
      const det=cross(a,b)
      if (det===0n) distinct=false
      if (det<0n) wraps++
    } else if (half(a)>half(b)) wraps++
  }
  return {
    directed:arcs.every(a=>a.sign===sense),
    centered:arcs.every(a=>a.cx*w===cx*a.w && a.cy*w===cy*a.w),
    circular:rr>0n && rays.every(r=>dot(r,r)===rr),
    smooth:arcs.every(({end},i)=>{
      const start=arcs[(i+1)%5].start
      return cross(end,start)===0n && dot(end,start)>0n
    }),
    ordered:distinct && wraps===1
  }
}

const exact={directed:true,centered:true,circular:true,smooth:true,ordered:true}
const reverse=path=>path.toReversed().map(h=>h^1)

// Vertex ids, edge ids, storage directions and traversal are independent.
function ring(mask=0,sense=1) {
  const ids=[3,0,4,2,1],edges=[],points=[],bulges=[]
  const path=[2,4,1,0,3].map((i,j)=>{
    const from=ids[j],to=ids[(j+1)%5],flip=(mask>>i)&1
    edges[i]=flip?{from:to,to:from}:{from,to}
    const angle=2*Math.PI*j/5
    points[from]=[Math.cos(angle),sense*Math.sin(angle)]
    bulges[i]=(flip?-sense:sense)*Math.tan(Math.PI/10)
    return 2*i+flip
  })
  return {graph:{points:ids,edges},base:{points,bulges},path}
}

function check(graph,base,path,sense) {
  const image=polygonImage(graph,base,path)
  assert.ok(image,'missing five-arc construction')
  assert.deepEqual(inspect(graph,path,image,sense),exact)
  return image
}

test('five arcs close exactly in both senses from every start and storage direction',()=>{
  for (let mask=0;mask<32;mask++) for (const sense of [1,-1]) {
    const {graph,base,path}=ring(mask,sense)
    for (let j=0;j<5;j++) {
      const walk=path.slice(j).concat(path.slice(0,j))
      check(graph,base,walk,sense)
      check(graph,base,reverse(walk),-sense)
    }
  }
})

test('mixed turns, reversed half-edges and lines cannot masquerade as a smooth ring',()=>{
  for (let mask=0;mask<32;mask++) {
    const {graph,base,path}=ring(mask)
    for (const walk of [path,reverse(path)]) {
      for (const [j,h] of walk.entries()) {
        assert.equal(polygonImage(graph,base,walk.with(j,h^1)),null)
        const i=h>>1
        for (const k of [0,-0,-base.bulges[i]])
          assert.equal(polygonImage(graph,{...base,bulges:base.bulges.with(i,k)},walk),null)
      }
      if (mask && mask!==31)
        assert.equal(polygonImage(graph,{...base,bulges:base.bulges.map(Math.abs)},walk),null)
    }
  }
})

test('source direction and reversed uses disambiguate underflowed bulges',()=>{
  const {graph,base,path}=ring(13)
  graph.sources=[]
  graph.edges.forEach((edge,i)=>{
    const source=(i+2)%5,reverse=i%2===0
    const sign=Math.sign(base.bulges[i])*(reverse?-1:1)
    edge.uses=[{source,reverse}]
    graph.sources[source]=i%2?{clockwise:sign<0}:{bulge:sign*lo}
  })
  base.bulges=[0,-0,0,-0,0]
  check(graph,base,path,1)
  check(graph,base,reverse(path),-1)
  for (const edge of graph.edges) {
    const use=edge.uses[0]
    use.reverse=!use.reverse
    assert.equal(polygonImage(graph,base,path),null)
    use.reverse=!use.reverse
  }
  graph.sources[2]={bulge:0}
  assert.equal(polygonImage(graph,base,path),null)
})

test('coincident, subnormal and near-overflow baselines still yield a finite exact circle',()=>{
  const {graph,base,path}=ring(21,-1)
  const bulges=base.bulges.map((k,i)=>Math.sign(k)*[hi,lo,1,2**-1022,2**970][i])
  for (const points of [
    base.points.map(()=>[0,0]),base.points.map(()=>[hi,-hi]),
    ...[lo,2**-1022,2**1023].map(scale=>base.points.map(p=>p.map(x=>x*scale))),
    [[hi,hi],[-hi,hi],[lo,-lo],[-hi,-hi],[hi,-hi]],
    [[hi,lo],[neighbor(hi,-1),-lo],[0,hi],[-lo,2**-1022],[lo,-hi]]
  ]) {
    check(graph,{points,bulges},path,-1)
    check(graph,{points,bulges},reverse(path),1)
  }
})

test('both binary64 neighbors of every coordinate and bulge break the exact certificate',()=>{
  const {graph,base,path}=ring(10)
  const image=check(graph,base,path,1)
  function reject(changed) {
    const result=inspect(graph,path,changed,1)
    assert.equal(result.centered,false)
    assert.equal(result.smooth,false)
  }
  for (const dir of [-1,1]) for (let i=0;i<5;i++) {
    const {points,bulges}=image
    const k=neighbor(bulges[i],dir)
    reject({points,bulges:bulges.with(i,k)})
    for (let d=0;d<2;d++) {
      const p=points[i].with(d,neighbor(points[i][d],dir))
      reject({points:points.with(i,p),bulges})
    }
  }
})

test('a double winding passes local checks and a complementary arc reverses its tangents',()=>{
  // Five distinct integer points of radius 1221025 about the origin.
  const points=[[1221025,0],[1073057,582624],[113953,1215696],
    [-591583,-1068144],[-341887,1172184]]
  const graph={edges:points.map((_,from)=>({from,to:(from+1)%5}))}
  const path=[0,2,4,6,8],bulges=[1/8,1/4,13/16,3/2,2]
  for (const [walk,sense] of [[path,1],[reverse(path),-1]]) {
    const twice=inspect(graph,walk,{points,bulges},sense)
    assert.deepEqual(twice,{...exact,ordered:false})
    // Replacing k by -1/k preserves the center and tangent lines.
    const bad=inspect(graph,walk,{points,bulges:bulges.with(4,-1/2)},sense)
    assert.deepEqual(bad,{...twice,directed:false,smooth:false})
  }
})

test('only a complete simple cycle with a template and finite data is eligible',()=>{
  for (const n of [3,4,6,8,10]) {
    const vertices=Array.from({length:n},(_,i)=>i)
    const edges=vertices.map(from=>({from,to:(from+1)%n}))
    const points=vertices.map(i=>[Math.cos(2*Math.PI*i/n),Math.sin(2*Math.PI*i/n)])
    const bulges=vertices.map(()=>Math.tan(Math.PI/(2*n)))
    assert.equal(polygonImage({points:vertices,edges},{points,bulges},vertices.map(i=>2*i)),null)
  }
  const {graph,base,path}=ring()
  for (const walk of [null,path.slice(1),[...path,0],path.toReversed(),path.with(0,path[1])])
    assert.equal(polygonImage(graph,base,walk),null)
  for (const h of [-1,10,2**32+path[0],0.5,NaN])
    assert.equal(polygonImage(graph,base,path.with(0,h)),null)
  for (const key of ['edges','points'])
    assert.equal(polygonImage({...graph,[key]:[...graph[key],graph[key][0]]},base,path),null)
  for (const key of ['bulges','points'])
    assert.equal(polygonImage(graph,{...base,[key]:base[key].slice(1)},path),null)
  for (const bad of [Infinity,-Infinity,NaN]) {
    assert.equal(polygonImage(graph,{...base,points:base.points.with(2,[0,bad])},path),null)
    assert.equal(polygonImage(graph,{...base,bulges:base.bulges.with(3,bad)},path),null)
  }
  // All five starts are still distinct, but a single join is broken.
  for (const [i,edge] of graph.edges.entries()) {
    const broken=graph.edges.with(i,{...edge,to:(edge.to+1)%5})
    assert.equal(polygonImage({...graph,edges:broken},base,path),null)
  }
  // Preserve all incidences but identify two nonconsecutive vertices.
  const id=v=>v===4?3:v
  const edges=graph.edges.map(({from,to})=>({from:id(from),to:id(to)}))
  assert.equal(polygonImage({...graph,edges},base,path),null)
})
