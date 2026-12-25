import assert from 'node:assert/strict'
import {test} from 'node:test'
import {multiCases,prove} from './writeback-multi.mjs'

// Mimic a curved exterior by placing a small outward arc on the far
// edge of each rectangle. The near side and its clearance remain exact.
const ring=vertices=>({vertices:vertices.map(([x,y,k],i)=>[x,y,i===2?1/16:k]),hole:false,area:1})

test('multi-island groups have pairwise strict separators in every test frame',()=>{
  let cases=0
  for(const f of multiCases()){
    const rings=f.request.contours.map(ring)
    const witnesses=prove(f,rings.reverse())
    assert.equal(witnesses.filter(Boolean).length,f.family==='three'?3:1)
    cases++
  }
  assert.equal(cases,2304)
})

test('a missing remote ring or a gap closed by a second group fails the witness',()=>{
  const [third,three]=multiCases()
  const missing=third.request.contours.slice(0,2).map(ring)
  assert.throws(()=>prove(third,missing),/changed ring count/)
  const merged=three.request.contours.map(ring)
  merged[3].vertices=merged[3].vertices.map(([x,y,k])=>[x,y-1,k])
  assert.throws(()=>prove(three,merged),/cannot certify gap/)
  const collapsed=three.request.contours.map(ring)
  collapsed[5].vertices=collapsed[1].vertices
  assert.throws(()=>prove(three,collapsed),/lost pair/)
})
