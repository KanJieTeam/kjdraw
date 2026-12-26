import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'

const h=2**-96, Q=1n<<96n
const point=(x,y,w=1,u=0,v=0,r=0)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})
const edge=(from,to,source=0,half=1)=>({from,to,uses:[{source,half,reverse:false}]})
const line=(from,to)=>({from,to,uses:[{source:1,reverse:false}]})
const arc=(k,radius=1)=>({center:[0,0,0],radius,clockwise:false,startAngle:0,endAngle:k*h})

// In graph units the first radius is always one. The proxy has half-angle
// tangent k*h/2. Even k=1 and k=5 differ by less than the 8h chord budget.
function tip(k) {
  const n=BigInt(k), d=2n*Q
  return point(d*d-n*n,2n*d*n,d*d+n*n)
}

function control(raw,points,edges,walks,holes,exponent=0) {
  const sources=raw.map(row=>Array.isArray(row)
    ? {start:[row[0],row[1],0],end:[row[3],row[4],0],bulge:row[2]}
    : structuredClone(row))
  const angleBounds=[{source:0,start:0,end:1,startExact:true,endExact:false,bits:96}]
  if ('startAngle' in raw[1])
    angleBounds.push({source:1,start:2,end:3,startExact:true,endExact:true,bits:96})
  const faces=[{shell:null,holes}]
  for (let shell=holes.length;shell<walks.length;shell++) faces.push({shell,holes:[]})
  const graph={schema:'kjdraw.algebraic-network.v1',exponent,sources,angleBounds,points,edges,walks,faces}
  const evidence=auditNetwork(raw,graph)
  verifyDisks(evidence.angles)
  verifyDisplacement(raw,graph,evidence)
  const result=verifyOrder(raw,graph,evidence)
  assert.ok(result && typeof result==='object')
  return {raw,graph,evidence}
}

// Exchange complete proxy geometries, including splits, walks and section
// witnesses. Keep the requested phase and its verified disks on each side.
function rejectSwaps(a,b) {
  for (const [request,proxy] of [[a,b],[b,a]]) {
    const {raw,graph,evidence}=structuredClone(proxy)
    raw[0].endAngle=graph.sources[0].endAngle=request.raw[0].endAngle
    evidence.angles[1]=structuredClone(request.evidence.angles[1])
    verifyDisks(evidence.angles)
    verifyDisplacement(raw,graph,evidence)
    assert.throws(()=>verifyOrder(raw,graph,evidence),/angular proxy crossed a cut/)
  }
}

test('a transverse cut matters inside the segment but not beyond its end',()=>{
  // tip(2) has y=2h/(1+h²), strictly below the cut despite rounding to 2h.
  // For a segment ending at x=1/2 even the k=3 phase can use this proxy.
  const separate=(k,x)=>control([arc(k),[0,2*h,0,x,2*h]],
    [tip(0),tip(2),point(0,2,Q),point(BigInt(2*x)*Q/2n,2,Q)],
    [edge(0,1),line(2,3)],[[0,1],[2,3]],[0,1])
  separate(3,0.5)
  const crossing=control([arc(3),[0,2*h,0,2,2*h]],
    [tip(0),tip(3),point(0,2,Q),point(2n*Q,2,Q),point(0,2,Q,1,0,Q*Q-4n)],
    [edge(0,4),edge(4,1),line(2,4),line(4,3)],[[0,5,4,2,3,6,7,1]],[0])
  assert.equal(crossing.evidence.contacts,1)
  rejectSwaps(separate(1,2),crossing)
})

test('an in-budget proxy cannot hide or invent an interior line tangency',()=>{
  // Scale by h so both segment endpoints are binary64. In graph units
  // (1-h²)x + 2hy = 1+h² is tangent at tip(2), strictly inside the segment.
  const segment=[h,h*h,0,-h,1], ends=[point(Q,1,Q),point(-1,Q)]
  const separate=control([arc(1,h),segment],[tip(0),tip(1),...ends],
    [edge(0,1),line(2,3)],[[0,1],[2,3]],[0,1],-96)
  const tangent=control([arc(3,h),segment],[tip(0),tip(3),...ends,tip(2)],
    [edge(0,4),edge(4,1),line(2,4),line(4,3)],[[0,2,3,6,7,5,4,1]],[0],-96)
  assert.equal(separate.evidence.contacts,0)
  assert.equal(tangent.evidence.tangencies,1)
  rejectSwaps(separate,tangent)
})

// The radical axis of the unit circle and this small circle is
// x+3hy=1+4h². Substituting tip(k) gives (1+2h²)k²-6k+8=0.
// Signs at 1,3,5 are +,-,+. Both roots lie on the upper half within
// 4h of each other and both x coordinates round to 1 in binary64.
const small={center:[1,3*h,0],radius:h,clockwise:false}
const left=point(Q-1n,3,Q),right=point(Q+1n,3,Q)
const root=sign=>point(Q*(Q*Q+4n),3n*(Q*Q+4n),Q*(Q*Q+9n),-3n*sign,Q*sign,Q*Q-16n)

test('a proxy must preserve each of two close circle cuts even when it crosses both',()=>{
  const points=k=>[tip(0),tip(k),left,right]
  const before=control([arc(1),small],points(1),
    [edge(0,1),edge(2,3,1,0),edge(3,2,1)],[[0,1],[3,5],[2,4]],[0,1])
  const between=control([arc(3),small],[...points(3),root(-1n)],
    [edge(0,4),edge(4,1),edge(2,4,1,0),edge(4,3,1,0),edge(3,2,1)],
    [[0,5,9,7,1],[2,3,6,8,4]],[0])
  const after=control([arc(5),small],[...points(5),root(-1n),root(1n)],
    [edge(0,4),edge(4,5),edge(5,1),edge(2,4,1,0),edge(4,3,1,0),edge(3,5,1),edge(5,2,1)],
    [[0,7,13,4,5,11,9,1],[2,12,6],[3,8,10]],[0])
  assert.deepEqual([before,between,after].map(r=>r.evidence.contacts),[0,1,2])
  rejectSwaps(before,between)
  rejectSwaps(between,after)
  rejectSwaps(before,after)
})

test('both support roots still constrain the tip when neither occurs in either graph',()=>{
  // The second arc stays at x >= 1. Both support roots have x < 1.
  const quarter={...small,startAngle:0,endAngle:Math.PI/2}
  const sample=(k,proxy)=>control([arc(k),quarter],[tip(0),tip(proxy),right,point(Q,4,Q)],
    [edge(0,1),edge(2,3,1)],[[0,1],[2,3]],[0,1])
  // The polynomial is still positive at 2 and 4 (8h² and 32h²).
  // Moving toward either cut without crossing it must remain valid.
  const before=sample(1,2),between=sample(3,3),after=sample(5,4)
  for (const row of [before,between,after]) assert.equal(row.evidence.contacts,0)
  rejectSwaps(before,between)
  rejectSwaps(between,after)
  rejectSwaps(before,after)
})
