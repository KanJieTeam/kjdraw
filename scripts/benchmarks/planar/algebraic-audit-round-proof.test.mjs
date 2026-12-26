import test from 'node:test'
import assert from 'node:assert/strict'
import {auditRounding,replayRounding} from './algebraic-audit-round.mjs'
import {verifyPointRounding} from './algebraic-audit-round-proof.mjs'

const p=(x,y,w=1n)=>({x:String(x),y:String(y),u:'0',v:'0',r:'0',w:String(w)})
const edge=(from,to,source)=>({from,to,uses:[{source,reverse:false}]})
const wire=(exponent,sources,points,edges,walk)=>({
  schema:'kjdraw.algebraic-network.v1',exponent,sources,points,edges,
  walks:[walk],faces:[{shell:null,holes:[0]}],
})
const roundtrip=value=>JSON.parse(JSON.stringify(value))
const power=exponent=>({mantissa:'1',exponent})

test('coordinate residuals round outward even under radical cancellation',()=>{
  const X=1n<<1103n // 2^28 in midpoint ticks
  for (const exponent of [0,1,7,8,9,64,512,1040]) for (const s of [-1n,1n]) {
    const t=1n<<BigInt(exponent)
    // The coordinate is X + s*(sqrt(3)-1)*t. The exact absolute
    // residual lies in (t/2,t), much smaller than the x cell width.
    const point={...p(X-s*t,0),u:String(s*t),r:'3'}
    const error=verifyPointRounding(point,-1075,[2**28,0])
    const step=1n<<BigInt(Math.max(0,exponent-8))
    assert.equal(error%step,0n)
    assert.ok((error+t)**2n>3n*t*t && (error+t-step)**2n<3n*t*t)
    assert.throws(()=>verifyPointRounding(point,-1075,[2**28-2**-25,0]),/coordinate rounding/)
  }
  for (const sign of [-1n,1n]) {
    assert.equal(verifyPointRounding(p(3n*X+sign,0,3n),-1075,[2**28,0]),1n)
    const exact={...p(X-sign*3n,0),u:String(sign),r:'9'}
    assert.equal(verifyPointRounding(exact,-1075,[2**28,0]),0n)
  }
})

function accepted(raw,graph) {
  const proof=roundtrip(auditRounding(raw,graph))
  assert.deepEqual(replayRounding(raw,graph,proof),proof)
  const reject=(mutate,reason)=>{
    const broken=structuredClone(proof)
    mutate(broken)
    assert.throws(()=>replayRounding(raw,graph,broken),reason)
  }
  return {proof,reject}
}

test('a quarter circle has exact endpoints and an inexact sweep, in both directions',()=>{
  // With c the nearest binary64, c +/- 2^-55 straddle sqrt(2)-1.
  const c=0.41421356237309503,D=1n<<55n,f=BigInt(c*2**55)
  assert.ok((D+f-1n)**2n<2n*D*D && (D+f+1n)**2n>2n*D*D)
  for (const exponent of [-1074,-5,0,27]) for (const s of [-1,1]) {
    const raw=[{center:[0,0,0],radius:2**exponent,startAngle:0,
      endAngle:s*Math.PI/2,clockwise:s<0}]
    const graph=wire(exponent,raw,[p(1,0),p(0,s)],
      [{from:0,to:1,uses:[{source:0,half:1,reverse:false}]}],[0,1])
    graph.angleBounds=[{source:0,start:0,end:1,bits:96,startExact:true,endExact:true}]
    const {proof,reject}=accepted(raw,graph),limit=power(exponent-55)
    assert.deepEqual(proof.projection.bulges,[s*c])
    assert.deepEqual(proof.distance,{atoms:[{edge:0,rounding:limit,upper:limit}],
      rounding:limit,upper:limit})
    for (const k of [c+2**-54,c-2**-54,Math.SQRT2-1,1/c])
      reject(z=>z.projection.bulges[0]=s*k,/bulge rounding/)
    reject(z=>z.projection.bulges[0]=-s*c,/arc direction/)
    reject(z=>z.distance.atoms[0].upper.exponent--,/rounded evidence/)
    reject(z=>z.sections.witnesses[0].before[0]^=1,/rounded evidence/)
  }
})

test('point and bulge errors compose with the separate true-tip error',()=>{
  const q=1n<<81n,t=2**-80
  const raw=[{center:[0,0,0],radius:1,startAngle:0,endAngle:t,clockwise:false}]
  const graph=wire(0,raw,[p(1,0),p(q*q-1n,2n*q,q*q+1n)],
    [{from:0,to:1,uses:[{source:0,half:1,reverse:false}]}],[0,1])
  graph.angleBounds=[{source:0,start:0,end:1,bits:96,startExact:true,endExact:false}]
  const {proof,reject}=accepted(raw,graph)
  assert.deepEqual(proof.projection,{points:[[1,0],[1,t]],bulges:[2**-82]})
  const {upper,rounding}=proof.distance
  assert.ok(upper.exponent<=-93 && rounding.exponent<=-93)
  const e=Math.min(upper.exponent,rounding.exponent)
  const units=x=>BigInt(x.mantissa)<<BigInt(x.exponent-e)
  assert.equal(units(upper)-units(rounding),1n<<BigInt(-93-e))
  // The two projection errors are 2/(q²+1) and t/(q²+1).
  // Their outward eight-bit estimates are 2^-161 and 2^-242.
  // The bulge contribution is positive and smaller than 2^-215.
  assert.ok(units(rounding)>units(power(-161)) &&
    units(rounding)<units(power(-161))+units(power(-214)))
  reject(z=>z.distance.upper=z.distance.rounding,/rounded evidence/)
  reject(z=>z.projection.points[1][0]=1-2**-53,/coordinate rounding/)
})

test('intersection at a lattice midpoint belongs only to the even endpoint',()=>{
  // The line through (a,-1),(b,1) meets y=0 exactly at (a+b)/2.
  for (const [a,b,expected,exp] of [
    [1,1+2**-52,1,-53],
    [1+2**-52,1+2**-51,1+2**-51,-53],
    [1-2**-53,1,1,-54],
    [-1-2**-52,-1,-1,-53],
    [0,Number.MIN_VALUE,0,-1075],
    [-Number.MIN_VALUE,0,0,-1075],
  ]) {
    const raw=[[a,-1,0,b,1],[-2,0,0,2,0]]
    const sources=raw.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge}))
    const D=1n<<BigInt(-exp),unit=1/(2**(exp+1))
    const integer=x=>x===0?0n:exp===-1075?BigInt(Math.sign(x))*2n:2n*BigInt(x*unit)
    const A=integer(a),B=integer(b)
    const graph=wire(0,sources,[p(A,-D,D),p(B,D,D),p(-2,0),p(2,0),p((A+B)/2n,0,D)],
      [edge(0,4,0),edge(4,1,0),edge(2,4,1),edge(4,3,1)],[0,5,4,2,3,6,7,1])
    const {proof,reject}=accepted(raw,graph)
    assert.deepEqual(proof.projection.points[4],[expected,0])
    assert.deepEqual(proof.distance.upper,power(exp))
    assert.equal(proof.distance.atoms.length,4)
    reject(z=>z.projection.points[4][0]=expected===a?b:a,/coordinate rounding/)
    reject(z=>z.projection.bulges[3]=Number.MIN_VALUE,/line became circular/)
  }
})
