import assert from 'node:assert/strict'
import {test} from 'node:test'
import {chordLengths} from './algebraic-audit-sweep-lengths.mjs'

// Signed one-based chord names keep the witness independent of half-edge encoding.
const reverse=walk=>walk.toReversed().map(h=>-h)

function solve(directions,walks,target,compact) {
  const encoded=walks.map(w=>w.map(h=>h>0?2*h-2:-2*h-1))
  return Array.from(chordLengths(directions,encoded,target,compact))
}

function expectPrimitive(directions,walks,expected,scale=1) {
  const steps=directions.map(([x,y],i)=>{
    const k=expected[i]
    assert.ok(k>0n)
    return [BigInt(x)*k,BigInt(y)*k]
  })
  for (const walk of walks) {
    let x=0n,y=0n
    for (const h of walk) {
      const [dx,dy]=steps[Math.abs(h)-1]
      x+=h>0?dx:-dx
      y+=h>0?dy:-dy
      // Every visited vertex has an exact binary64 representation.
      assert.equal(BigInt(Number(x)),x)
      assert.equal(BigInt(Number(y)),y)
    }
    assert.deepEqual([x,y],[0n,0n],'open witness '+walk)
  }
  const target=steps.map(([x,y])=>scale*Math.hypot(Number(x),Number(y)))
  for (const compact of [false,true])
    assert.deepEqual(solve(directions,walks,target,compact),[expected],
      'primitive solution for '+walks.join(' / ')+' compact='+compact)
  return target
}

for (const m of [2002,2**45,2**52+1]) {
  test('thin right triangle with long leg '+m+' has a unique primitive closure',()=>{
    // The short leg is below 0.0005 of the span even at the exact target.
    expectPrimitive([[1,0],[0,1],[-m,-1]],[[1,2,3]],[BigInt(m),1n,1n])
  })
}

test('reversed thin triangle retains its ratio through redundant walk equations',()=>{
  const m=2**45
  // Store the closing chord and the long leg backwards, with the long leg last.
  const dirs=[[m,1],[0,1],[-1,0]]
  const face=[-3,2,-1]
  const back=reverse(face)
  const twice=[...face,...face]
  expectPrimitive(dirs,[back],[1n,1n,BigInt(m)])
  expectPrimitive(dirs,[twice,[2,-1,-3],back,reverse(twice),face],[1n,1n,BigInt(m)])
})

test('rotated right triangles recover nonunit multipliers on both sides of the length floor',()=>{
  // Rotate and scale (m,0),(0,3),(-m,-3) by 2+i. The last direction
  // reduces by five. The coprime legs force the primitive ratio m:3:5.
  for (const m of [5999,6004,2**45+2]) {
    const dirs=[[2,1],[-1,2],[(3-2*m)/5,-(m+6)/5]]
    expectPrimitive(dirs,[[1,2,3]],[BigInt(m),3n,5n],7)
  }
})

test('four thin triangles share one scale across three internal chords',()=>{
  const m=2**45
  // From the origin the rim vertices are (m,0), (m,1), (m-2,2),
  // (m-8,4), (m-24,8). Each triangle fixes the next spoke and rim step.
  const dirs=[[1,0],[0,1],[m,1],[-2,1],[m/2-1,1],[-3,1],[m/4-2,1],[-4,1],[m/8-3,1]]
  const faces=[[1,2,-3],[3,4,-5],[5,6,-7],[7,8,-9]]
  const rim=[9,-8,-6,-4,-2,-1]
  const expected=[BigInt(m),1n,1n,1n,2n,2n,4n,4n,8n]
  const target=expectPrimitive(dirs,faces,expected)
  expectPrimitive(dirs,[rim,[1,2,4,-5],[5,6,8,-9],...faces.map(reverse)],expected)
  // Only the second face traverses spoke 3 the wrong way. Its three
  // x displacements would all be negative for strictly positive lengths.
  const broken=faces.with(1,[-3,4,-5])
  for (const compact of [false,true])
    assert.deepEqual(solve(dirs,broken,target,compact),[])
})

test('a sign error on any single thin triangle chord precludes strict positivity',()=>{
  const m=2**45
  const dirs=[[1,0],[0,1],[-m,-1]]
  const target=[m,1,Math.hypot(m,1)]
  // Flipping one chord forces either a=-m*c or b=-c.
  for (const walk of [[-1,2,3],[1,-2,3],[1,2,-3]])
    for (const compact of [false,true])
      assert.deepEqual(solve(dirs,[walk],target,compact),[],'wrong sign '+walk)
})
