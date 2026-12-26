import assert from 'node:assert/strict'
import test from 'node:test'
import { polylineLength2 } from '../packages/kjdraw-sdk/src/index.js'
import { filteredLength } from '../packages/kjdraw-sdk/src/geometry/length-filter.js'

function measure(points, bulges) {
  return polylineLength2(points.map((point, i) => ({ point, bulge: bulges[i] })))
}

test('mixed-path filter agrees with independently rounded minor and major arc lengths', () => {
  const points = Array.from({ length: 129 }, (_, i) => [i, i % 2])
  // Sum sqrt(2) (1+b²) atan(b)/b for i=1..128 at 170 decimal digits.
  for (const [offset, expected] of [[0, 217.87460433709143], [1, 388.6849348511555]]) {
    const bulges = points.map((_, i) => (i % 2 ? -1 : 1) * (offset + (i + 1) / 128))
    assert.equal(filteredLength(points, bulges, false), expected)
    assert.equal(measure(points, bulges), expected)
    const reverse = bulges.slice(0, -1).reverse().map(b => -b).concat(0)
    assert.equal(measure(points.slice().reverse(), reverse), expected)
  }
})

test('rounding-boundary and range guards replay the entire mixed path', () => {
  const n = 2 ** 53
  const points = Array.from({ length: 64 }, () => [0, 0])
  points[62] = [n, 0]
  points[63] = [n, 1]
  for (const b of [2 ** -20, 2 ** -48, Number.MIN_VALUE]) {
    const bulges = points.map((_, i) => i === 62 ? b : 0)
    assert.equal(filteredLength(points, bulges, false), undefined)
    assert.equal(measure(points, bulges), n + 2)
  }
  points[62] = [2 ** 100, 0]
  points[63] = [2 ** 100, 1]
  const bulges = points.map((_, i) => i === 62 ? 1 : 0)
  assert.equal(filteredLength(points, bulges, false), undefined)
  assert.equal(measure(points, bulges), 2 ** 100)
  bulges[62] = NaN
  assert.throws(() => measure(points, bulges), /finite arc bulge/)
})
