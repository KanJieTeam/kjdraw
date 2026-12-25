import assert from 'node:assert/strict'
import {test} from 'node:test'
import {summarize} from './native.mjs'

function input() {
  return ['kjdraw','cavalier','cavalier-local'].map(engine=>({engine,tracks:{},
    rows:['A','B'].flatMap(track=>Array.from({length:20},(_,i)=>({
      track,id:track+i,status:'verified_checked',canonicalFailures:[],
      nanos:[100,(i+1)*1000,50000],medianNs:(i+1)*1000
    })))
  }))
}

test('distinguishes nearest-rank case medians from all timed calls',()=>{
  const result = summarize(input())
  for (const {caseMedians,calls} of Object.values(result.A.timings)) {
    assert.deepEqual(caseMedians,{n:20,medianUs:10,p95Us:19})
    assert.deepEqual(calls,{n:60,medianUs:10,p95Us:50})
  }
})

test('the paired sample omits a failed ID for every engine, keeping coverage separate',()=>{
  const reports = input()
  reports[0].rows[0].canonicalFailures.push('pinch')
  reports[1].rows[1].status = 'silent_wrong'
  reports[2].rows[2] = {track:'A',id:'A2',status:'refused'}
  reports[0].rows[3].status = 'unverified'
  reports[1].rows.reverse()
  const paired = summarize(reports)
  assert.deepEqual(paired.A.ids,Array.from({length:16},(_,i)=>'A'+(i+4)))
  assert.equal(paired.B.n,20)
  for (const {caseMedians,calls} of Object.values(paired.A.timings)) {
    assert.deepEqual(caseMedians,{n:16,medianUs:12,p95Us:20})
    assert.equal(calls.n,48)
  }
  assert.equal(reports[0].tracks.A.canonicalFailures,1)
  assert.equal(reports[0].tracks.A.unverified,1)
  assert.equal(reports[0].tracks.A.checkedTiming.caseMedians.n,18)
  assert.equal(reports[1].tracks.A.wrong,1)
  assert.equal(reports[2].tracks.A.refused,1)
})

test('empty intersection has no latency estimate',()=>{
  const reports = input()
  for (const row of reports[2].rows) row.status='silent_wrong'
  const paired = summarize(reports)
  assert.deepEqual(paired.A.timings.kjdraw.caseMedians,{n:0,medianUs:null,p95Us:null})
  assert.deepEqual(paired.B.timings.cavalier.calls,{n:0,medianUs:null,p95Us:null})
})

test('missing engines and duplicate or missing IDs invalidate the comparison',()=>{
  assert.throws(()=>summarize(input().slice(1)),/engine/)
  const reports = input()
  reports[1].rows[0].id = 'A1'
  assert.throws(()=>summarize(reports),/fixture ID/)
  reports[1].rows.pop()
  reports[1].rows[0].id = 'A0'
  assert.throws(()=>summarize(reports),/fixture ID/)
})
