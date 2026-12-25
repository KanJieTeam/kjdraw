import {seamCases,contact} from './major-seams.mjs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'

test('fixed split-arc, mirror and thin-tab witnesses',()=>{
  const cases=seamCases()
  const input=cases.map(f=>JSON.stringify(f.request)+'\n').join('')
  assert.equal(cases.length,222)
  assert.equal(new Set(cases.map(f=>f.request.id)).size,222)
  assert.equal(createHash('sha256').update(input).digest('hex'),
    'b8a8c73b04f4c0a708d778c197953b6b1d360223a5ae9d7bfaaa09b3df97f14f')
  for(const {request,expected} of cases){
    if(request.id.startsWith('cross-')&&request.operation==='intersection'){
      const [,p,q]=request.id.split('-')
      const [[x,y],[a],[,b]]=expected[0]
      assert.equal(Math.abs((x-a)*(y-b)),2**(-Number(p)-Number(q)))
    }
  }
})

test('exact support distinguishes contact, separation and a cut of the support line',()=>{
  const pairs=seamCases().filter(f=>f.plane)
  assert.equal(pairs.length,16)
  for(const {plane,expected} of pairs){
    const [A,B]=expected,[nx,ny]=plane
    const slide=d=>B.map(([x,y,k])=>[x+nx*d,y+ny*d,k])
    assert.equal(contact([A,B],plane),'both-on-support')
    assert.equal(contact([slide(2**-20),A],plane),'separated')
    assert.equal(contact([A,slide(-(2**-20))],plane),'not-certified')
  }
})

test('rounded subarcs can silently lose a point contact',()=>{
  const {plane,expected:[,B]}=seamCases().find(f=>f.request.id==='k2-s25-tangent-arcs-union')
  const broken=[[-100,75,0.6180339887498948],[-2.842170943040401e-14,-125,0.6180339887498948],[100,75,0]]
  assert.equal(contact([broken,B],plane),'separated')
})
