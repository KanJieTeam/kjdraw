import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const scale = 1n << 29n
const ticks = x => BigInt(x * Number(scale))
const abs = x => x < 0n ? -x : x
const bits = new DataView(new ArrayBuffer(8))

function adjacent(x, direction) {
  assert.ok(x > 0 && Number.isFinite(x))
  bits.setFloat64(0, x)
  bits.setBigUint64(0, bits.getBigUint64(0) + direction)
  return bits.getFloat64(0)
}

// Only the translated axis moves. Its four off-grid cuts stay in one binade.
// Derive a lower bound directly from the input. The accepted SDK witness must
// attain it, including when two individually cheapest choices are incompatible.
function minimumTicks({ label, request }) {
  const [family, shift, , rotated] = label.split('/')
  const origin = Math.abs(Number(shift))
  const step = ticks(adjacent(origin, 1n) - origin)
  const heights = request.contours.flatMap(row =>
    row.vertices.map(({ point }) => Math.abs(point[rotated === 'true' ? 0 : 1])))
  const h = ticks(Math.min(...heights.filter(y => y > 0)))
  assert.ok(h > 0n && 2n * h <= step)

  if (family === 'cross') {
    // At y=0 the cuts -h and h cannot both take zero. Their minimum combined
    // cost is one step. At y=3 the separated cuts each cost at least h.
    return step + 2n * h
  }

  assert.equal(family, 'turn')
  assert.ok(2n * h < step)
  // The middle cuts (h,0) and (2h,4h) flank the fixed edge (0,-h) to (-2,-4).
  // Substituting either candidate x into its adjacent turn gives the two
  // determinants below. The two outer cuts each contribute at least h.
  function turnCost(exact, factor) {
    const det = x => (4n * scale - h) * x - factor * scale * h
    const costs = [0n, step].filter(x => det(x) * det(exact) > 0n).map(x => abs(x - exact))
    assert.ok(costs.length > 0)
    return costs.reduce((a, b) => a < b ? a : b)
  }
  return 2n * h + turnCost(h, 2n) + turnCost(2n * h, 10n)
}

function checkCost(proof, cost, tolerance) {
  assert.equal(proof.status, 'verified_checked', proof.reason)
  assert.equal(proof.budget, 'cumulative')
  assert.equal(proof.tolerance, tolerance)
  const { n, d } = proof.cumulativeDistanceUpper
  assert.ok(BigInt(d) > 0n)
  assert.equal(BigInt(n) * scale, cost * BigInt(d))
}

test('the public cumulative budget accepts the least sufficient double in all 18 cases', async t => {
  const cases = roundingCases()
  assert.equal(cases.length, 18)
  let aboveDefault = 0
  for (const sample of cases) {
    const { label, request } = sample
    const cost = minimumTicks(sample)
    const nearest = Number(cost) / Number(scale)
    const threshold = ticks(nearest) < cost ? adjacent(nearest, 1n) : nearest
    const below = adjacent(threshold, -1n)
    assert.ok(ticks(threshold) >= cost)
    assert.ok(BigInt(Math.floor(below * Number(scale))) < cost)
    const exceeds = threshold > request.tolerance
    if (exceeds) aboveDefault++

    await t.test(label, async () => {
      const enough = { ...request, tolerance: threshold }
      const short = { ...request, tolerance: below }
      const result = await computePlanarContourApproximation(enough)
      checkCost(result, cost, threshold)
      checkCost(await verifyPlanarContourApproximation(enough, result.contours), cost, threshold)
      assert.equal((await computePlanarContourApproximation(short)).status, 'refused')
      assert.equal((await verifyPlanarContourApproximation(short, result.contours)).status, 'refused')
      if (exceeds) assert.equal((await computePlanarContourApproximation(request)).status, 'refused')
    })
  }
  assert.equal(aboveDefault, 8)
})
