import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'

const point=(x,y,w=1n)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const bound=(source,start,end)=>({source,start,end,bits:96,startExact:false,endExact:false})

// Both constructions are forests. Each tree has one exterior walk.
function control(raw,exponent,points,angleBounds,edges,walks,{adjacent,againstCuts}) {
  const sources=raw.map(row=>Array.isArray(row)
    ? {start:[row[0],row[1],0],end:[row[3],row[4],0],bulge:row[2]}
    : structuredClone(row))
  const graph={schema:'kjdraw.algebraic-network.v1',exponent,sources,points,angleBounds,
    edges,walks,faces:[{shell:null,holes:walks.map((_,i)=>i)}]}
  const evidence=auditNetwork(raw,graph)
  const result=verifyOrder(raw,graph,evidence)
  assert.deepEqual([result.supports,result.adjacent,result.againstCuts],[1,adjacent,againstCuts])
  return {raw,graph,evidence}
}

function reject({raw,graph,evidence},reason) {
  verifyDisks(evidence.angles)
  verifyDisplacement(raw,graph,evidence)
  assert.throws(()=>verifyOrder(raw,graph,evidence),reason)
}

// In units of the smallest binary64, the four turns for positive k are
// 56k/360 < 57k/360 < k/(2*pi_binary64) < 58k/360 < 56(k+1)/360.
// Reflect below the seam for negative k. The two middle radian fields
// round to the same value, even though the corresponding phases differ.
test('192 subnormal mixed-unit tips preserve every gap on both sides of zero',()=>{
  const unit=Number.MIN_VALUE, q=1n<<128n
  const raw=[],points=[],angleBounds=[],edges=[],walks=[]
  const keys=Array.from({length:48},(_,i)=>(i%2?-1:1)*(1+7*Math.floor(i/2)%24))
  // The proxy angle 2 atan(m/q) increases with m. All |m| <= 99,
  // so every proxy lies within 2^-120 radians of the seam.
  const tip=m=>point(5n*(q*q-m*m),10n*m*q,q*q+m*m)
  // Keep the two arcs of each pair far apart in source and vertex order.
  for (const first of [true,false]) for (const k of keys) {
    const source=raw.length,from=points.length,to=from+1
    const a=56*k*unit,b=(first?57:58)*k*unit
    raw.push({center:[0,0,0],radius:5*unit,clockwise:k<0,
      startAngle:first?a*Math.PI/180:k*unit,endAngle:b*Math.PI/180,
      ...(first?{startAngleDegrees:a}:{}),endAngleDegrees:b})
    const step=BigInt(Math.sign(k)),m=4n*BigInt(k)+(first?0n:2n*step)
    points.push(tip(m),tip(m+step))
    angleBounds.push(bound(source,from,to))
    edges.push({from,to,uses:[{source,half:1,reverse:false}]})
    walks.push([2*source,2*source+1])
  }
  // A disjoint diameter bulge on the same circle supplies one fixed
  // endpoint per half. Each half has 96 tips and 95 adjacent pairs.
  const source=raw.length,from=points.length
  raw.push([3*unit,4*unit,1,-3*unit,-4*unit])
  points.push(point(3,4),point(-3,-4))
  edges.push({from,to:from+1,uses:[{source,reverse:false}]})
  walks.push([2*source,2*source+1])
  const good=control(raw,-1074,points,angleBounds,edges,walks,{adjacent:2*95,againstCuts:2*96})
  for (const [i,k] of keys.entries()) {
    const j=i+keys.length
    assert.equal(raw[i].endAngle,raw[j].startAngle)
    if (![1,12,24].includes(Math.abs(k))) continue
    // Move the degree annotation with its proof. Neither individual
    // sweep reverses, but two formerly disjoint true arcs now overlap.
    const bad=structuredClone(good)
    for (const rows of [bad.raw,bad.graph.sources]) {
      rows[j].startAngleDegrees=rows[i].endAngleDegrees
      delete rows[i].endAngleDegrees
    }
    const a=bad.evidence.angles[2*i+1],b=bad.evidence.angles[2*j]
    const tmp=a.evidence
    a.evidence=b.evidence
    b.evidence=tmp
    reject(bad,/same-support tip order/)
  }
})

// Before reflection and scaling, the unit circle centered at (-1,0)
// has outward normal N=(1-h²,2h)/(1+h²) at P=(-2h²,2h)/(1+h²).
// The line from (0,h) to (-2,1/h) is tangent there. Each lower
// semicircle with diameter [(-2(j+1)h²,2(j+1)h), (2j,2(j+1)h)]
// has center P + Rj*N, Rj = j+(j+1)h². All touch at the same P.
function fan(exponent,sign,withLine,start) {
  const h=2**-128,D=1n<<128n,s=BigInt(sign),scale=2**exponent
  const tip=k=>point(-2n*k*k,4n*s*k*D,4n*D*D+k*k)
  const raw=[{center:[-scale,0,0],radius:scale,clockwise:sign<0,
    startAngle:sign*start*h,endAngle:sign*5*h}]
  const points=[tip(2n),tip(BigInt(start)),tip(5n)]
  const edges=[],walks=[],forward=[],backward=[]
  function branches(source,from,to) {
    const use=source?{source}:{source,half:1}
    forward.push(2*edges.length)
    edges.push({from:0,to,uses:[{...use,reverse:false}]})
    backward.push(2*edges.length)
    edges.push({from:0,to:from,uses:[{...use,reverse:true}]})
  }
  // The true angle for input k*h is k*h*pi/Math.PI. That ratio is
  // between 3/4 and 4/3, and 4h/3 < 2 atan(h) < 2h < 9h/4.
  // Thus k=1 and k=3 straddle the cut, as do the proxies at k*h/2
  // in half-angle coordinates. Both fit either 2^-93 chord budget.
  if (start===1) branches(0,1,2)
  else {
    edges.push({from:1,to:2,uses:[{source:0,half:1,reverse:false}]})
    walks.push([0,1])
  }
  if (withLine) {
    branches(raw.length,points.length,points.length+1)
    raw.push([0,sign*h*scale,0,-2*scale,sign*scale/h])
    points.push(point(0,s,D),point(-2,s*D))
  }
  for (let j=11;j>=0;j--) {
    const y=2*(j+1)*sign*h*scale,n=BigInt(2*(j+1))
    branches(raw.length,points.length,points.length+1)
    raw.push([2*j*scale,y,-sign,-2*(j+1)*h*h*scale,y])
    points.push(point(2n*BigInt(j)*D,s*n,D),point(-n,s*n*D,D*D))
  }
  // Clockwise at P, decreasing signed curvature on the outgoing
  // branches, then the opposite order on the returning branches.
  const rays=forward.concat(backward.reverse())
  if (sign<0) rays.reverse()
  walks.push(rays.flatMap(id=>[id,id+1]))
  // Each other support supplies one cut for both tips, even when
  // the angular trim misses P. Only incident pairs count as contacts.
  const cuts=withLine?13:12,incident=cuts+Number(start===1)
  const record=control(raw,exponent,points,[bound(0,1,2)],edges,walks,{adjacent:1,againstCuts:2*cuts})
  const pairs=incident*(incident-1)/2
  assert.deepEqual([record.evidence.contacts,record.evidence.tangencies],[pairs,pairs])
  return record
}

// At -818 the smallest bulge radius is Number.MIN_VALUE. Leave out
// the line so only a bulge can catch a crossing. At -99 the far line
// endpoint reaches |y| = 2^29 while all 12 tangencies persist.
for (const [exponent,withLine] of [[-818,false],[-99,true]]) for (const sign of [1,-1]) {
  test(`angular tip against 12 tangent bulges${withLine?' and a line':''} / ${sign} * 2^${exponent}`,()=>{
    const touching=fan(exponent,sign,withLine,1),separate=fan(exponent,sign,withLine,3)
    for (const [geometry,request] of [[touching,separate],[separate,touching]]) {
      const bad=structuredClone(geometry)
      bad.raw[0].startAngle=bad.graph.sources[0].startAngle=request.raw[0].startAngle
      bad.evidence.angles[0]=request.evidence.angles[0]
      reject(bad,/angular proxy crossed a cut/)
    }
  })
}
