import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const tolerance = 1e-7
const X = 5e8, Y = 2e7, width = 64, pairs = 15
const U = 2 ** -24, V = 2 ** -28
const tick = 2 ** -53, heightTicks = 27893494
const ring = row => ({
  closed: true,
  vertices: row.map(([x, y]) => ({ point: [X + x, y, 0], bulge: 0 })),
})

function sample(ticks = heightTicks) {
  const h = ticks * tick, H = 1 - h, top = Y + 2 * pairs
  const a = [
    [-3,-1], [width,-1], [width,top+2], [0,top+2], [0,1],
    [6,H], [0,-h], [-1,H], [-3,H],
  ]
  const b = [[-8,0], [width+2,0], [width+2,top], [width,top]]
  for (let i = pairs - 1; i >= 0; --i) b.push([-U,Y+2*i+1], [width,Y+2*i])
  b.push([width,H], [-8,H])
  return { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }
}

// The two cuts at y=0 lie at X-h and X+6h. Moving the latter to X+U
// costs less than moving the former to X-U. The other 15 pairs have
// ordinates y+1 ± U/(width+U), each less than V/2 from the same float.
// Either member can take the shared float, with total displacement V.
function witness(ticks, upper) {
  const H = 1 - ticks * tick
  const rows = [
    [[U,0], [width,0], [width,H], [6,H]],
    [[-3,0], [0,0], [-1,H], [-3,H]],
  ]
  for (let i = 0; i < pairs; ++i) {
    const y = Y + 2 * i, low = upper ? y + 1 : y + 1 - V
    rows.push([[width,y], [width,y+2], [0,low+V], [0,low]])
  }
  return rows.map(row => ({ ...ring(row), hole: false }))
}

// Count the minimum possible L1 cost in exact 2^-53 units.
const minimumTicks = ticks => pairs * (V / tick) + U / tick - 5 * ticks
function checkCost(proof, ticks) {
  assert.equal(proof.status, 'verified_checked', proof.reason)
  const { n, d } = proof.cumulativeDistanceUpper
  assert.equal(BigInt(n) * (1n << 53n), BigInt(d) * BigInt(minimumTicks(ticks)))
}

test('both assignments of the 15 competing pairs replay within the cumulative limit', async () => {
  const graph = await computeAlgebraicBoolean(sample())
  assert.equal(graph.loops.length, 17)
  assert.equal(graph.points.length, 54)
  assert.ok(minimumTicks(heightTicks) * tick < tolerance)
  for (const upper of [false, true]) {
    const actual = witness(heightTicks, upper)
    checkCost(checkRoundingReplay(graph, actual, tolerance, 'cumulative'), heightTicks)
  }
})

for (const reverse of [false, true]) {
  test(`SDK finds 17 world rings under the tight cumulative budget, reversed=${reverse}`, async () => {
    const input = sample()
    if (reverse) {
      input.contours.reverse()
      for (const contour of input.contours) contour.vertices.reverse()
    }
    const result = await computePlanarContourApproximation(input, reverse ? { budget: 'cumulative' } : {})
    assert.equal(result.status, 'verified_checked', result.reason)
    assert.equal(result.tolerance, tolerance)
    assert.equal(result.budget, 'cumulative')
    assert.equal(result.contours.length, 17)
    // Any combination of the legal assignments may be returned. Rebuild
    // the source graph and certify the actual directed rings and bounds.
    const graph = await computeAlgebraicBoolean(input)
    const proof = checkRoundingReplay(graph, result.contours, tolerance, 'cumulative')
    assert.equal(proof.status, 'verified_checked', proof.reason)
    for (const key of ['maxDistanceUpper', 'cumulativeDistanceUpper', 'symmetricDifferenceUpper']) {
      assert.deepEqual(result[key], proof[key])
    }
  })
}

test('one tick less height puts the minimum cumulative cost above 1e-7', async () => {
  const ticks = heightTicks - 1
  const input = sample(ticks)
  const graph = await computeAlgebraicBoolean(input)
  assert.ok(minimumTicks(ticks) * tick > tolerance)
  for (const upper of [false, true]) {
    const actual = witness(ticks, upper)
    checkCost(checkRoundingReplay(graph, actual, tolerance, 'boundary'), ticks)
    assert.deepEqual(checkRoundingReplay(graph, actual, tolerance, 'cumulative'),
      { status: 'refused', reason: 'unverified-replay' })
  }
  assert.deepEqual(await computePlanarContourApproximation(input), { status: 'refused', reason: 'tolerance' })
})
