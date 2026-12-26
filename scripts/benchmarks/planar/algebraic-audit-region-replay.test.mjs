import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {replay,replayRecord} from './algebraic-audit-replay.mjs'
import {verifyRegionSelection} from './algebraic-audit-region-proof.mjs'
import {regionCases} from './algebraic-audit-region-cases.mjs'

// Generate once. Only the offline reader and local winding equations
// see the proof mutations. The independent analytic table fixes the
// expected cells, simple loops and moving joins for every operation.
const lines=execFileSync(process.execPath,['algebraic-audit-regression.mjs','regions','--jsonl'],{
  cwd:new URL('.',import.meta.url),encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,
}).trimEnd().split(/\r?\n/)
const first=JSON.parse(lines[0])
const fixture=regionCases().next().value

test('the closed suite checks all four operations on six cuts in four directions',async()=>{
  const result=await replay(lines,['regions'],{coverage:true})
  assert.equal(result.replayed,96)
  assert.deepEqual(result.coverage.regions,{
    cases:96,faces:320,filled:128,loops:104,boundary:640,joins:176,
  })
  assert.equal(result.verified.regions,JSON.parse(lines.at(-2)).sha256)
  const substitute=structuredClone(first)
  substitute.request.operands[0].curves.reverse()
  assert.throws(()=>replayRecord(substitute,fixture),/region fixture mismatch/)
  const missing=structuredClone(first)
  delete missing.result
  await assert.rejects(replay(lines.with(0,JSON.stringify(missing)),['regions']),/invalid report record/)
})

test('signed jump verification rejects winding changes that preserve every selected face',()=>{
  const {request,result,evidence}=first
  const verify=proof=>verifyRegionSelection(request,result,proof)
  verify(evidence)
  assert.equal(request.operation,'union')
  assert.deepEqual(evidence.filledFaces,[1,2,3])
  for (let id=1;id<=3;id++) {
    const copy=structuredClone(evidence)
    const w=copy.windings[id],side=w[0]?0:1
    w[side]*=-1
    assert.throws(()=>verify(copy),/signed winding jump/)
  }
  const shift=structuredClone(evidence)
  for (const w of shift.windings) w[0]+=2
  assert.throws(()=>verify(shift),/winding exterior/)
})

test('loop steps reconstruct the exact moving joins and a zero set bound',()=>{
  const {request,result,evidence}=first
  assert.equal(evidence.joins.length,2)
  assert.notEqual(evidence.network.correspondence.upper.mantissa,'0')
  for (const [mutate,reason] of [
    [p=>p.boundary[0]^=1,/oriented boundary/],
    [p=>p.filledFaces.pop(),/face selection/],
    [p=>p.joins[0].incoming=p.joins[1].incoming,/boundary joins/],
    [p=>p.joins[1].outgoing^=1,/boundary joins/],
    [p=>p.joins.shift(),/boundary joins/],
    [p=>p.boundaryUpper=p.network.correspondence.upper,/boundary bound/],
    [p=>p.boundaryUpper.exponent--,/boundary bound/],
  ]) {
    const copy=structuredClone(evidence)
    mutate(copy)
    assert.throws(()=>verifyRegionSelection(request,result,copy),reason)
    assert.throws(()=>replayRecord({...first,evidence:copy},fixture),/region evidence mismatch/)
  }
  const short=structuredClone(result)
  short.loops[0].pop()
  assert.throws(()=>verifyRegionSelection(request,short,evidence),/loop cover/)
})
