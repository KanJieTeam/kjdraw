import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, createKJDrawSDK,
  exportPlanarContourApproximation, verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 1e7, ulp = 2 ** -29, h = ulp / 8, H = 1 - h
const tolerance = 1e-7, units = 'meter'
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [origin + x, y, 0], bulge: 0 })),
})

function sample(n) {
  const a = [[-2,-1],[3,-1],[3,129],[ulp,129],[0,1],[2,H],[0,-h],[1,H],[-2,-h]]
  const b = [[-3,0],[4,0]]
  for (let i = n - 1; i >= 0; --i) {
    const y = 18 + 2 * i
    b.push([i === n - 1 ? 4 : 3.5, y + 1], [-3, y + 1], [-3, y], [3.5, y])
  }
  b.push([3.5,H],[-3,H])
  const input = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }

  // The lower cuts are at -2+3h, h and 2h relative to the origin.
  // The last two share a bracket. Only 0 followed by one ulp preserves order.
  const expected = [
    [[ulp,0],[3,0],[3,H],[2,H]],
    [[-2,0],[0,0],[1,H]],
  ]
  // On the upper support x = (y-1)*ulp/128, both cuts of every tooth
  // round to zero. At n = 5 all ten cuts separate the competing tips in X.
  for (let i = 0; i < n; ++i) {
    const y = 18 + 2 * i
    expected.push([[0,y],[3,y],[3,y+1],[0,y+1]])
  }
  return { input, expected: expected.map(points => ({ ...ring(points), hole: false })) }
}

function checkCycles(actual, expected) {
  assert.equal(actual.length, expected.length)
  const remaining = actual.slice()
  for (const target of expected) {
    const [x, y] = target.vertices[0].point
    const atStart = ({ point }) => point[0] === x && point[1] === y
    const index = remaining.findIndex(loop => loop.vertices.some(atStart))
    assert.notEqual(index, -1)
    const [loop] = remaining.splice(index, 1)
    assert.equal(loop.closed, true)
    if ('hole' in loop) assert.equal(loop.hole, false)
    const start = loop.vertices.findIndex(atStart)
    const cycle = loop.vertices.slice(start).concat(loop.vertices.slice(0, start))
    assert.deepEqual(cycle.map(({ point, bulge }) => ({ point, bulge })), target.vertices)
  }
}

function checkBound(bound, numerator, denominator) {
  assert.ok(BigInt(bound.d) > 0n)
  assert.equal(BigInt(bound.n) * denominator, BigInt(bound.d) * numerator)
}

function checkProof(result, expected, budget) {
  assert.equal(result.status, 'verified_checked', result.reason)
  assert.equal(result.budget, budget)
  assert.equal(result.tolerance, tolerance)
  checkCycles(result.contours, expected)
  // Count horizontal displacement in units of ulp/128 = 2^-36.
  // The bottom costs (3+1+6)h. Upper ordinates contribute 17 through 16+2n.
  const n = BigInt(expected.length - 2)
  const bottom = 160n, upper = n * (33n + 2n * n)
  checkBound(result.maxDistanceUpper, 96n, 1n << 36n)
  checkBound(result.cumulativeDistanceUpper, bottom + upper, 1n << 36n)
  // Each moving endpoint sweeps half its displacement times edge height.
  const one = 1n << 32n
  checkBound(result.symmetricDifferenceUpper, bottom * (one - 1n) + upper * one, 1n << 69n)
}

for (const n of [5, 12]) for (const budget of ['cumulative', 'boundary']) {
  test(`separated tips preserve ${n + 2} directed world rings under the ${budget} budget`, async () => {
    const { input, expected } = sample(n)
    const result = await computePlanarContourApproximation(input, { budget })
    checkProof(result, expected, budget)
  })
}

test('fourteen world rings retain their separate tips through two KJD and DXF round trips', async () => {
  const { input, expected } = sample(12)
  const sdk = createKJDrawSDK()
  const file = await exportPlanarContourApproximation(input, 'KJD', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  checkProof(file.geometry, expected, 'cumulative')
  let data = file.data
  const formats = ['KJD', 'DXF', 'KJD', 'DXF', 'KJD']
  for (const [i, format] of formats.entries()) {
    const doc = await sdk.readDocument(data, { format })
    assert.equal(doc.header.units, units)
    checkCycles(doc.listEntities().map(entity => {
      assert.equal(entity.type, 'LWPOLYLINE')
      return entity.payload
    }), expected)
    const replay = await verifyPlanarContourApproximationFile(input, data, format, units)
    checkProof(replay, expected, 'cumulative')
    assert.ok(replay.checksPassed.includes('file-readback'))
    const next = formats[i + 1]
    if (next) data = await sdk.writeDocument(doc, next === 'DXF' ? { format: next, version: '2018' } : { format: next })
  }
})

test('exchanging the two bottom tips across rings causes a collision inside their common bracket', async () => {
  const { input, expected } = sample(5)
  const graph = await computeAlgebraicBoolean(input)
  const exchanged = structuredClone(expected)
  const right = exchanged[0].vertices[0], left = exchanged[1].vertices[1]
  assert.deepEqual(right.point, [origin + ulp, 0, 0])
  assert.deepEqual(left.point, [origin, 0, 0])
  // The signed gap moves from h to -8h and vanishes at time 1/9.
  const point = right.point
  right.point = left.point
  left.point = point
  const data = JSON.stringify({ schema: 'kjdraw.planar-world-contours.v1', units, contours: exchanged })
  for (const budget of ['cumulative', 'boundary']) {
    assert.equal(checkRoundingReplay(graph, expected, tolerance, budget).status, 'verified_checked')
    assert.deepEqual(checkRoundingReplay(graph, exchanged, tolerance, budget),
      { status: 'refused', reason: 'unverified-replay' })
    assert.deepEqual(await verifyPlanarContourApproximationFile(input, data, 'JSON', units, { budget }),
      { status: 'refused', reason: 'readback-mismatch' })
  }
})

// At y=0 the cuts at u/2 and u/4 both prefer the same grid point.
// Between them in descending XY order lie 16 unrelated half-ulp choices.
// If the first tip takes zero, moving the second one costs an extra u/2
// and fails the cumulative bound for every one of the 2^16 combinations.
function tiedTips() {
  const base = 5e7, u = 2 ** -27, quarter = u/4, top = 1-quarter
  const a = [[-2,-1],[3,-1],[3+u,33]]
  for (let i = 16; i >= 0; i--) a.push([(i%2)*u,2*i+1])
  a.push([2,top],[0,-quarter],[1,top],[-2,-quarter])
  const b = [[-3,0],[4,0]]
  for (let y = 30; y >= 2; y -= 4)
    b.push([y === 30 ? 4 : 3.5,y+2],[-3,y+2],[-3,y],[3.5,y])
  b.push([3.5,top],[-3,top])
  const contours = [a,b].map(row => ({
    closed: true, vertices: row.map(([x,y]) => ({point: [base+x,-y,0],bulge: 0})),
  }))
  return {operation:'intersection', tolerance, contours}
}

// Three tip displacements total u, and 16 ties cost 8u. The right side
// rises by u over 34 units. Its 16 tooth cuts cost (3+5+...+17+15+...+1)u/34,
// and the two remaining cuts cost (3-u/4)u/34. All minima can coexist.
const ticks = 1n << 29n
const numerator = (9n*34n+144n+3n)*ticks-1n
const denominator = 34n*ticks*(1n << 27n)

function checkTiedTips(geometry) {
  assert.equal(geometry.status,'verified_checked',geometry.reason)
  assert.equal(geometry.budget,'cumulative')
  assert.equal(geometry.contours.length,10)
  assert.equal(geometry.contours.flatMap(r => r.vertices).length,47)
  const atZero = geometry.contours.flatMap(r => r.vertices)
    .filter(v => v.point[1] === 0).map(v => v.point[0]).sort((a,b) => a-b)
  const u = 2 ** -27
  assert.deepEqual(atZero,[5e7-2+u,5e7,5e7+u,5e7+3])
  checkBound(geometry.maxDistanceUpper,1n,1n << 28n)
  checkBound(geometry.cumulativeDistanceUpper,numerator,denominator)
}

test('equal-cost choices between tips cannot hide the only affordable allocation', async () => {
  const input = tiedTips()
  checkTiedTips(await computePlanarContourApproximation(input))
  input.contours.reverse()
  for (const {vertices} of input.contours) vertices.reverse()
  // Consecutive binary64 tolerances either side of the rational minimum.
  const below = (numerator << 76n) / denominator
  assert.notEqual((numerator << 76n) % denominator,0n)
  input.tolerance = Number(below)*2 ** -76
  assert.deepEqual(await computePlanarContourApproximation(input),{status:'refused',reason:'tolerance'})
  input.tolerance = Number(below+1n)*2 ** -76
  checkTiedTips(await computePlanarContourApproximation(input))
})

test('ten rings with competing tips preserve the minimum after JSON, KJD and DXF readback', async () => {
  const input = tiedTips()
  for (const format of ['JSON','KJD','DXF']) {
    const file = await exportPlanarContourApproximation(input,format,units)
    assert.equal(file.status,'verified_checked',file.reason)
    checkTiedTips(file.geometry)
    checkTiedTips(await verifyPlanarContourApproximationFile(input,file.data,format,units))
  }
})
