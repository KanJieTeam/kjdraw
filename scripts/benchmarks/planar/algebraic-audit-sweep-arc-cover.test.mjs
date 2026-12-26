import assert from 'node:assert/strict'
import {test} from 'node:test'
import {traceTrial,verifyTraceCover} from './algebraic-audit-sweep-trace-cover.mjs'
import {verifySeparation} from './algebraic-audit-sweep-hausdorff.mjs'

const copy=x=>JSON.parse(JSON.stringify(x))
function radius(m,e) {
  const bit=m&-m
  return {mantissa:String(m/bit),exponent:e+bit.toString(2).length-1}
}
function fixture(edges,e,flags=0) {
  const graph={edges:edges.map((_,i)=>({from:2*i,to:2*i+1}))}
  function make(drop) {
    const points=[],bulges=[]
    for (const [i,[a,b,k]] of edges.entries()) {
      const rev=flags&(1<<i)
      const pair=drop && !i?[edges[1][0],edges[1][0]]:rev?[b,a]:[a,b]
      points.push(...pair.map(pt=>pt.map(v=>v*2**e)))
      bulges.push(drop && !i?0:rev?-k:k)
    }
    return {points,bulges}
  }
  return [graph,make(false),make(true)]
}

// The upper source semicircle meets x=3 at (3,4), parameter 1/3.
// Center distances at that point are 65/4 and 17/2. Each varies
// monotonically in x in the opposite direction from the other.
// Choosing both target radii shorter or both longer by 5 yields
// outer or inner handoffs. The extreme tips have smaller errors.
function pair(inner,e,flags) {
  const tips=inner?[[-3,0],[24,0],[-34,0],[8.5,0]]:[[-24,0],[-1.5,0],[7,0],[14,0]]
  return fixture([[[-5,0],[5,0],-1],[tips[0],tips[1],-1],[tips[2],tips[3],-1]],e,flags)
}

for (const inner of [false,true]) test('nonconcentric '+(inner?'inner':'outer')+' handoff at 1/3',()=>{
  for (let flags=0;flags<8;flags++) for (const e of [-1073,0,1018]) {
    const [g,a,b]=pair(inner,e,flags)
    const side=(flags>>1)&1,images=side?[b,a]:[a,b]
    const out=traceTrial(g,...images,radius(5n,e))
    assert.equal(out.status,'covered')
    const proof=copy(out.proof)
    verifyTraceCover(g,...images,proof)
    assert.deepEqual(proof.sides[side][0].bands,flags&1?[[0,8,5]]:[[0,5,8]])
    const contact={side,edge:0,numerator:flags&1?-1:1,denominator:3}
    verifySeparation(g,...images,contact,proof.radius)
    const p=e?60n:100n
    const low=radius((5n<<p)-1n,e-Number(p)),high=radius((5n<<p)+1n,e-Number(p))
    const miss=traceTrial(g,...images,low)
    assert.equal(miss.status,'point')
    verifySeparation(g,...images,copy(miss.witness),low)
    const above=traceTrial(g,...images,high)
    assert.equal(above.status,'covered')
    verifyTraceCover(g,...images,copy(above.proof))
    proof.radius=low
    assert.throws(()=>verifyTraceCover(g,...images,proof),/unproved arc handoff/)
  }
})

test('a gap of less than one binary64 step invalidates an otherwise intact band',()=>{
  const [g,a,b]=pair(false,0,0)
  const proof=traceTrial(g,a,b,radius(5n,0)).proof
  function bad(bands,pattern) {
    const altered=copy(proof)
    altered.sides[0][0]={bands}
    assert.throws(()=>verifyTraceCover(g,a,b,altered),pattern)
  }
  bad([[0,8,5]],/unproved arc boundary/)
  bad([[0,5,5]],/unproved arc boundary/)
  bad([[0,5,9]],/invalid arc owner/)
  bad([[0,5,8,0]],/invalid arc band/)
  bad([[1,5,5]],/incomplete arc cover/)
  bad([[1,5,5],[0,5,8]],/misaligned arc band/)
  bad([[4097,5,8]],/invalid arc depth/)
  const low=radius((5n<<512n)-1n,-512)
  proof.radius=low
  assert.throws(()=>verifyTraceCover(g,a,b,proof),/unproved arc handoff/)
  const miss=traceTrial(g,a,b,low)
  assert.equal(miss.status,'point')
  assert.ok(BigInt(miss.witness.denominator)>1n<<500n)
  verifySeparation(g,a,b,copy(miss.witness),low)
})

// Rotate the radius-26 semicircle so that (0,26) occurs at 2/3.
// The targets are complete circles centered at (+/-13,0) of
// radius 13 sqrt(2). At x=0 the closest center is 13 sqrt(5)
// away. The other extreme at |x|=26 gives only 13 (sqrt(2)-1).
test('quartic contact on two irrational circles, independently bracketed',()=>{
  const [g,a,b]=fixture([[[-10,-24],[10,24],-1],...[1,-1].flatMap(k=>[
    [[-26,-13],[0,13],k],[[0,-13],[26,13],k],
  ])],0)
  for (const p of [64,128,256]) {
    const K=13n<<BigInt(p)
    let lo=0n,hi=K
    while (lo+1n<hi) {
      const m=(lo+hi)>>1n
      if ((3n*K*K-m*m)**2n>=8n*K*K*m*m) lo=m
      else hi=m
    }
    const low=radius(lo,-p),high=radius(hi,-p)
    const miss=traceTrial(g,a,b,low)
    assert.equal(miss.status,'point')
    verifySeparation(g,a,b,miss.witness,low)
    verifySeparation(g,a,b,{side:0,edge:0,numerator:2,denominator:3},low)
    const hit=traceTrial(g,a,b,high)
    assert.equal(hit.status,'covered')
    const proof=copy(hit.proof)
    verifyTraceCover(g,a,b,proof)
    proof.radius=low
    assert.throws(()=>verifyTraceCover(g,a,b,proof),/unproved arc/)
  }
})

// At (3,4) the distance to either vertical strip, or to either
// point (-1,1) and (6,0), is exactly 5. On the source semicircle
// each left target covers x<=3 and each right target covers x>=3.
// All the transforms are integral similarities with known scale.
test('point and line owners cannot hide a narrow gap on a circular source',()=>{
  const g={edges:[0,2,4].map(from=>({from,to:from+1}))}
  let rejected=0
  for (const [p,q,c] of [[3,4,5],[5,-12,13],[-8,15,17],[-7,-24,25]]) {
    for (const e of [-1074,-304,0,100,1014]) for (let i=0;i<4;i++) {
      const map=([x,y])=>[(p*x-q*y+15)*2**e,(q*x+p*y-37)*2**e]
      const tips=[...(i&1?[[-2,-10],[-2,10]]:[[-1,1],[-1,1]]),
        ...(i&2?[[8,10],[8,-10]]:[[6,0],[6,0]])]
      const a={points:[[-5,0],[5,0],...tips].map(map),bulges:[-1,0,0]}
      const b={points:[tips[0],tips[0],...tips].map(map),bulges:[0,0,0]}
      const d=BigInt(5*c),r=radius(d,e)
      const hit=traceTrial(g,a,b,r)
      assert.equal(hit.status,'covered')
      verifyTraceCover(g,a,b,copy(hit.proof))
      verifySeparation(g,a,b,{side:0,edge:0,numerator:1,denominator:3},r)
      const low=radius((d<<81n)-1n,e-81)
      const miss=traceTrial(g,a,b,low)
      assert.equal(miss.status,'point')
      verifySeparation(g,a,b,miss.witness,low)
      const forged=copy(hit.proof)
      forged.radius=low
      for (let l=0;l<9;l++) for (let h=0;h<9;h++) {
        forged.sides[0][0]={bands:[[0,l,h]]}
        assert.throws(()=>verifyTraceCover(g,a,b,forged),/unproved arc/)
        rejected++
      }
    }
  }
  assert.equal(rejected,6480)
})
