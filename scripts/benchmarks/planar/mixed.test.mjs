import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import test from 'node:test'
import {mixedCases} from './mixed-cases.mjs'
import {exitCode,judge} from './mixed-check.mjs'

test('the public corpus is stable, non-convex and exactly translated', () => {
  const fixtures = [...mixedCases()]
  assert.equal(fixtures.length,216)
  const digest = createHash('sha256').update(fixtures.map(f=>JSON.stringify(f.request)+'\n').join('')).digest('hex')
  assert.equal(digest,'d4d06c22b6d788cfebe65106082647aacc3867bd591da5eb423f0383fc64101c')
  assert.deepEqual([...mixedCases(20261225,1)],fixtures.slice(0,6))
  assert.notDeepEqual([...mixedCases(20261226,1)][0].request.contours,fixtures[0].request.contours)
  assert.equal(new Set(fixtures.map(({request})=>request.id)).size,216)
  const sizes = new Set()
  for (let i=0; i<fixtures.length; i+=6) {
    const local = fixtures[i].request.contours
    for (const {origin,request} of fixtures.slice(i,i+6)) {
      const shifted = request.contours.map(ring => ring.map(([x,y,k]) => [x-origin,y+origin,k]))
      assert.deepEqual(shifted,local)
    }
    for (const ring of local) {
      sizes.add(ring.length)
      const [[x,y,k],[u,v,b],[r,s]] = ring
      assert.equal(k,0)
      assert.equal(b,0)
      assert.ok((u-x)*(s-v)-(v-y)*(r-u) < 0)
      assert.ok(ring.some(v=>v[2]>0) && ring.some(v=>v[2]<0))
    }
  }
  assert.deepEqual([...sizes].sort((a,b)=>a-b),[32,64,128])
})

const circle = x => [[x-1,0,1],[x+1,0,1]]
const request = {id:'test',tolerance:1e-7,contours:[circle(0),circle(0)],operation:'union'}
const result = x => ({area:Math.PI,contours:[{hole:false,vertices:circle(x)}]})
const ref = {id:'test',ok:true,exteriors:1,holes:0,...result(0)}

test('curve checks catch equal-area displacement and bogus reported area', () => {
  assert.equal(exitCode(judge(request,ref,result(0))),0)
  const moved = judge(request,ref,result(0.00001))
  assert.equal(exitCode(moved),1)
  assert.deepEqual(moved.errors.mismatch,['engine to CGAL','CGAL to engine'])
  assert.deepEqual(judge(request,ref,{...result(0),area:0}).errors.mismatch,['area'])
  const changed = result(0)
  changed.contours[0].vertices[1][2] = 0.99
  assert.ok(judge(request,ref,changed).errors.mismatch.includes('area'))
})

test('a missing component fails reverse probes even when forward probes pass', () => {
  const pair = {...ref,area:2*Math.PI,exteriors:2,contours:[...ref.contours,...result(4).contours]}
  const verdict = judge(request,pair,result(0))
  assert.ok(verdict.forward <= request.tolerance && verdict.reverse > 1)
  assert.deepEqual(verdict.errors.mismatch,['topology','area','CGAL to engine'])
})

test('oracle protocol errors and engine failures have independent nonzero exit bits', () => {
  for (const bad of [{...ref,ok:false},{...ref,id:'different'},{...ref,area:NaN},{...ref,contours:[]}]) {
    assert.equal(exitCode(judge(request,bad,result(0))),2)
    assert.equal(exitCode(judge(request,bad,{refusal:'precision exhausted'})),3)
  }
  for (const bad of [{refusal:'precision exhausted'},{error:'trap'},{...result(0),area:NaN},{}]) {
    assert.equal(exitCode(judge(request,ref,bad)),1)
  }
  assert.throws(()=>[...mixedCases(-1,1)])
  assert.throws(()=>[...mixedCases(0,0)])
})
