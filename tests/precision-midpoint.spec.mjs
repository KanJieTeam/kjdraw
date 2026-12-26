import assert from 'node:assert/strict'
import test from 'node:test'
import { midpoint2 } from '../packages/kjdraw-sdk/src/index.js'

test('midpoints avoid overflow without halving subnormal operands first', () => {
  const m = Number.MAX_VALUE, t = Number.MIN_VALUE
  assert.deepEqual(midpoint2([m, t], [m, t]), [m, t])
  assert.deepEqual(midpoint2([-m, -t], [-m, -t]), [-m, -t])
  assert.deepEqual(midpoint2([1e308, 0], [1e308, 1]), [1e308, 0.5])
  assert.deepEqual(midpoint2([-m, t], [m, 2 * t]), [0, 2 * t])
  assert.throws(() => midpoint2([Infinity, 0], [0, 0]), /finite/)
})
