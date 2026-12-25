import assert from 'node:assert/strict'
import test from 'node:test'
import {cases} from './cases.mjs'
import {verify} from './verify.mjs'
import {runContourWasm} from '../../../packages/kjdraw-sdk/src/geometry/contour-wasm.js'

const fixtures = [...cases()]
test('fixture IDs are unique and result checks do not trust reported area', () => {
  assert.equal(new Set(fixtures.map(f=>f.request.id)).size,480)
  const f = fixtures.find(f=>f.request.id==='disk-0-5-union')
  const result = {id:f.request.id,area:f.expected.area,exteriors:1,holes:0,ok:true}
  assert.equal(verify(f,result).status,'unverified')
  const vertices = f.request.contours[0]
  result.contours = [{vertices,hole:false}]
  assert.equal(verify(f,result).status,'verified_checked')
  result.contours[0].vertices = vertices.map(([x,y,b])=>[x+1,y,b])
  assert.equal(verify(f,result).status,'silent_wrong')
  result.contours[0].vertices = vertices.map(([x,y])=>[x,y,0])
  assert.ok(verify(f,result).failures.includes('native arcs'))
})

test('a tangent walk is semantically acceptable but noncanonical', () => {
  const f = fixtures.find(f=>f.request.id==='disk-0-1-union')
  const [a,b] = f.request.contours
  const vertices = [a[0],a[1],b[1],b[0]]
  const result = {id:f.request.id,ok:true,area:f.expected.area,exteriors:1,holes:0,contours:[{vertices,hole:false}]}
  const verdict = verify(f,result,{canonical:true})
  assert.equal(verdict.status,'verified_checked')
  assert.deepEqual(verdict.canonicalFailures,['pinch'])
})

test('real diagnostic entry point carries a bounded precision report or an explicit refusal', async () => {
  const {id,...request} = fixtures[0].request
  const {validation} = await runContourWasm(request)
  assert.ok([2,3,4].includes(validation.escalationLevel))
  assert.ok(validation.maxTranslationError<=request.tolerance)
  await assert.rejects(runContourWasm({...request,contours:[]}),error=>
    error.details.code==='invalid_input' && error.details.status==='refused')
})

test('all analytic fixtures pass both geometry and canonical checks', async () => {
  for (const f of fixtures) {
    const {id,...request} = f.request
    const result = await runContourWasm(request)
    const holes = result.contours.filter(r=>r.hole).length
    const verdict = verify(f,{...result,id,ok:true,holes,exteriors:result.contours.length-holes},{canonical:true})
    assert.equal(verdict.status,'verified_checked',id)
    assert.deepEqual(verdict.canonicalFailures,[],id)
  }
})
