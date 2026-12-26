import assert from 'node:assert/strict'
import test from 'node:test'
import { closestPointOnCircle2 as closest, KJTolerance, KJValidationError } from '../packages/kjdraw-sdk/src/index.js'

for (const radius of [49, 49 * 2 ** 60, 1e200]) {
  test(`closestPointOnCircle2 preserves an on-circle point at x = ${radius}`, () => {
    const result = closest([radius, 0], [0, 0], radius)
    assert.deepEqual(result.point, [radius, 0])
    assert.equal(result.distance, 0)
    assert.equal(result.angle, 0)
  })
}

test('a translated 3-4-5 projection rounds coordinates independently of the inside distance', () => {
  const c = 2 ** 52
  const result = closest([c + 3, c + 4], [c, c], 6)
  // At unit spacing the offsets (18/5, 24/5) round to (4, 5).
  // The radial gap is 6 - 5, even though the rounded point is sqrt(2) away.
  assert.deepEqual(result.point, [c + 4, c + 5])
  assert.equal(result.distance, 1)
})

test('a point just outside a unit circle retains the tiny x offset and radial gap', () => {
  const y = 2 ** -40
  const result = closest([0, y], [-1, 0], 1)
  // sqrt(1 + y²) - 1 and 1 - 1/sqrt(1 + y²) both round to y²/2.
  // Their corrections are smaller than y⁴ = 2^-160.
  const gap = 2 ** -81
  assert.deepEqual(result.point, [-gap, y])
  assert.equal(result.distance, gap)
})

test('opposite signs can overflow the radial difference while both outputs stay finite', () => {
  const s = 2 ** 1021
  // The y difference is 2^1024. The origin bisects this scaled 6-8-10 triangle's hypotenuse.
  const result = closest([3 * s, 4 * s], [-3 * s, -4 * s], 5 * s)
  assert.deepEqual(result.point, [0, 0])
  assert.equal(result.distance, 5 * s)
})

test('the smallest positive radius preserves both nonzero components after rounding', () => {
  const r = Number.MIN_VALUE
  const result = closest([3, 4], [0, 0], r)
  // Both 3r/5 and 4r/5 round up to r.
  assert.deepEqual(result.point, [r, r])
  assert.equal(result.distance, 5)
})

test('the center and nearby points use +x and measure distance to that selected point', () => {
  const u = 2 ** -32
  const center = [1, -1]
  const query = [1, -1 + 3 * u]
  const point = [1 + 4 * u, -1]
  assert.deepEqual(closest(center, center, 4 * u), { point, distance: 4 * u, angle: 0 })
  // The default tolerance includes 3u. The distance to the +x point is the 3-4-5 hypotenuse.
  assert.deepEqual(closest(query, center, 4 * u), { point, distance: 5 * u, angle: 0 })
})

test('the +x fallback compares radial length to the inclusive tolerance threshold', () => {
  const u = 2 ** -20
  const project = absolute => closest([0, 3 * u], [0, 0], 4 * u, new KJTolerance({ absolute }))
  assert.deepEqual(project(3 * u), { point: [4 * u, 0], distance: 5 * u, angle: 0 })
  assert.deepEqual(project(2 * u), { point: [0, 4 * u], distance: u, angle: Math.PI / 2 })
})

test('infinite coordinates and invalid radii raise KJValidationError', () => {
  assert.throws(() => closest([Infinity, 0], [0, 0], 1), KJValidationError)
  assert.throws(() => closest([1, 0], [0, -Infinity], 1), KJValidationError)
  for (const radius of [Infinity, -Infinity, -1]) {
    assert.throws(() => closest([1, 0], [0, 0], radius), KJValidationError, `radius = ${radius}`)
  }
})

test('an unrepresentable closest coordinate raises KJValidationError', () => {
  const r = 2 ** 1023
  // The projected x is 2^1024, while the distance is only 2^971.
  assert.throws(() => closest([Number.MAX_VALUE, 0], [r, 0], r), KJValidationError)
})

test('an unrepresentable distance raises KJValidationError even with a finite projection', () => {
  const max = Number.MAX_VALUE
  // The projected x is -max/2 and the distance is 3max/2.
  assert.throws(() => closest([max, 0], [-max, 0], max / 2), KJValidationError)
})
