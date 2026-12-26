import assert from 'node:assert/strict'
import {test} from 'node:test'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRecovery,replayRecovery} from './algebraic-audit-recovery.mjs'

const min=Number.MIN_VALUE,max=Number.MAX_VALUE,eps=Number.EPSILON
const S=1n<<1074n
const dyadic=(n,exponent)=>({mantissa:String(n),exponent})
const zero=dyadic(0,0)
const single={edges:[{from:0,to:1}]}
const span=(points,k)=>({points,bulges:[k]})
const symmetric=(r,k)=>span([[-r,0],[r,0]],k)

// Read the binary expansion directly, including the last subnormal bit.
function integer(x) {
  const [whole,tail='']=Math.abs(x).toString(2).split('.')
  const n=BigInt('0b'+whole+tail)<<BigInt(1074-tail.length)
  return x<0?-n:n
}

function units({mantissa,exponent},bits) {
  assert.match(mantissa,/^(0|[1-9][0-9]*)$/)
  assert.ok(Number.isSafeInteger(exponent) && exponent>=-bits)
  if (mantissa==='0') assert.equal(exponent,0)
  else assert.ok(BigInt(mantissa)&1n)
  return BigInt(mantissa)<<BigInt(bits+exponent)
}

// Evaluate a rational quadratic Bezier at s=r/(l+r), i.e. t=2s-1.
// Endpoint weights are 1+k², middle weight 1-k². The weighted middle
// control is (1-k²)(A+B)/2 + k(dy,-dx), finite even for a semicircle.
// Return homogeneous coordinates in units of 1/S, without division.
function curve({points,bulges},{from,to},i) {
  const [x,y]=points[from].map(integer),[u,v]=points[to].map(integer)
  const k=integer(bulges[i]),end=S*S+k*k,middle=S*S-k*k
  return (l,r)=>{
    const a=l*l*end+l*r*middle,b=r*r*end+l*r*middle
    const h=2n*l*r*k*S
    return [a*x+b*u+h*(v-y),a*y+b*v-h*(u-x),a+b]
  }
}

const samples=Array.from({length:13},(_,i)=>[BigInt(12-i),BigInt(i)])
// Resolve the neighborhood of the midpoint even for |k| near 2^1024.
const large=1n<<1024n
samples.push([large-1n,large+1n],[large+1n,large-1n])

function check(graph,base,candidate,prior=zero) {
  const {extra,upper}=recoveryDrift(graph,base,candidate,prior)
  assert.equal(units(upper,7216),units(prior,7216)+units(extra,7216))
  const limit=units(extra,2149)
  for (const [i,edge] of graph.edges.entries()) {
    const before=curve(base,edge,i),after=curve(candidate,edge,i)
    for (const [l,r] of samples) {
      const [x,y,w]=before(l,r),[u,v,z]=after(l,r)
      const squared=(x*z-u*w)**2n+(y*z-v*w)**2n
      // The bound is in units of 1/(2 S²), the points in units of 1/S.
      assert.ok(squared*(2n*S)**2n<=(limit*w*z)**2n,
        `edge ${i}, bulge ${base.bulges[i]} -> ${candidate.bulges[i]}, s=${r}/${l+r}`)
    }
  }
  return extra
}

test('line interpolation takes the larger endpoint shift and the graph adds the prior once',()=>{
  const p=[[1,0],[0,1]],q=[[1+eps,0],[0,1+eps]]
  assert.deepEqual(check(single,span(p,0),span(q,0)),dyadic(1,-52))
  const graph={edges:[{from:1,to:0},{from:2,to:3},{from:1,to:2}]}
  const base={points:[...p,[0,3],[4,3]],bulges:[0,2,0]}
  const moved={points:[...q,[0,3],[4,3]],bulges:[0,2+2*eps,0]}
  const prior=dyadic(3,-50)
  assert.deepEqual(check(graph,base,base,prior),zero)
  // Only the middle edge attains 4 eps, at its midpoint.
  assert.deepEqual(check(graph,base,moved,prior),dyadic(1,-50))
})

test('joint chord and bulge growth needs the product of both one-step changes',()=>{
  for (const sign of [-1,1]) {
    const a=symmetric(1,2*sign),b=symmetric(1+eps,2*sign*(1+eps))
    // The midpoint moves by 2((1+eps)²-1) = 4 eps + 2 eps².
    const peak=dyadic((1n<<53n)+1n,-103)
    assert.deepEqual(check(single,a,b),peak)
    assert.deepEqual(check(single,b,a),peak)
    // At a semicircle the midpoint still attains the tighter bound
    // whichever projection supplies the smaller chord.
    const c=symmetric(1,sign*(1-eps/2)),d=symmetric(1+eps,sign)
    assert.deepEqual(check(single,c,d),dyadic(3,-53))
    assert.deepEqual(check(single,d,c),dyadic(3,-53))
  }
})

test('a collapsed chord can open by two subnormal steps with either turn',()=>{
  for (const sign of [-1,1]) {
    const base=span([[0,-0],[-0,0]],sign)
    const moved=symmetric(min,sign*(1+eps))
    // The midpoint is now min*(1+eps) away from the original point.
    assert.deepEqual(check(single,base,moved),dyadic((1n<<52n)+1n,-1126))
  }
})

test('oblique chords bound rational samples on both sides of the normal and semicircle thresholds',()=>{
  const normal=2**-1022
  const p=[[-1,2],[3,-1]],q=[[-1+eps/2,2+2*eps],[3-2*eps,-1-eps]]
  for (const [b,c] of [[0,0],[min,2*min],[normal,normal-min],[0.5,0.5+eps/2],
    [1,1-eps/2],[1,1+eps],[3,3],[3,3-2*eps],[max,max-2**971]]) {
    for (const sign of [-1,1]) check(single,span(p,sign*b),span(q,sign*c),dyadic(5,-2151))
  }
})

test('extreme chords and bulges retain all bits across overflow and widely separated exponents',()=>{
  const word=(1n<<53n)-1n,prev=max-2**971
  for (const sign of [-1,1]) {
    // Half the chord times the bulge step is MAX_VALUE * 2^971.
    const a=symmetric(max,sign*prev),b=symmetric(max,sign*max)
    assert.deepEqual(check(single,a,b,dyadic(3,-7216)),dyadic(word,1942))
    // Now only the endpoints move, each by MIN_VALUE.
    const c=symmetric(min,sign*max),d=symmetric(2*min,sign*max)
    assert.deepEqual(check(single,c,d,dyadic(1,1023)),dyadic(word,-103))
  }
})

test('a common translation survives cancellation and can add to a restored sagitta',()=>{
  for (const sign of [-1,1]) {
    const y=-sign*min
    const moved=span([[-max,y],[max,y]],sign*max)
    assert.deepEqual(check(single,symmetric(max,sign*max),moved),dyadic(1,-1074))
    // Both endpoints move one tick in the direction of the recovered bow.
    const restored=span([[-1,y],[1,y]],sign*min)
    assert.deepEqual(check(single,symmetric(1,0),restored),dyadic(1,-1073))
  }
})

test('source turn and storage order select the signed minimum bulge after underflow',()=>{
  const points=[[0,0],[min,0]],base=span(points,0)
  for (const [source,turn] of [[{bulge:-1},-1],[{clockwise:true},-1],[{clockwise:false},1]]) {
    for (const reverse of [false,true]) {
      const graph={sources:[source],edges:[{from:0,to:1,uses:[{source:0,reverse}]}]}
      const k=(reverse?-turn:turn)*min
      // The midpoint sagitta is exactly MIN_VALUE²/2.
      const peak=dyadic(1,-2149)
      assert.deepEqual(check(graph,base,span(points,k),peak),peak)
      for (const wrong of [0,-k])
        assert.throws(()=>recoveryDrift(graph,base,span(points,wrong),zero),/source turn/)
    }
  }
  const line={sources:[{bulge:0}],edges:[{from:0,to:1,uses:[{source:0,reverse:true}]}]}
  for (const k of [min,-min]) {
    assert.throws(()=>recoveryDrift(line,base,span(points,k),zero),/source turn/)
    for (const wrong of [0,-k])
      assert.throws(()=>recoveryDrift(single,span(points,k),span(points,wrong),zero),/arc direction/)
  }
})

test('either half of a split arc witnesses underflow and replay binds drift to the submitted move',()=>{
  // A vertical stem meets the arc at its exact midpoint (0,-min).
  // Both half arcs have bulge magnitude min/(1+sqrt(1+min²)) < min/2.
  const raw=[[-1,0,min,1,0],[0,-min,0,0,-1]]
  const point=(x,y)=>({x:String(x),y:String(y),u:'0',v:'0',r:'0',w:'1'})
  const edge=(from,to,source,reverse=false)=>({from,to,uses:[{source,reverse}]})
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:-1074,
    sources:raw.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge})),
    points:[point(-S,0),point(0,-1),point(S,0),point(0,-S)],
    edges:[edge(0,1,0),edge(2,1,0,true),edge(1,3,1)],
    walks:[[0,3,2,4,5,1]],faces:[{shell:null,holes:[0]}]}
  const proof=auditRecovery(raw,graph)
  assert.deepEqual(replayRecovery(raw,graph,JSON.parse(JSON.stringify(proof))),proof)

  // Move just the free end of the stem, independently of the search.
  // The base error is bounded by (1+min)*min/4 on each half and zero
  // on the stem. Its new endpoint moves by min, more than either sagitta.
  const points=[[-1,0],[0,-min],[1,0],[min,-1]],bulges=[min,-min,0]
  const drift={extra:dyadic(1,-1074),upper:dyadic(5n*S+1n,-2150)}
  assert.deepEqual(check(graph,proof.base,{points,bulges},dyadic(S+1n,-2150)),drift.extra)
  const result={status:'certified',fixed:'unknown',moved:1,changed:2,tangents:'changed',drift,
    topology:{vertices:4,edges:3,halfEdges:6,walks:1,faces:1,components:1}}
  const submit={base:proof.base,witness:{reason:'bulge underflow',edge:0},block:null,
    assignment:{kind:'assigned',points},bulges,result}
  for (const id of [0,1]) {
    submit.witness.edge=id
    assert.deepEqual(replayRecovery(raw,graph,structuredClone(submit)),submit)
  }
  for (const field of ['extra','upper']) {
    const bad=structuredClone(submit)
    bad.result.drift[field].exponent--
    assert.throws(()=>replayRecovery(raw,graph,bad),/evidence mismatch/)
  }
  for (const wrong of [[2*min,-min,0],[min,0,0],[min,min,0],[min,-min,min]])
    assert.throws(()=>replayRecovery(raw,graph,{...submit,bulges:wrong}),/underflow or straight/)
})

test('drift rejects malformed bounds, geometry and edge references',()=>{
  const base=symmetric(1,1)
  for (const bad of [dyadic(0,-1),dyadic(2,-1),dyadic(-1,0),dyadic('01',0),
    dyadic(1,0.5),dyadic(1,2**53),{mantissa:1,exponent:0}])
    assert.throws(()=>recoveryDrift(single,base,base,bad),/upper bound/)
  for (const bad of [span([[0,0]],1),span([[0,0],[1]],1),span([[0,0],[1,NaN]],1),
    symmetric(1,Infinity),{points:base.points,bulges:[]}]) {
    assert.throws(()=>recoveryDrift(single,base,bad,zero))
    assert.throws(()=>recoveryDrift(single,bad,base,zero))
  }
  for (const to of [0,2,-1,0.5,'1'])
    assert.throws(()=>recoveryDrift({edges:[{from:0,to}]},base,base,zero),/edge/)
})
