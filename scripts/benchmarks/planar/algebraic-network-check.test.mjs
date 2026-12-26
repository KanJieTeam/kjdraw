import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkNetwork} from './algebraic-network-check.mjs'

function graph(raw,points,edges,walks,faces) {
  return {schema:'kjdraw.algebraic-network.v1',exponent:0,
    sources:raw.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge})),
    points:points.map(([x,y])=>({x:String(x),y:String(y),u:'0',v:'0',r:'0',w:'1'})),
    edges:edges.map(([from,to,...uses])=>({from,to,uses:uses.map(i=>({source:Math.abs(i)-1,reverse:i<0}))})),
    walks,faces:faces.map(([shell,...holes])=>({shell,holes}))}
}

test('a point crossing with all four loose ends is one left-face walk',()=>{
  const raw=[[-2,0,0,2,0],[0,-2,0,0,2]]
  const g=graph(raw,[[-2,0],[0,0],[2,0],[0,-2],[0,2]],[[0,1,1],[1,2,1],[3,1,2],[1,4,2]],
    [[0,6,7,2,3,5,4,1]],[[null,0]])
  assert.equal(checkNetwork(raw,g).components,1)
  const unsplit=graph(raw,[[-2,0],[2,0],[0,-2],[0,2]],[[0,1,1],[2,3,2]],[[0,1],[2,3]],[[null,0,1]])
  assert.throws(()=>checkNetwork(raw,unsplit),/missing contact/)
  g.walks[0]=[0,5,4,2,3,6,7,1]
  assert.throws(()=>checkNetwork(raw,g),/invalid left turn/)
})

test('overlap combines opposite uses and requires both original partitions',()=>{
  const raw=[[0,0,0,3,0],[2,0,0,1,0]]
  const g=graph(raw,[[0,0],[1,0],[2,0],[3,0]],[[0,1,1],[1,2,1,-2],[2,3,1]],
    [[0,2,4,5,3,1]],[[null,0]])
  checkNetwork(raw,g)
  g.edges[1].uses[1].reverse=false
  assert.throws(()=>checkNetwork(raw,g),/atomic interval/)
  g.edges[1].uses.pop()
  assert.throws(()=>checkNetwork(raw,g),/incomplete source/)
  g.edges.push({from:2,to:1,uses:[{source:1,reverse:false}]})
  assert.throws(()=>checkNetwork(raw,g),/unmerged/)
})

test('nested circles and a free tree belong to their actual enclosing faces',()=>{
  const raw=[[5,0,1,-5,0],[-5,0,1,5,0],[3,0,1,-3,0],[-3,0,1,3,0],[0,-1,0,0,1]]
  const g=graph(raw,[[5,0],[-5,0],[3,0],[-3,0],[0,-1],[0,1]],
    [[0,1,1],[1,0,2],[2,3,3],[3,2,4],[4,5,5]],[[0,2],[1,3],[4,6],[5,7],[8,9]],
    [[null,1],[0,3],[2,4]])
  assert.equal(checkNetwork(raw,g).components,3)
  g.faces[1].holes.push(g.faces[2].holes.pop())
  assert.throws(()=>checkNetwork(raw,g),/face ownership/)
})

test('curvature resolves identical tangent directions on externally tangent disks',()=>{
  const raw=[[0,0,1,-2,0],[-2,0,1,0,0],[2,0,1,0,0],[0,0,1,2,0]]
  const g=graph(raw,[[0,0],[-2,0],[2,0]],[[0,1,1],[1,0,2],[2,0,3],[0,2,4]],
    [[0,2],[4,6],[1,5,7,3]],[[null,2],[0],[1]])
  checkNetwork(raw,g)
  g.faces[0].holes=[0]
  g.faces[1].shell=2
  assert.throws(()=>checkNetwork(raw,g),/face ownership|shell or hole/)
})

test('a bridge can be walked twice between two bounded disks',()=>{
  const raw=[[0,0,1,-2,0],[-2,0,1,0,0],[4,0,1,2,0],[2,0,1,4,0],[0,0,0,2,0]]
  const g=graph(raw,[[0,0],[-2,0],[4,0],[2,0]],[[0,1,1],[1,0,2],[2,3,3],[3,2,4],[0,3,5]],
    [[0,2],[4,6],[1,8,5,7,9,3]],[[null,2],[0],[1]])
  checkNetwork(raw,g)
  g.faces.pop()
  assert.throws(()=>checkNetwork(raw,g),/Euler/)
})

test('empty arrangement and reversed major arc copies',()=>{
  checkNetwork([],graph([],[],[],[],[[null]]))
  const raw=[[-1,0,2,1,0],[1,0,-2,-1,0]]
  const g=graph(raw,[[-1,0],[1,0]],[[1,0,-1,2]],[[0,1]],[[null,0]])
  checkNetwork(raw,g)
  g.points[1].x='2'
  assert.throws(()=>checkNetwork(raw,g),/unexpected vertex/)
})

test('an open arc and line meet twice at distinct irrational abscissae',()=>{
  const raw=[[-2,0,-1,2,0],[-2,1,0,2,1]]
  const g=graph(raw,[[-2,0],[0,1],[0,1],[2,0],[-2,1],[2,1]],
    [[0,1,1],[1,2,1],[2,3,1],[4,1,2],[1,2,2],[2,5,2]],
    [[8,3],[0,7,6,2,10,11,4,5,9,1]],[[null,1],[0]])
  Object.assign(g.points[1],{u:'-1',r:'3'})
  Object.assign(g.points[2],{u:'1',r:'3'})
  checkNetwork(raw,g)
  g.points[2].r='2'
  assert.throws(()=>checkNetwork(raw,g),/unexpected vertex/)
})

test('internally tangent disks require a pinched boundary walk',()=>{
  const raw=[[3,0,1,-3,0],[-3,0,1,3,0],[3,0,1,1,0],[1,0,1,3,0]]
  const g=graph(raw,[[3,0],[-3,0],[1,0]],[[0,1,1],[1,0,2],[0,2,3],[2,0,4]],
    [[1,3],[0,2,7,5],[4,6]],[[null,0],[1],[2]])
  checkNetwork(raw,g)
  g.walks[1]=[0,2,5,7]
  assert.throws(()=>checkNetwork(raw,g),/invalid left turn/)
})

test('a full circle has two distinct half IDs at sub-ULP radius, in both orientations',()=>{
  for (const clockwise of [false,true]) {
    const raw=[{center:[1e9,0,0],radius:2**-30,clockwise}]
    const x=1000000000n<<30n
    const g=graph([],[[x-1n,0],[x+1n,0]],[[0,1,1],[1,0,1]],[[0,2],[1,3]],[[null,1],[0]])
    g.exponent=-30
    g.sources=structuredClone(raw)
    for (const [i,e] of g.edges.entries()) {
      e.uses[0].half=clockwise?1-i:i
      e.uses[0].reverse=clockwise
    }
    checkNetwork(raw,g)
    const swapped=structuredClone(g)
    for (const e of swapped.edges) e.uses[0].half=1-e.uses[0].half
    assert.throws(()=>checkNetwork(raw,swapped),/atomic interval/)
    for (const e of swapped.edges) e.uses[0].reverse=!e.uses[0].reverse
    assert.throws(()=>checkNetwork(raw,swapped),/face ownership|shell or hole/)
    const missing=structuredClone(g)
    delete missing.edges[0].uses[0].half
    assert.throws(()=>checkNetwork(raw,missing),/invalid half/)
    const malformed=structuredClone(g)
    malformed.edges[0].uses[0].half=2
    assert.throws(()=>checkNetwork(raw,malformed),/invalid index/)
    g.sources[0].radius=2**-29
    assert.throws(()=>checkNetwork(raw,g),/source mismatch/)
  }
})

test('multiple native circles and an explicit arc share edges but not use IDs',()=>{
  const raw=[{center:[0,0,0],radius:2,clockwise:false},
    {center:[0,0,0],radius:2,clockwise:true},[-2,0,1,2,0]]
  const g=graph([raw[2]],[[-2,0],[2,0]],[[0,1,1,-2,3],[1,0,1,-2]],[[0,2],[1,3]],[[null,1],[0]])
  g.sources.unshift(...structuredClone(raw.slice(0,2)))
  for (const [i,e] of g.edges.entries()) {
    e.uses[0].half=i
    e.uses[1].half=1-i
  }
  checkNetwork(raw,g)
  g.edges[0].uses[2].half=0
  assert.throws(()=>checkNetwork(raw,g),/invalid half/)
  delete g.edges[0].uses[2].half
  g.edges[0].uses[1].reverse=false
  assert.throws(()=>checkNetwork(raw,g),/atomic interval/)
})

const arc=(startAngle,endAngle,clockwise=false)=>({
  center:[0,0,0],radius:1,startAngle,endAngle,clockwise,
})
function path(a,points,halves,startExact=true,endExact=true,bits=96) {
  const ids=halves.map((_,i)=>i*2)
  const g=graph([],[],halves.map((_,i)=>[i,i+1,1]),[[...ids,...ids.reverse().map(i=>i+1)]],[[null,0]])
  g.sources=[structuredClone(a)]
  g.points=points.map(([x,y,u=0,v=0,r=0,w=1])=>({
    x:String(x),y:String(y),u:String(u),v:String(v),r:String(r),w:String(w),
  }))
  halves.forEach((half,i)=>{g.edges[i].uses[0].half=half})
  g.angleBounds=[{source:0,start:0,end:points.length-1,startExact,endExact,bits}]
  return g
}

test('exact octants and the wrap seam are checked as trimmed intervals',()=>{
  const a=arc(-Math.PI/4,Math.PI/4)
  const g=path(a,[[0,0,1,-1,2,2],[1,0],[0,0,1,1,2,2]],[0,1])
  checkNetwork([a],g)
  g.angleBounds[0].startExact=false
  assert.throws(()=>checkNetwork([a],g),/endpoint exactness/)
  g.angleBounds[0].startExact=true
  g.edges[0].uses[0].half=1
  assert.throws(()=>checkNetwork([a],g),/atomic interval/)
  g.edges[0].uses[0].half=0
  g.points[2].r='3'
  assert.throws(()=>checkNetwork([a],g),/octant endpoint/)
})

test('major sweep traverses two separated intervals of one supporting half',()=>{
  const a=arc(Math.PI/2,Math.PI/4)
  const g=path(a,[[0,1],[-1,0],[1,0],[0,0,1,1,2,2]],[1,0,1])
  checkNetwork([a],g)
  g.edges.push({from:3,to:0,uses:[{source:0,reverse:false,half:1}]})
  assert.throws(()=>checkNetwork([a],g),/arc endpoints/)
})

test('a trimmed quarter has no contact with the unused extension of the support',()=>{
  const a=arc(2*Math.PI,-Math.PI/2,true)
  const seg=[-2,0,0,-0.5,0]
  const g=graph([seg],[[1,0],[0,-1],[-2,0],[-1,0]],[[0,1,1],[2,3,2]],
    [[0,1],[2,3]],[[null,0,1]])
  g.sources.unshift(a)
  g.points[3].w='2'
  g.edges[0].uses[0].half=1
  g.angleBounds=[{source:0,start:0,end:1,startExact:true,endExact:true,bits:96}]
  checkNetwork([a,seg],g)
  g.angleBounds[0].end=3
  assert.throws(()=>checkNetwork([a,seg],g),/endpoint ids/)
})

test('ordinary rational proxy must satisfy both coordinate bounds on the circle',()=>{
  const a=arc(0,1)
  // floor(2^120 * tan(pi / binary64(2*pi))), evaluated in 100-digit decimal.
  const p=726160563667371056459349423952176607n, q=1n<<120n
  const onCircle=t=>[q*q-t*t,2n*t*q,0,0,0,q*q+t*t]
  const sample=t=>path(a,[[1,0],onCircle(t)],[1],true,false)
  const valid=sample(p)
  checkNetwork([a],valid)
  const wrong=sample(p+(1n<<33n))
  assert.throws(()=>checkNetwork([a],wrong),/angular proxy error/)
  valid.angleBounds[0].bits=192
  assert.throws(()=>checkNetwork([a],valid),/angular proxy error/)
  valid.angleBounds[0].bits=101
  assert.throws(()=>checkNetwork([a],valid),/invalid angle bound/)
})

test('a minimum subnormal angle is not interchangeable with the horizontal seam',()=>{
  const a=arc(0,Number.MIN_VALUE)
  const q=1n<<1075n
  const g=path(a,[[1,0],[q*q-1n,2n*q,0,0,0,q*q+1n]],[1],true,false,768)
  checkNetwork([a],g)
  g.points[1]=structuredClone(g.points[0])
  assert.throws(()=>checkNetwork([a],g),/trimmed arc interval/)
})

test('a coordinate-valid rational proxy cannot move an endpoint across a nearby line',()=>{
  const a=arc(0,2**-120), q=1n<<125n
  const g=path(a,[[1,0],[q*q-1n,2n*q,0,0,0,q*q+1n]],[1],true,false)
  checkNetwork([a],g)
  const h=1n<<121n, line=[0,2**-121,0,2,2**-121]
  const segment=graph([line],[],[],[],[])
  g.sources.push(segment.sources[0])
  for (const x of [0n,2n*h]) g.points.push({x:String(x),y:'1',u:'0',v:'0',r:'0',w:String(h)})
  g.edges.push({from:2,to:3,uses:[{source:1,reverse:false}]})
  g.walks.push([2,3])
  g.faces[0].holes.push(1)
  assert.throws(()=>checkNetwork([a,line],g),/angular proxy crossed contact/)
})

test('a diagonal displacement outside the angular error disk fails on either encoding',()=>{
  const raw=arc(.8,Math.PI/2)
  // The two component errors are about 7.25 and 7.04 units of
  // 2^-96, individually below 8. Their Euclidean norm exceeds 10.
  const q=1n<<96n,t=33497129844115993763804904957n
  for(const k of [t-6n,t]) for(const radical of [0n,1n]){
    const p=[q*q-k*k-3n*radical,2n*q*k+3n*radical,radical,-radical,9n,q*q+k*k]
    const g=path(raw,[p,[0,1]],[1],false,true)
    if(k===t)assert.throws(()=>checkNetwork([raw],g),/angular proxy error/)
    else checkNetwork([raw],g)
  }
})

test('a reported segment cannot also carry a circle or angular sweep',()=>{
  const raw=[[0,0,0,1,0]]
  const g=graph(raw,[[0,0],[1,0]],[[0,1,1]],[[0,1]],[[null,0]])
  checkNetwork(raw,g)
  Object.assign(g.sources[0],arc(.8,1.1))
  assert.throws(()=>checkNetwork(raw,g),/invalid segment fields/)
})
