import test from 'node:test'
import assert from 'node:assert/strict'
import {runChain} from './chain.mjs'

test('chained offsets, clips and unions retain the left arcs through 100 rounds',async()=>{
  const a=await runChain(99000000,2026)
  assert.equal(a.status,'verified_checked')
  assert.equal(a.operations,300)
  assert.equal(a.history.length,100)
  assert.ok(a.maxLengthErrorMm<=1e-7)
})

test('the chain stops at the first lost boundary and records the offending input',async()=>{
  const r=await runChain(0,9973,100,async()=>({contours:[]}))
  assert.equal(r.status,'silent_wrong')
  assert.equal(r.round,1)
  assert.equal(r.operation,'offset')
  assert.equal(r.request.contours.length,1)
  await assert.rejects(runChain(0,0,101),/Invalid/)
})
