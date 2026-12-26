import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'

const point=(x,y,w=1n)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const tip=(n,d,r=1n)=>point(r*(d*d-n*n),2n*r*n*d,d*d+n*n)
const arc=(startAngle,endAngle,radius=1)=>({
  center:[0,0,0],radius,startAngle,endAngle,clockwise:startAngle>endAngle,
})
const bound=(source,start,end,startExact=true)=>({source,start,end,bits:96,startExact,endExact:!startExact})
const edge=(from,to,...uses)=>({from,to,uses})

// The first arc joins east to P. The other span joins Q to the far
// end. Keep the proxy geometry consistent for a gap, a joint or an overlap.
function sample(raw,[east,p,q,far],shape,exponent=0) {
  const [first,other]=raw, joint=shape==='joint', id=joint?1:3
  const points=joint?[east,p,far]:[east,p,far,q]
  const sources=[first,other],forward=first.startAngle===0
  const angleBounds=[forward?bound(0,0,1):bound(0,1,0,false)]
  const a={source:0,half:Number(forward),reverse:!forward},b={source:1,reverse:true}
  if (Array.isArray(other)) {
    const [x,y,bulge,u,v]=other
    sources[1]={start:[x,y,0],end:[u,v,0],bulge}
    b.reverse=bulge<0
  } else {
    angleBounds.push(bound(1,2,id))
    b.half=0
  }
  const overlap=shape==='overlap'
  const edges=overlap?[edge(0,id,a),edge(id,1,a,b),edge(1,2,b)]:[edge(0,1,a),edge(id,2,b)]
  const walks=overlap?[[0,2,4,5,3,1]]:joint?[[0,2,3,1]]:[[0,1],[2,3]]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent,sources,points,angleBounds,
    edges,walks,faces:[{shell:null,holes:[...walks.keys()]}]}
  return {raw,graph}
}

function control({raw,graph}) {
  const evidence=auditNetwork(raw,graph)
  const result=verifyOrder(raw,graph,evidence)
  assert.ok(result && typeof result==='object')
  return evidence
}

// Reuse only the control's angle and distance proofs, rebinding joint IDs.
function reject({raw,graph},{gridExponent,angles,displacement},why) {
  angles=angles.map(t=>({...t,id:graph.angleBounds[t.source][t.endpoint]}))
  const evidence={gridExponent,angles,displacement}
  verifyDisks(angles)
  verifyDisplacement(raw,graph,evidence)
  assert.throws(()=>verifyOrder(raw,graph,evidence),why)
}

// At 360 the two units agree. At 69 the stored radians still match, but
// 69*(2*Math.PI) - 360*(69*Math.PI/180) = 120*2^-52 in exact arithmetic.
// Scaling by 2^-150 puts both distinct tips inside either error budget.
function pair(degrees,shape,mirror=false) {
  const d=degrees*2**-150,r=d*Math.PI/180,s=Math.sign(d)
  const first=s<0?arc(r,0):arc(0,mirror?-r:r)
  const raw=[first,{...arc(s*Math.PI/2,r),endAngleDegrees:d}]
  const near=k=>tip(BigInt(s*k),1n<<150n)
  const [p,q]=mirror?[near(-1),near(1)]:shape==='overlap'?[near(2),near(1)]:[near(1),near(2)]
  return sample(raw,[point(1,0),p,q,point(0,s)],shape)
}

test('equal mixed-unit phases on reversed arcs cannot split into distinct proxies',()=>{
  for (const d of [360,-360]) {
    const proof=control(pair(d,'joint'))
    reject(pair(d,'gap'),proof,/same-support tip order/)
  }
})

test('nearby mixed-unit tips cannot merge or swap on either half',()=>{
  for (const d of [69,-69]) {
    const proof=control(pair(d,'gap'))
    for (const shape of ['joint','overlap']) reject(pair(d,shape),proof,/same-support tip order/)
  }
  control(pair(69,'gap',true)) // Equal x on opposite halves is legal.
})

test('an in-budget tip cannot land on or cross either end of a same-circle bulge',()=>{
  // Q=(q²-1,2q) has angle 2 atan(1/q), about 1.94 * 2^-96 radians
  // beyond d degrees. Perturb its half-angle tangent by +/- 2^-96.
  const q=67750066n,R=q*q+1n,S=1n<<96n,unit=2**-24
  const d=7987347754981352*2**-72,x=Number(R-2n)*unit,y=Number(2n*q)*unit
  const first={...arc(0,d*Math.PI/180,Number(R)*unit),endAngleDegrees:d}
  for (const row of [[x,y,1,-x,-y],[-x,-y,-1,x,y]]) {
    const record=(shape,k)=>sample([first,row],[point(R,0),tip(S+k*q,S*q,R),
      point(R-2n,2n*q),point(2n-R,-2n*q)],shape,-24)
    const proof=control(record('gap',-1n))
    reject(record('joint',0n),proof,/proxy equals/)
    reject(record('overlap',1n),proof,/crossed a cut/)
  }
})
