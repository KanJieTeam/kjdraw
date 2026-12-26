import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { extraArcContacts, extraJoinContacts } from './offset-chain-audit.mjs'

// Two independent necks close at (0,20) and (20,0). The old output
// had another crossing less than 5e-15 from the first shared tip.
const bent = [
  [20, -15, 0.75], [65, 0, 0.75], [20, 15, 0.07106781186547524],
  [15, 20, 0.75], [0, 65, 0.75], [-15, 20, 0.45641201076487947],
  [-17.677669529663692, -17.677669529663685, 0.45641201076487947],
]

test('a circular junction must not cross its own closing arc', async () => {
  const vertices = bent.map(([x, y, bulge]) => ({ point: [x, y, 0], bulge }))
  const contours = [{ closed: true, vertices }]
  assert.deepEqual(extraArcContacts(contours), [])
  for (const d of [14.9, 15, 15.1]) {
    const out = await computePlanarContours({ operation: 'offset', contours, distance: -d, tolerance: 1e-7 })
    assert.equal(out.contours.length, d < 15 ? 1 : 3)
    assert.deepEqual(extraArcContacts(out.contours), [])
  }
})

test('the two neighboring binary64 quarter turns differ at a returning line', () => {
  const ring = bulge => [{ closed: true, vertices: [
    { point: [32, 1, 0], bulge: 0 }, { point: [35, 5, 0], bulge: 0 },
    { point: [31, 8, 0], bulge },
  ] }]
  assert.ok(extraJoinContacts(ring(-0.4142135623730951)).length > 0)
  assert.deepEqual(extraJoinContacts(ring(-0.41421356237309503)), [])
})
