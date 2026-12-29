import test from 'node:test'
import assert from 'node:assert/strict'
import {replay} from '../scripts/benchmarks/planar/algebraic-exterior-walk.mjs'

test('leftmost germs, interior arc poles and delivered topology agree in both directions',async()=>{
  const rows=await replay('js')
  assert.equal(rows.length,16)
  assert.ok(rows.every(r=>r.replaced===3))
  assert.ok(rows.filter(r=>r.id==='nested').every(r=>r.rotations===4&&r.cycles===4))
})
