import assert from 'node:assert/strict'
import {test} from 'node:test'
import {replay} from '../scripts/benchmarks/planar/algebraic-event-faults.mjs'

test('sweep certification binds verticals, poles and directed legs before contact checks',async()=>{
  const rows=await replay('js')
  assert.deepEqual(await replay('ts'),rows)
  assert.equal(rows.length,114)
  assert.equal(rows.filter(r=>r.reason==='reused turning event').length,6)
  assert.equal(rows.filter(r=>r.unsplit&&r.baseline==='accepted').length,36)
  assert.equal(rows.filter(r=>r.baseline==='accepted').length,90)
})
