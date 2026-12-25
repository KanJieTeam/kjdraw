import assert from 'node:assert/strict'
import test from 'node:test'
import {projection,runIdentities,measuredArea} from './identities.mjs'

test('support uses the native arc sweep, including clockwise and major arcs', () => {
  const o = 99000000
  const point = (x,y,bulge=0) => ({point:[o+x,-o+y,0],bulge})
  const lower = [point(-2,0,1),point(2,0)]
  const upper = [point(-2,0,-1),point(2,0)]
  assert.equal(measuredArea(lower),2*Math.PI)
  assert.equal(measuredArea(upper),-2*Math.PI)
  assert.equal(projection(lower,o,0,-1),2)
  assert.equal(projection(lower,o,0,1),0)
  assert.equal(projection(upper,o,0,-1),0)
  assert.equal(projection(upper,o,0,1),2)
  assert.equal(projection([point(-2,0,2),point(2,0)],o,0,-1),4)
  const translated = lower.map(({point:[x,y],bulge}) => ({point:[x+1,y,0],bulge}))
  assert.equal(projection(translated,o,1,0)-projection(lower,o,1,0),1)
})

test('Track E uses both coordinate frames and partitions all actual operations', async () => {
  const {rows,summary,wasmSha256} = await runIdentities()
  assert.match(wasmSha256,/^[0-9a-f]{64}$/)
  assert.equal(summary.cases,60)
  assert.equal(new Set(rows.map(r=>r.id)).size,summary.cases)
  assert.equal(summary.checked+summary.refused+summary.failed+summary.errors,summary.cases)
  assert.equal(summary.operations,450)
  assert.equal(summary.failed+summary.errors,0,summary.firstFailureId)
  assert.ok(summary.maxLengthErrorMm<=1e-7)
  assert.ok(Number.isFinite(summary.maxAreaErrorMm2))
  for (const row of rows) {
    // Rounded crescent endpoints can leave an uncertain contact. Accept a
    // future verified empty result as well as the current explicit refusal.
    if (row.status==='refused') {
      assert.equal(row.id,'lens-99000000-16-exclusion')
      assert.equal(row.stage,'reintersect B')
      assert.match(row.reason,/Contour operation refused:/)
      continue
    }
    assert.equal(row.status,'verified_checked',row.id)
    if (row.path==='algebra') {
      assert.ok(row.checksPassed.includes('inclusion-exclusion'))
      assert.ok(row.checksPassed.includes('scaled area'))
      assert.ok(row.checksPassed.includes('subtract AA empty'))
    } else if (row.path==='opening') {
      assert.ok(row.checksPassed.includes('complete erosion empty'))
      assert.ok(row.checksPassed.includes('opening loses area'))
    } else if (row.path==='exclusion') {
      assert.ok(row.checksPassed.includes('reintersect B empty'))
    } else {
      assert.equal(row.operations,15)
      assert.equal(row.steps.length,12)
      assert.ok(row.checksPassed.includes('rotate 90 boundary'))
      assert.ok(row.checksPassed.includes('rotate -90 boundary'))
      assert.ok(row.checksPassed.includes('offset 12 retains arcs'))
    }
  }
})

test('identity case IDs replay the same seeded chain without a report file', async () => {
  const id = 'half-disk-99000000-2-chain'
  const a = await runIdentities(id)
  const b = await runIdentities(id)
  assert.equal(a.summary.cases,1)
  assert.equal(a.summary.checked,1)
  assert.equal(a.rows[0].id,id)
  assert.deepEqual(a,b)
  await assert.rejects(runIdentities('unknown'),/Unknown Track E identity case/)
})
