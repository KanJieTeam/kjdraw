import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 6_000_000, ulp = 2 ** -30
const upper = 1.6 * ulp
const lower = upper - Number.EPSILON * ulp
const cases = [
  ['boundary', lower], ['boundary', upper],
  ['boundary', 1e-7], ['cumulative', 1e-7],
]

function sample() {
  const ring = points => ({
    closed: true,
    vertices: points.map(([x, y]) => ({
      point: [origin + x * ulp, origin + (y - 3 * x) * ulp, 0], bulge: 0,
    })),
  })
  const a = []
  for (let i = 0; i < 4; i++) for (let k = 1; k <= 4; k++) {
    const u = 15 * i + k, high = 30 + 3 * k % 5
    const end = (i === 0 && k === 1) || (i === 3 && k === 4)
    const low = high - 35 - (end ? 10 : 0)
    for (const v of k % 2 ? [low, high] : [high, low]) {
      a.push([(u + 3 * v) / 5, (2 * v - u) / 5])
    }
  }
  const b = [[-5,5],[45,-45],[51,-41],[1,9],[4,11],[54,-39],[60,-35],[10,15],[5,20],[-10,10]]
  const input = { operation: 'intersection', tolerance: 1e-7, contours: [ring(a), ring(b)] }

  // Construct all eight pairs directly in the local grid before the shear.
  // Each of the 64 exact corners moves by one ulp in L1.
  const witness = []
  for (let i = 0; i < 4; i++) for (const j of [0, 1]) for (const k of [0, 1]) {
    witness.push(ring([[0,0],[0,-1],[6,3],[6,4]].map(([x, y]) =>
      [x + 3 * i + 9 * j, y - 3 * i + 6 * j - 2 * k])))
  }
  return { input, witness }
}

test('one explicit 16-ring witness survives the adjacent hull thresholds and both original budgets', async () => {
  const { input, witness } = sample()
  const graph = await computeAlgebraicBoolean(input)
  assert.equal(graph.points.length, 64)
  assert.equal(graph.loops.length, 16)
  const bits = new BigUint64Array(new Float64Array([lower, upper]).buffer)
  assert.equal(bits[1] - bits[0], 1n)
  for (const [budget, tolerance] of cases) {
    const proof = checkRoundingReplay(graph, witness, tolerance, budget)
    assert.equal(proof.status, 'verified_checked', proof.reason)
    assert.deepEqual(proof.maxDistanceUpper, { n: '1', d: '1073741824' })
    assert.deepEqual(proof.cumulativeDistanceUpper, { n: '1', d: '16777216' })
  }
})

// At the upper adjacent double the wider candidate hulls join all eight pairs.
for (const [budget, tolerance] of cases) {
  test(`joined hulls retain a verified solution at ${budget} tolerance ${tolerance}`, async () => {
    const { input } = sample()
    const request = { ...input, tolerance }
    const result = await computePlanarContourApproximation(request, { budget })
    assert.equal(result.status, 'verified_checked', result.reason)
    assert.equal(result.budget, budget)
    assert.equal(result.tolerance, tolerance)
    assert.equal(result.contours.length, 16)
    assert.ok(result.contours.every(r => r.closed && !r.hole && r.vertices.length === 4))
    const graph = await computeAlgebraicBoolean(request)
    const proof = checkRoundingReplay(graph, result.contours, tolerance, budget)
    assert.equal(proof.status, 'verified_checked', proof.reason)
    for (const key of ['maxDistanceUpper', 'cumulativeDistanceUpper', 'symmetricDifferenceUpper']) {
      assert.deepEqual(proof[key], result[key])
    }
  })
}

test('the boundary witness cannot bypass an insufficient cumulative budget', async () => {
  const { input, witness } = sample()
  const graph = await computeAlgebraicBoolean(input)
  const below = 64 * ulp - 2 ** -77
  assert.deepEqual(checkRoundingReplay(graph, witness, below, 'cumulative'),
    { status: 'refused', reason: 'unverified-replay' })
  assert.deepEqual(await computePlanarContourApproximation({ ...input, tolerance: upper }),
    { status: 'refused', reason: 'tolerance' })
})

test('moving one corner outside its bracket invalidates the 16-ring replay', async () => {
  const { input, witness } = sample()
  witness[0].vertices[0].point[0] += 2 * ulp
  const graph = await computeAlgebraicBoolean(input)
  assert.deepEqual(checkRoundingReplay(graph, witness, input.tolerance, 'boundary'),
    { status: 'refused', reason: 'no-oriented-bracket-match' })
  assert.deepEqual(await verifyPlanarContourApproximation({ ...input, tolerance: lower }, witness, { budget: 'boundary' }),
    { status: 'refused', reason: 'readback-mismatch' })
})

test('a far corner omitted from scheduling remains available to preserve both incident turns', async () => {
  const a = [[-4,0],[-3,0],[7,1],[7,2],[4,1],[1,2],[1,4],[9,4],[9,-4],[-4,-4]]
  const ring = row => ({
    closed:true,
    vertices:row.map(([x,y]) => ({point:[origin+x*ulp,origin+y*ulp,0],bulge:0})),
  })
  const input = {operation:'intersection',tolerance:1e-7,contours:[ring(a),ring(a.map(([x,y]) => [y,x]))]}
  // The cut at (1/3,1/3) follows (0,-4),(0,-3) and precedes
  // (-3,0),(-4,0). The two turns are -x and -y. Only the farthest
  // bracket corner (1,1) keeps both negative. The other ring starts
  // at (7/4,7/4), whose cheapest corner (2,2) costs another 1/2 ulp.
  const below = (4/3)*ulp, above = (4/3+Number.EPSILON)*ulp
  assert.equal((await computePlanarContourApproximation({...input,tolerance:below},
    {budget:'boundary'})).status,'refused')
  for (const [budget,tolerance] of [['boundary',above],['boundary',1e-7],['cumulative',1e-7]]) {
    const proof = await computePlanarContourApproximation({...input,tolerance},{budget})
    assert.equal(proof.status,'verified_checked',proof.reason)
    assert.equal(proof.contours.length,2)
    const six = proof.contours.find(row => row.vertices.length === 6)
    assert.ok(six.vertices.some(({point:[x,y]}) => x === origin+ulp && y === origin+ulp))
    assert.deepEqual(proof.maxDistanceUpper,{n:'1',d:'805306368'})
    assert.deepEqual(proof.cumulativeDistanceUpper,{n:'11',d:'6442450944'})
  }
})
