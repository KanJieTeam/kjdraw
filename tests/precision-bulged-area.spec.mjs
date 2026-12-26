import assert from 'node:assert/strict'
import test from 'node:test'
import { bulgeSegmentMetrics, entityArea2, polylineArea2, polylineLength2 } from '../packages/kjdraw-sdk/src/index.js'

test('shallow bulges retain signed segment area after exact translation', () => {
  // For chord c and small b the signed area is c²(b/3 + b³/15 + O(b⁵)).
  // These powers make the cubic correction too small to change rounding.
  for (const origin of [0, 2 ** 28, 2 ** 51]) {
    const point = [origin, -origin], end = [origin + 2 ** 28, -origin]
    for (const sign of [1, -1]) {
      for (const [magnitude, area] of [[2 ** -30, 2 ** 26 / 3], [2 ** -52, 16 / 3], [1e-8, 240191980.12642646]]) {
        const bulge = sign * magnitude
        const vertices = [{ point, bulge }, end]
        assert.equal(bulgeSegmentMetrics(point, end, bulge).segmentArea, sign * area)
        assert.equal(polylineArea2(vertices), sign * area)
        assert.equal(entityArea2({ type: 'LWPOLYLINE', vertices, closed: true }).value, sign * area)
      }
    }
  }
})

test('segment area is independent of representability of squared radius and chord', () => {
  const chord = 2 ** 537, b = Number.MIN_VALUE
  const arc = bulgeSegmentMetrics([0, 0], [chord, 0], b)
  assert.equal(arc.segmentArea, 1 / 3)
  assert.equal(arc.length, chord)
  assert.equal(arc.sweep, 4 * b)
  assert.equal(bulgeSegmentMetrics([0, 0], [2 ** -600, 0], 2 ** 600).segmentArea, Math.PI / 16)
  assert.equal(bulgeSegmentMetrics([0, 0], [1, 0], -b).segmentArea, -0)
})

test('cancellation occurs before rounding each bulged edge', () => {
  for (const exponent of [100, 500, 600]) {
    const a = 2 ** exponent, h = 1 / a
    const ring = [{ point: [0, 0], bulge: 1 }, [a, 0], { point: [a, h], bulge: -1 }, [0, h]]
    for (let i = 0; i < ring.length; i++) {
      assert.equal(polylineArea2(ring.slice(i).concat(ring.slice(0, i))), 1)
    }
  }
  const b = 2 ** -30, previous = b - 2 ** -83
  assert.equal(polylineArea2([{ point: [0, 0], bulge: b }, { point: [2 ** 28, 0], bulge: -previous }]), 2 ** -27 / 3)
})

test('unrepresentable area refuses independently of length', () => {
  const a = 2 ** 600
  const vertices = [{ point: [0, 0], bulge: 1 }, [a, 0]]
  assert.throws(() => polylineArea2(vertices), /binary64/)
  assert.equal(polylineLength2(vertices), a * Math.PI / 2)
  assert.throws(() => polylineArea2([{ point: [0, 0], bulge: NaN }, [1, 1]]), /finite arc bulge/)
})
