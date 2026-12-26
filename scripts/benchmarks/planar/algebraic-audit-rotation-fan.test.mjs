import assert from 'node:assert/strict'
import {test} from 'node:test'
import {verifyRotation} from './algebraic-audit-rotation-proof.mjs'

const point=(x,y,w=1)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const edge=(from,to,...uses)=>({from,to,uses})
const use=(source,reverse=false)=>({source,reverse})
const arc=(source,half,reverse)=>({source,half,reverse})

// Every walk in these two connected examples visits vertex 0. Check that
// even the forgeries are closed, exhaustive and have the planar walk count.
function checkWalks({points,edges,walks}) {
  const origin=h=>(h&1)?edges[h>>1].to:edges[h>>1].from
  const ids=walks.flat().sort((a,b)=>a-b)
  assert.deepEqual(ids,Array.from({length:2*edges.length},(_,i)=>i))
  assert.deepEqual(new Set(ids.map(origin)),new Set(points.keys()))
  for (const walk of walks) {
    assert.ok(walk.some(h=>origin(h)===0))
    for (const [i,h] of walk.entries()) assert.equal(origin(walk.at(i-1)^1),origin(h))
  }
  assert.equal(points.length-edges.length+walks.length,2)
}

function rejectOrder({raw,graph,evidence},walks,label) {
  const forged={...graph,walks}
  checkWalks(forged)
  assert.throws(()=>verifyRotation(raw,forged,evidence),/rotation successor mismatch/,label)
}

// The three circles to the left of (2,1/2) nest in order of radii 3,2,1.
// The fourth is externally tangent on the right. All edges run CCW, even
// on the two CW sources. The radius-2 upper arc also has a bulge use.
function circles() {
  const circle=(x,radius,clockwise)=>({center:[x,.5,0],radius,clockwise})
  const raw=[circle(0,2,true),circle(6,4,false),circle(1,1,false),circle(-1,3,true),
    [2,.5,1,-2,.5]]
  const points=[2,-2,10,0,-4].map(x=>point(2*x,1,2))
  const edges=[
    edge(0,1,arc(0,0,true),use(4)),edge(1,0,arc(0,1,true)),
    edge(0,2,arc(1,0,false)),edge(2,0,arc(1,1,false)),
    edge(0,3,arc(2,1,false)),edge(3,0,arc(2,0,false)),
    edge(0,4,arc(3,0,true)),edge(4,0,arc(3,1,true)),
  ]
  // Signed curvature increases along each tangent in CCW order.
  // up   7,12,0,8  (-1/4, 1/3, 1/2, 1)
  // down 11,3,15,4 (-1, -1/2, -1/3, 1/4)
  const walks=[[8,10],[0,2,11,9],[12,14,3,1],[4,6],[15,13,7,5]]
  return {raw,graph:{exponent:0,points,edges,walks},evidence:{gridExponent:-1}}
}

test('exchanging the two inner tangent circles preserves Euler and the exterior walk',()=>{
  const sample=circles(),{raw,graph,evidence}=sample
  checkWalks(graph)
  assert.deepEqual(verifyRotation(raw,graph,evidence),{vertices:5,halfEdges:16,maxDegree:8})
  // Exchange radii 1 and 2 on BOTH tangents, preserving all five walk lengths.
  rejectOrder(sample,[[0,2],[8,10,3,1],[12,14,11,9],graph.walks[3],graph.walks[4]],
    'wrong nesting at the contact')
})

// Seven branches leave east and one leaves west. At each leaf the walk
// must return on the twin. With R just above 625/48, clockwise gives
// h    8      3       13    6    11     0         14
// k   8/25   48/625   1/R   0   -1/R   -48/625   -8/25
const aboveOrder=[5,8,3,13,6,11,0,14]
const belowOrder=[5,8,13,3,6,0,11,14]
const tour=order=>order.flatMap(h=>[h,h^1])

function mixed({below=false}={}) {
  // Bulges +/-3/4 to (7,+/-24) have centers on the y axis and exact
  // radius (7^2+24^2)/48. The angle arcs use either adjacent double.
  const w=2**49,n=625/48*w-(below?1:0),R=n/w
  assert.equal(48n*BigInt(n)-625n*BigInt(w),below?-32n:16n)
  if (!below) assert.equal(1/R,48/625) // Equal after rounding only.
  const raw=[
    [0,0,-.75,7,-24],[0,0,.75,7,24],[-2,0,0,3,0],[0,0,2,-3,4],
    {center:[0,-R,0],radius:R,startAngle:Math.PI/2,endAngle:0,clockwise:true},
    {center:[0,R,0],radius:R,startAngle:-Math.PI/2,endAngle:0,clockwise:false},
    [0,0,-.5,3,-4],[7,-24,.75,0,0],[3,0,0,-2,0],
  ]
  const points=[point(0,0),point(7,-24),point(7,24),point(-2,0),point(3,0),
    point(-3,4),point(n,-n,w),point(n,n,w),point(3,-4)]
  const edges=[
    edge(0,1,use(0),use(7,true)),edge(2,0,use(1,true)),
    edge(3,0,use(2),use(8,true)),edge(0,4,use(2),use(8,true)),
    edge(0,5,use(3)),edge(6,0,arc(4,0,true)),edge(7,0,arc(5,0,true)),edge(0,8,use(6)),
  ]
  const graph={exponent:0,points,edges,walks:[tour(below?belowOrder:aboveOrder)]}
  return {raw,graph,evidence:{gridExponent:below?-48:-49}}
}

test('each adjacent swap on the east tangent fails, including both binary64 ties',()=>{
  const sample=mixed(),{raw,graph,evidence}=sample
  checkWalks(graph)
  assert.deepEqual(verifyRotation(raw,graph,evidence),{vertices:9,halfEdges:16,maxDegree:8})
  for (let i=1;i<aboveOrder.length-1;i++) {
    const order=aboveOrder.slice(),a=order[i],b=order[i+1]
    order.splice(i,2,b,a)
    rejectOrder(sample,[tour(order)],'swapped '+a+' and '+b)
  }
})

test('one ulp across the bulge radius reverses both signed curvature comparisons',()=>{
  const upper=mixed(),lower=mixed({below:true})
  const {raw,graph,evidence}=lower
  checkWalks(graph)
  assert.deepEqual(verifyRotation(raw,graph,evidence),{vertices:9,halfEdges:16,maxDegree:8})
  rejectOrder(lower,upper.graph.walks,'kept the old order after decreasing the radii')
  rejectOrder(upper,lower.graph.walks,'kept the old order after increasing the radii')
})

test('a second use must agree even when its tangent is the same at the fan',()=>{
  const {raw,graph,evidence}=mixed()
  const verify=()=>verifyRotation(raw,graph,evidence)
  verify()
  const uses=graph.edges[0].uses
  uses[1]=use(7) // The reversed chord now departs west.
  assert.throws(verify,/rotation use direction mismatch/)
  uses[1]=arc(4,0,false) // East again, but -1/R differs from -48/625.
  assert.throws(verify,/rotation use curvature mismatch/)
})
