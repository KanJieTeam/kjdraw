import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundLinearBoundary } from '../packages/kjdraw-sdk/src/geometry/rounding.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 6_000_000, ulp = 2 ** -30, tolerance = 1e-7
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [origin + x * ulp, origin + y * ulp, 0], bulge: 0 })),
})
const rotate = (row, i) => row.slice(i).concat(row.slice(0, i))
const reorder = rows => rows.toReversed().map((c, i) => ({
  ...c, vertices: rotate(c.vertices, 1 + i % 3),
}))

function sample(k) {
  const a = [[0,-8],[39,-8],[39,-2],[41,1],[38,-1],[38,-7],[2,-7],[2*k,0]]
  for (let i = k - 1; i >= 0; i--) a.push([2*i+3,4],[2*i,0])
  const b = [[-1,0],[2*k+2,0],[2*k+2,3],[2,3],[2,7],[38,7],[38,3],[41,-1],[40,3],[40,8],[-1,8]]
  const input = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }

  // At y=3 the two cuts are x+9/4 and x+11/4. Both have the same
  // bracket. Each interior tooth shares BOTH of its base points.
  const teeth = Array.from({ length: k }, (_, i) => {
    const x = 2 * i
    return ring([[x,0],[x+2,0],[x+3,3],[x+2,3]])
  })
  const square = ring([[40,0],[41,0],[41,1],[40,1]])
  const alternative = ring([[40,0],[40,-1],[41,0],[41,1]])
  return { input, direct: [square, ...teeth], witness: [alternative, ...teeth] }
}

// Ignore ring order and starting vertices only. Preserve winding and every shared point.
function cycles(contours) {
  return contours.map(({ closed, hole, vertices }) => {
    assert.equal(closed, true)
    assert.equal(hole ?? false, false)
    const row = vertices.map(({ point, bulge }) => [...point, bulge].join(','))
    return row.map((_, i) => rotate(row, i).join('|')).sort()[0]
  }).sort()
}

for (const k of [9, 16]) for (const budget of ['cumulative', 'boundary']) {
  test(`${k} touching teeth keep their directed cycles while the ambiguous square is replaced (${budget})`, async () => {
    const { input, direct, witness } = sample(k)
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.loops.length, k + 1)
    assert.equal(graph.points.length, 3 * k + 5)
    const ids = graph.loops.flatMap(loop => loop.map(e => graph.edges[e].from))
    assert.equal(ids.length - new Set(ids).size, k - 1)

    const raw = roundLinearBoundary(graph, tolerance, budget)
    assert.equal(raw.status, 'verified_checked', raw.reason)
    assert.deepEqual(cycles(raw.contours), cycles(direct))
    assert.deepEqual(checkRoundingReplay(graph, raw.contours, tolerance, budget),
      { status: 'refused', reason: 'ambiguous-replay' })
    if (k === 9) {
      const rejected = await verifyPlanarContourApproximation(input, raw.contours, { budget })
      assert.equal(rejected.status, 'refused')
      assert.match(rejected.reason, /^(ambiguous-replay|readback-mismatch)$/)
    }

    const proof = checkRoundingReplay(graph, witness, tolerance, budget)
    assert.equal(proof.status, 'verified_checked', proof.reason)
    // Each tooth costs 1/2 ulp. The isolated alternative costs 12178/3927 ulp.
    const { n, d } = proof.cumulativeDistanceUpper
    assert.equal(BigInt(n) * (7854n << 30n), BigInt(d) * (3927n * BigInt(k) + 24356n))
    assert.deepEqual(checkRoundingReplay(graph, reorder(witness), tolerance, budget), proof)
    // Two ulps cover each vertex separately, but the teeth alone exceed the sum limit.
    const tight = checkRoundingReplay(graph, witness, 2 * ulp, budget)
    assert.deepEqual(tight, budget === 'boundary' ? proof : { status: 'refused', reason: 'unverified-replay' })

    const solved = await computePlanarContourApproximation(input, { budget })
    assert.equal(solved.status, 'verified_checked', solved.reason)
    // Keep all k directed teeth. The isolated ring can be any uniquely replayable neighbor.
    const selected = cycles(solved.contours)
    assert.equal(selected.length, k + 1)
    for (const tooth of cycles(witness.slice(1))) assert.ok(selected.includes(tooth))
    assert.notDeepEqual(selected, cycles(direct))
    const reordered = reorder(solved.contours)
    const replay = checkRoundingReplay(graph, reordered, tolerance, budget)
    assert.equal(replay.status, 'verified_checked', replay.reason)
    const reopened = await verifyPlanarContourApproximation(input, reordered, { budget })
    assert.equal(reopened.status, 'verified_checked', reopened.reason)
    assert.deepEqual(cycles(reopened.contours), selected)
    for (const result of [solved, reopened]) {
      assert.equal(result.budget, budget)
      assert.equal(result.tolerance, tolerance)
      for (const key of ['cumulativeDistanceUpper', 'maxDistanceUpper', 'symmetricDifferenceUpper'])
        assert.deepEqual(result[key], replay[key])
    }
  })
}
