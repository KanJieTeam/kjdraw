import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditRounding,replayRounding} from './algebraic-audit-round.mjs'

// In units of 2^-27 the binary64 spacing is 16 at x and 1 at y.
// Keep the offsets exact until the audit projects the three vertices.
const unit=2**-27,x=3*2**28,y=x/16,radius=10*unit
const X=BigInt(x/unit),Y=BigInt(y/unit)
const point=(x,y,u=0,v=0)=>({x:String(x),y:String(y),u:String(u),v:String(v),w:'1',r:u||v?'2':'0'})

// Rounded tan(pi/16) = n/d. Rotate a chord by +/- half the rounded
// sweep using (d +/- i*n)^2 = a +/- i*b, up to a positive factor.
const n=895821663610411n,d=1n<<52n,k=Number(n)/Number(d)
const a=d*d-n*n,b=2n*d*n
const C=a*a-b*b,S=2n*a*b

function certify(raw,points,arcs,walk) {
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:-27,sources:raw,points,
    angleBounds:arcs.map(([start,end],source)=>({source,start,end,bits:96,startExact:true,endExact:true})),
    edges:arcs.map(([from,to],source)=>({from,to,uses:[{source,half:1,reverse:false}]})),
    walks:[walk],faces:[{shell:null,holes:[0]}]}
  const proof=auditRounding(raw,graph)
  assert.deepEqual(proof.topology,{vertices:3,edges:2,halfEdges:4,walks:1,faces:1,components:1})
  assert.deepEqual(replayRounding(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  return proof
}

function check({counts,labels,deflection},kind,pair,cross,dot) {
  const same=kind==='same'
  assert.equal(counts.incidentPairs,1)
  assert.equal(counts.lost,1)
  assert.equal(counts.sameSupportLost,Number(same))
  assert.equal(labels.before[pair[0]],(same?-1:1)*labels.before[pair[1]])
  const witness=deflection[kind]
  assert.ok(witness && BigInt(witness.cross)>0n && BigInt(witness.dot)<0n)
  const {radians}=witness
  assert.deepEqual(deflection,{same:null,external:null,
    [kind]:{pair,cross:String(cross),dot:String(dot),radians}})

  // floor(pi * 2^68) from the Machin bounds in the angle tests.
  // Both intervals clear pi/2 and stay within 2^-58 rad of 3*pi/4
  // on opposite sides, even including their outward rounding margins.
  const pi=927234490633871723825n,lo=BigInt(radians.lo),hi=BigInt(radians.hi)
  assert.equal(radians.exponent,-68)
  assert.ok(hi>lo && hi-lo<=6n && 2n*lo>pi+1n)
  assert.ok(4n*(lo+1024n)>3n*(pi+1n) && 4n*(hi-1024n)<3n*pi)
  assert.ok(same ? 4n*hi<3n*pi : 4n*lo>3n*(pi+1n))
}

test('adjacent arcs of one circle deflect just below 135 degrees after rounding',()=>{
  // 5*sqrt(2) < 8 < 10. Only the diagonal tip rounds to the center.
  // The chords turn clockwise from west to north while both sweeps
  // remain positive. Aligned tangents are (-a,-b) and (b,a).
  const raw=[0,1].map(i=>({center:[x,x,0],radius,clockwise:false,
    startAngle:i*Math.PI/4,endAngle:(i+1)*Math.PI/4}))
  const points=[point(X+10n,X),point(X,X,5,5),point(X,X+10n)]
  const proof=certify(raw,points,[[0,1],[1,2]],[0,2,3,1])
  assert.deepEqual(proof.projection,{points:[[x+16*unit,x],[x,x],[x,x+16*unit]],bulges:[k,k]})
  check(proof.tangents,'same',[1,2],C,-S)
})

test('externally tangent arcs deflect just above 135 degrees after rounding',()=>{
  // Both start westward at (x,y). The common x offset -5*sqrt(2)
  // disappears, but the y offsets +/-(10-5*sqrt(2)) round to +/-3.
  // The opposite vertical chords give tangents (-b,-a) and (-b,a).
  const raw=[1,-1].map(s=>({center:[x,y-s*radius,0],radius,clockwise:s<0,
    startAngle:s*Math.PI/2,endAngle:s*3*Math.PI/4}))
  const points=[point(X,Y),point(X,Y-10n,-5,5),point(X,Y+10n,-5,-5)]
  const proof=certify(raw,points,[[0,1],[0,2]],[0,1,2,3])
  assert.deepEqual(proof.projection,{points:[[x,y],[x,y-3*unit],[x,y+3*unit]],bulges:[k,-k]})
  check(proof.tangents,'external',[0,2],S,-C)
})

test('a position bound below 2^-51 coexists with an almost reversed tangent',async()=>{
  const origin=2**28
  const raw=[1,-1].map(s=>({center:[origin,-s,0],radius:1,clockwise:s<0,
    startAngle:s*Math.PI/2,endAngle:s*(Math.PI/2+2**-52)}))
  // Both true arcs start westward from the origin of the local frame.
  // Their horizontal excursions (< 2^-51) are much smaller than half
  // an x step (2^-26), while opposite vertical excursions survive.
  const g=await computeAlgebraicNetwork(structuredClone(raw))
  const proof=auditRounding(raw,g)
  assert.deepEqual(proof.topology,{vertices:3,edges:2,halfEdges:4,walks:1,faces:1,components:1})
  const {points,bulges}=proof.projection
  assert.ok(points.every(([x,y])=>x===origin && Math.abs(y)<2**-100))
  assert.deepEqual(points.map(p=>Math.sign(p[1])).sort((a,b)=>a-b),[-1,0,1])
  assert.ok(bulges.every(k=>k!==0 && Math.abs(k)<2**-53))
  assert.ok(bulges[0]*bulges[1]<0)
  // The deviation from pi is the sum of the two rotations away from
  // opposite vertical directions: 2 atan(|k0|)+2 atan(|k1|) < 2^-51.
  const {lo,hi,exponent}=proof.tangents.deflection.external.radians
  const pi=927234490633871723825n
  assert.equal(exponent,-68)
  assert.ok(BigInt(lo)+(1n<<17n)>pi+1n && BigInt(hi)<pi)
  // Check the end-to-end bound including the true angle-to-proxy step,
  // rather than only the distance from each chord to the common tip.
  const upper=proof.distance.upper
  assert.ok(upper.exponent< -51 && BigInt(upper.mantissa)<1n<<BigInt(-51-upper.exponent))
  replayRounding(raw,g,JSON.parse(JSON.stringify(proof)))
})
