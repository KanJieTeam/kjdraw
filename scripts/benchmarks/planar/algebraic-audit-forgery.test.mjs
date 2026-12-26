import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {checkNetwork} from './algebraic-network-check.mjs'

// Hand-built JSON certificates. Each mutation starts from a checked control.
const point=(x,y,w=1n)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const arc=(y,startAngle,endAngle,clockwise=false)=>({
  center:[0,y,0],radius:1,startAngle,endAngle,clockwise,
})
function graph(raw,points,edges,walks,holes) {
  const sources=raw.map(row=>{
    if (!Array.isArray(row)) return structuredClone(row)
    const [x,y,bulge,u,v]=row
    return {start:[x,y,0],end:[u,v,0],bulge}
  })
  return {schema:'kjdraw.algebraic-network.v1',exponent:0,sources,points,edges,walks,
    faces:[{shell:null,holes}]}
}

// The extended support certificate checks both halves of each ARC circle.
// The radical axis is y = d. Its right root lies on the first upper half
// and the second lower half. With a = d + 2^-98 the true start is above d
// (turn correction < 2^-117, sine deficit < 2^-190). For stereographic
// parameter k/2^96, k = m gives y = d/(1+d^2/4) < d, while m+1 gives y > d.
// Both are within 2^-93 of the true tip. Only point zero changes.
const d=2**-64, D=1n<<64n, a=d+2**-98, m=1n<<31n
function tip(k,rise=0n) {
  const q=1n<<96n, w=q*q+k*k
  return point(D*(q*q-k*k),D*2n*q*k+rise*w,D*w)
}
function separated(neighbor) {
  const north=point(0,2n+D,D), south=point(0,2n-D,D)
  const [second,start,end,half,exact]={
    lowerProxy:[arc(2*d,-a,-Math.PI/2,true),tip(-m-1n,2n),south,1,false],
    lowerExact:[arc(2*d,Math.PI,-Math.PI/2),point(-D,2n,D),south,0,true],
    upperProxy:[arc(2*d,a,Math.PI/2),tip(m+1n,2n),north,1,false],
    upperExact:[arc(2*d,0,Math.PI/2),point(D,2n,D),north,1,true],
  }[neighbor]
  const raw=[arc(0,a,Math.PI/2),second]
  const edges=[1,half].map((half,i)=>({
    from:2*i,to:2*i+1,uses:[{source:i,half,reverse:false}],
  }))
  const g=graph(raw,[tip(m+1n),point(0,1),start,end],edges,[[0,1],[2,3]],[0,1])
  g.angleBounds=raw.map((_,i)=>({source:i,start:2*i,end:2*i+1,
    bits:96,startExact:i===1 && exact,endExact:true}))
  assert.equal(checkNetwork(raw,g).components,2)
  assert.equal(auditNetwork(raw,g).contacts,0)
  return {raw,g}
}

function moveTip(neighbor) {
  const {raw,g}=separated(neighbor)
  const side=p=>D*BigInt(p.y)-BigInt(p.w)
  assert.ok(side(g.points[0])>0n)
  g.points[0]=tip(m)
  assert.ok(side(g.points[0])<0n)
  return {raw,g}
}

for (const neighbor of ['lowerProxy','lowerExact']) {
  test('tip order against an occupied half beyond its trim / '+neighbor,()=>{
    // The second trim stops short of the right root. Its occupied lower
    // semicircle still supplies a cut, even with two exact endpoints.
    const {raw,g}=moveTip(neighbor)
    assert.throws(()=>checkNetwork(raw,g),/angular proxy crossed contact/)
    assert.throws(()=>auditNetwork(raw,g),/crossed|order/)
  })
}

for (const neighbor of ['upperProxy','upperExact']) {
  test('both verifiers reject a crossed cut on the unused half of an ARC support / '+neighbor,()=>{
    // Both arcs occupy upper halves. Every common x gives ordinates
    // separated by 2d. Neither support root is on the second upper half.
    // 几何可分但未满足更强的扩展支撑顺序证书
    const {raw,g}=moveTip(neighbor)
    assert.throws(()=>checkNetwork(raw,g),/angular proxy crossed contact/)
    assert.throws(()=>auditNetwork(raw,g),/angular endpoint crossed a cut/)
  })
}

test('the listed source must preserve the original angle even across a whole turn',()=>{
  const {raw,g}=separated('lowerExact')
  g.sources[1].endAngle=3*Math.PI/2
  for (const verify of [checkNetwork,auditNetwork])
    assert.throws(()=>verify(raw,g),/source mismatch/)
})

// A major sweep and its reverse share three edges. The two tips lie
// inside BOTH 96-bit disks. With angle t = 1/q, the proxy has angle
// 2 atan(t), so its error is about t. Only the smaller tip fits 192 bits.
function major() {
  const raw=[arc(0,2**-110,2**-200),arc(0,2**-200,2**-110,true)]
  const near=q=>point(q*q-1n,2n*q,q*q+1n)
  const points=[near(1n<<200n),near(1n<<110n),point(-1,0),point(1,0)]
  const edges=[1,2,3].map((from,i)=>({from,to:(from+1)%4,uses:[
    {source:0,half:1-i%2,reverse:false},{source:1,half:i%2,reverse:true},
  ]}))
  const g=graph(raw,points,edges,[[0,2,4,5,3,1]],[0])
  g.angleBounds=raw.map((_,i)=>({source:i,start:1-i,end:i,bits:96,
    startExact:false,endExact:false,startBits:i?192:96,endBits:i?96:192}))
  return {raw,g}
}

test('per-tip precision follows source traversal on a reversed copy',()=>{
  const {raw,g}=major()
  assert.equal(checkNetwork(raw,g).components,1)
  const {angles,uses}=auditNetwork(raw,g)
  assert.equal(uses,6)
  assert.deepEqual(angles.map(t=>[t.source,t.endpoint,t.id,t.evidence.bits]),[
    [0,'start',1,96],[0,'end',0,192],[1,'start',0,192],[1,'end',1,96],
  ])
  for (const i of [0,1]) {
    const bad=structuredClone(g), bound=bad.angleBounds[i]
    const {startBits,endBits}=bound
    Object.assign(bound,{startBits:endBits,endBits:startBits})
    for (const verify of [checkNetwork,auditNetwork])
      assert.throws(()=>verify(raw,bad),/angular proxy error/)
  }
})

test('exchanging two in-tolerance tips cannot turn a short sweep into its complement',()=>{
  const {raw,g}=major()
  for (const bound of g.angleBounds) {
    delete bound.startBits
    delete bound.endBits
  }
  for (const verify of [checkNetwork,auditNetwork]) verify(raw,g)
  // Keep every vertex, bound ID, use, walk and net directed degree.
  // Both sources now ask for the short path between the same phases.
  for (const row of [...raw,...g.sources]) {
    const {startAngle,endAngle}=row
    Object.assign(row,{startAngle:endAngle,endAngle:startAngle})
  }
  assert.throws(()=>checkNetwork(raw,g),/trimmed arc interval/)
  assert.throws(()=>auditNetwork(raw,g),/angular order/)
})

test('bulges on distinct circles cannot exchange uses with identical endpoints and direction',()=>{
  // The two arcs pass through (0,-1) and (0,-1/2) respectively.
  // Each has a reversed copy. Swapping either pair of copies preserves
  // every source degree and the entire boundary of the lens.
  const raw=[[-1,0,1,1,0],[-1,0,.5,1,0],[1,0,-1,-1,0],[1,0,-.5,-1,0]]
  const edges=[0,1].map(i=>({from:0,to:1,uses:[
    {source:i,reverse:false},{source:i+2,reverse:true},
  ]}))
  const g=graph(raw,[point(-1,0),point(1,0)],edges,[[0,3],[1,2]],[1])
  g.faces.push({shell:0,holes:[]})
  assert.equal(checkNetwork(raw,g).components,1)
  assert.equal(auditNetwork(raw,g).uses,4)
  for (const i of [0,1]) {
    const bad=structuredClone(g)
    const [p,q]=bad.edges.map(e=>e.uses[i])
    p.source++
    q.source--
    assert.throws(()=>checkNetwork(raw,bad),/unrelated uses/)
    assert.throws(()=>auditNetwork(raw,bad),/wrong source/)
  }
})
