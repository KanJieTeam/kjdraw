import assert from 'node:assert/strict'
import test from 'node:test'
import { polylineLength2 } from '../packages/kjdraw-sdk/src/index.js'

test('a positive arc correction above an exact midpoint changes the rounded total', () => {
  const n = 2 ** 53
  for (const b of [0.125, 2 ** -60, Number.MIN_VALUE]) {
    // The last arc is strictly longer than its unit chord even when
    // its individual binary64 length rounds to exactly one.
    const path = [[0, 0], { point: [n, 0], bulge: b }, [n, 1]]
    const reverse = [{ point: [n, 1], bulge: -b }, [n, 0], [0, 0]]
    assert.equal(polylineLength2(path), n + 2)
    assert.equal(polylineLength2(reverse), n + 2)
  }
  // With no nonzero arc the tie rounds back to the even bin.
  const degenerate = [[0, 0], { point: [n, 0], bulge: 1 }, [n, 0], [n, 1]]
  assert.equal(polylineLength2(degenerate), n)
})

test('closed contours include the final bulge without rounding each edge', () => {
  const tiny = Number.MIN_VALUE
  const path = [{ point: [0, 0], bulge: 1 }, { point: [tiny, 0], bulge: -1 }]
  // Each separate semicircle rounds up to 2*tiny. Together they
  // measure pi*tiny, which rounds to 3*tiny.
  assert.equal(polylineLength2(path), 2 * tiny)
  assert.equal(polylineLength2(path, { closed: true }), 3 * tiny)
  assert.equal(polylineLength2(path.slice().reverse(), { closed: true }), 3 * tiny)
})
