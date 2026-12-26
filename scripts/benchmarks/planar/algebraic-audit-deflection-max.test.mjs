import test from 'node:test'
import assert from 'node:assert/strict'
import {auditRounding,replayRounding} from './algebraic-audit-round.mjs'
import {maximumDeflection} from './algebraic-audit-deflection.mjs'
import {verifyMaximumDeflection} from './algebraic-audit-deflection-proof.mjs'

// Two lines in local coordinates (x measured in binary64 x steps,
// y in the smallest subnormal). The intersection is (3/17,1).
// Rounding x to zero turns the first line's initial piece vertical.
// The neighboring ray order and the single walk are unchanged.
for (const exp of [-960,-52,-23]) test('tiny vertex motion creates a near-right bend at x step 2^'+exp,()=>{
  const origin=3n<<51n,unit=2**exp,tick=Number.MIN_VALUE,D=1n<<BigInt(exp+1074)
  const X=i=>Number(origin+BigInt(i))*unit
  const p=(x,y,w=1n)=>({x:String((w*origin+BigInt(x))*D),y:String(w*BigInt(y)),
    u:'0',v:'0',w:String(w),r:'0'})
  const edge=(from,to,source)=>({from,to,uses:[{source,reverse:false}]})
  const raw=[[X(0),0,0,X(3),17*tick],[X(-1),51*tick,0,X(1),-34*tick]]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:-1074,
    sources:raw.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge})),
    points:[p(0,0),p(3,17),p(-1,51),p(1,-34),p(3,1,17n)],
    edges:[edge(0,4,0),edge(4,1,0),edge(2,4,1),edge(4,3,1)],
    walks:[[0,5,4,2,3,6,7,1]],faces:[{shell:null,holes:[0]}]}
  const proof=auditRounding(raw,graph)
  const {same,external}=proof.tangents.deflection
  assert.equal(external,null)
  assert.deepEqual(proof.projection.points[4],[X(0),tick])
  assert.equal(proof.tangents.counts.brokenJoins,2)
  assert.deepEqual(same.pair,[1,2])
  assert.equal(same.cross,String(3n*D/16n))
  assert.equal(same.dot,'1')
  // pi/2 - atan(16/(3D)), within 2^-100 radians of a right angle.
  assert.ok(16n<<100n < 3n*D)
  const {lo,hi,exponent}=same.radians
  assert.equal(exponent,-68)
  assert.ok(BigInt(lo)*10000n>15707n<<68n && BigInt(hi)*10000n<15708n<<68n)
  assert.deepEqual(replayRounding(raw,graph,structuredClone(proof)),proof)
})

// Test the angular search with unconstrained rational direction lists.
// Each item is an outgoing projected direction at the common vertex of
// a synthetic fan. Dummy twins at distinct leaves form singleton classes.
// Equal support ids give opposite original senses and equal curvature
// magnitudes. No embedding or rounding claim is made for these lists.
function fan(items) {
  const before=[],projected=[],carriers=[],original=[]
  for (const [i,[x,y,id=i]] of items.entries()) {
    const sense=carriers.includes(id)?-1:1
    carriers.push(id)
    before.push(sense,2*i+2)
    original.push({k:sense,n:BigInt(id+1),d:1n},{k:-sense,n:BigInt(id+1),d:1n})
    projected.push({x:BigInt(x)*BigInt(sense),y:BigInt(y)*BigInt(sense)},{x:0n,y:1n})
  }
  const output=maximumDeflection(before,projected,carriers)
  const verify=value=>verifyMaximumDeflection(before,original,projected,value)
  verify(output)
  return {output,verify}
}

test('a valid but submaximal pair and a missing category are rejected',()=>{
  const rays=[[1,0,0],[0,1,1],[-1,0,0],[1,-1,2]]
  const {output,verify}=fan(rays)
  assert.deepEqual([output.same.cross,output.same.dot],['0','-1'])
  assert.deepEqual([output.external.cross,output.external.dot],['1','-1'])
  const right=fan(rays.slice(0,2)).output.external
  assert.deepEqual([right.cross,right.dot],['1','0'])
  // The right angle with this very pair exists, but a 135 degree
  // deflection between different supports is worse.
  assert.throws(()=>verify({...output,external:right}),/exceeds maximum/)
  assert.throws(()=>verify({...output,external:null}),/deflection/)
  assert.throws(()=>verify({...output,same:null}),/exceeds maximum/)
  assert.throws(()=>verify({external:output.same,same:output.external}),/class/)
})

test('duplicate directions, branch cuts and excluded antipodes match exhaustive order',()=>{
  // Compare every pair by cos(theta), using integer squared norms.
  // Coordinates are already aligned to the original representative.
  let seed=1931
  function roll(n) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed%n
  }
  const dirs=[[1,0],[0,1],[-1,0],[0,-1],[1,1],[2,-3],[-1,1],[2,1]]
  for (let iter=0;iter<100;iter++) {
    const length=3+roll(36),rays=[]
    for (let j=0;j<length;j++) {
      const [x,y]=iter%3?dirs[roll(dirs.length)]:[1+roll(7),roll(51)-25]
      rays.push([x,y,Math.floor(j/2)])
    }
    const {output}=fan(rays)
    for (const kind of ['same','external']) {
      const w=output[kind]
      const X=BigInt(w?.dot??1),Y=BigInt(w?.cross??0)
      let matches=0
      for (let i=1;i<length;i++) for (let j=0;j<i;j++) {
        const [x,y,a]=rays[i],[u,v,b]=rays[j]
        if ((kind==='same')!==(a===b)) continue
        const d=BigInt(x*u+y*v),s=BigInt(Math.sign(Number(d)))
        const size=BigInt((x*x+y*y)*(u*u+v*v))
        const diff=s-BigInt(Math.sign(Number(X))) || s*(d*d*(X*X+Y*Y)-size*X*X)
        assert.ok(diff>=0n)
        if (!diff) matches++
      }
      assert.ok(matches>0)
    }
  }
})
