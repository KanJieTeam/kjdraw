import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundLinearBoundary } from '../packages/kjdraw-sdk/src/geometry/rounding.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const ring = row => ({
  closed: true,
  vertices: row.map(([x, y]) => ({ point: [origin + x * ulp, origin + y * ulp, 0], bulge: 0 })),
})

function sample(n) {
  const a = [], witness = [], squares = []
  for (let i = 0; i < n; i++) {
    const shift = row => row.map(([x, y]) => [x + 6*i, y + 5*i])
    a.push(...shift([[2,-1],[-3,2],[6,-3]]))
    squares.push(ring(shift([[0,0],[1,0],[1,1],[0,1]])))
    witness.push(ring(shift([[0,0],[1,-1],[1,0],[0,1]])))
    if (i + 1 < n) {
      a.push(...shift([[1,2],[5,5]]))
      // The bridge shares candidate corners with both neighbors. Only its
      // fourth exact vertex (41/7,33/7) can round to the anchor (5,5).
      witness.push(ring(shift([[2,2],[2,1],[6,4],[5,5]])))
    }
  }
  a.push([6*n,5*n-20],[0,-20])
  const b = [[-2,-2],[6*n-2,5*n-2],[6*n-1,5*n-1],[-1,-1]]
  const input = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }
  return { input, witness, squares }
}

function reorder(contours) {
  return contours.toReversed().map(({ vertices, ...ring }, i) => {
    const start = 1 + i % 3
    return { ...ring, vertices: vertices.slice(start).concat(vertices.slice(0, start)) }
  })
}

const ambiguous = { status: 'refused', reason: 'ambiguous-replay' }
const bounds = ['maxDistanceUpper', 'cumulativeDistanceUpper', 'symmetricDifferenceUpper']

// With seven rings the cumulative limit has enough slack for the second
// mapping of many cheap combinations. The largest case has far less slack.
for (const n of [2, 4, 8]) for (const budget of ['cumulative', 'boundary']) {
  const label = `${2*n-1} linked quadrilaterals, ${budget}`
  const { input, witness, squares } = sample(n)

  test(`direct ambiguity and independent unique witness (${label})`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length, 4 * (2*n - 1))
    assert.deepEqual(graph.loops.map(loop => loop.length), Array(2*n - 1).fill(4))
    const replay = contours => checkRoundingReplay(graph, contours, tolerance, budget)
    const direct = roundLinearBoundary(graph, tolerance, budget)
    assert.equal(direct.status, 'verified_checked', direct.reason)
    assert.deepEqual(replay(direct.contours), ambiguous)
    if (n === 2) {
      const rejected = await verifyPlanarContourApproximation(input, direct.contours, { budget })
      assert.equal(rejected.status, 'refused')
      assert.match(rejected.reason, /^(ambiguous-replay|readback-mismatch)$/)
    }
    // Restoring either end square alone reintroduces ambiguity.
    for (const i of [0, n - 1]) assert.deepEqual(replay(witness.with(2*i, squares[i])), ambiguous)
    const proof = replay(witness)
    assert.equal(proof.status, 'verified_checked', proof.reason)
    assert.deepEqual(replay(reorder(witness)), proof)
    // In ulps the n small rings cost 11998/3225 each. Bridge distances
    // are 1, 4/11, 2/3 and 8/7, totaling 733/231 per bridge.
    const { n: num, d } = proof.cumulativeDistanceUpper
    const cost = BigInt(n) * 11998n * 231n + BigInt(n - 1) * 733n * 3225n
    assert.equal(BigInt(num) * (3225n * 231n << 29n), cost * BigInt(d))
    // Every vertex moves less than two ulps, but their sum exceeds that limit.
    const tight = checkRoundingReplay(graph, witness, 2 * ulp, budget)
    assert.deepEqual(tight, budget === 'boundary' ? proof : { status: 'refused', reason: 'unverified-replay' })
  })

  test(`public selection replays after ring and start changes (${label})`, async () => {
    const selected = await computePlanarContourApproximation(input, { budget })
    assert.equal(selected.status, 'verified_checked', selected.reason)
    assert.equal(selected.budget, budget)
    assert.equal(selected.tolerance, tolerance)
    const graph = await computeAlgebraicBoolean(input)
    const changed = reorder(selected.contours)
    const reopened = await verifyPlanarContourApproximation(input, changed, { budget })
    assert.equal(reopened.status, 'verified_checked', reopened.reason)
    assert.equal(reopened.budget, budget)
    assert.equal(reopened.tolerance, tolerance)
    for (const proof of [checkRoundingReplay(graph, changed, tolerance, budget), reopened]) {
      assert.equal(proof.status, 'verified_checked', proof.reason)
      for (const key of bounds) assert.deepEqual(proof[key], selected[key])
    }
  })
}
