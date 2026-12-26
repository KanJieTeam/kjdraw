import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean,
  verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundLinearBoundary } from '../packages/kjdraw-sdk/src/geometry/rounding.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const cases = roundingCases()
const origin = 500_000_000
const ulp = 2 ** -24
const cross = cases.find(c => c.label === 'cross/500000000/1/false').request

function readback(contours) {
  const rings = JSON.parse(JSON.stringify(contours)).reverse()
  for (const [i, { vertices }] of rings.entries()) {
    vertices.push(...vertices.splice(0, i + 1))
  }
  return rings
}

function verified(result, expected, label) {
  assert.equal(result.status, 'verified_checked', result.reason ?? label)
  for (const key of ['maxDistanceUpper', 'cumulativeDistanceUpper', 'symmetricDifferenceUpper']) {
    assert.deepEqual(result[key], expected[key], `${label} ${key}`)
  }
}

function refused(result, label) {
  assert.equal(result.status, 'refused', label)
  assert.match(result.reason, /\S/, label)
}

test('replay preserves all bounds after ring permutation and cyclic shifts under both budgets', async () => {
  for (const { label, request } of cases) {
    const graph = await computeAlgebraicBoolean(request)
    const expected = roundLinearBoundary(graph, request.tolerance, 'boundary')
    assert.equal(expected.status, 'verified_checked', label)
    const rings = readback(expected.contours)
    verified(checkRoundingReplay(graph, rings, request.tolerance, 'boundary'), expected, label)

    // These fixtures have dyadic costs strictly above or below 1e-7.
    const { n, d } = expected.cumulativeDistanceUpper
    const sum = checkRoundingReplay(graph, rings, request.tolerance, 'cumulative')
    if (BigInt(n) * 10_000_000n > BigInt(d)) refused(sum, label)
    else verified(sum, expected, label)
  }
})

const ring = rows => ({
  closed: true,
  vertices: rows.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

// The exact inner cuts are at x = origin +/- (y + ulp/8). Choose the
// farther bracket at all four cuts, leaving two disjoint trapezoids.
function outward() {
  return [
    ring([[origin - 5, 0], [origin - ulp, 0], [origin - 3 - ulp, 3], [origin - 5, 3]]),
    ring([[origin + ulp, 0], [origin + 5, 0], [origin + 5, 3], [origin + 3 + ulp, 3]]),
  ]
}

test('replay prices a different feasible assignment while public verification requires the chosen output', async () => {
  const graph = await computeAlgebraicBoolean(cross)
  const rings = readback(outward())
  // Each cut moves 7/8 ulp. Two height-three strips sweep 6 times that distance.
  const expected = {
    maxDistanceUpper: { n: '7', d: '134217728' },
    cumulativeDistanceUpper: { n: '7', d: '33554432' },
    symmetricDifferenceUpper: { n: '21', d: '67108864' },
  }
  for (const [budget, limit] of [['boundary', 7 * ulp / 8], ['cumulative', 7 * ulp / 2]]) {
    verified(checkRoundingReplay(graph, rings, limit, budget), expected, budget)
    const below = limit - 2 ** (Math.floor(Math.log2(limit)) - 52)
    refused(checkRoundingReplay(graph, rings, below, budget), budget)
  }
  refused(await verifyPlanarContourApproximation(cross, rings, { budget: 'boundary' }), 'public readback')
})

test('replay rejects colliding cuts and a separated cut outside its bracket even with spare tolerance', async () => {
  const graph = await computeAlgebraicBoolean(cross)
  // A representable source coordinate has a singleton bracket.
  const shifted = outward()
  shifted[0].vertices[0].point[0] -= ulp
  refused(checkRoundingReplay(graph, shifted, 1e-6, 'boundary'), 'exact corner moved one ulp')

  const rings = outward()
  const left = rings[0].vertices[1].point
  const right = rings[1].vertices[0].point
  right[0] = origin + 2 * ulp
  refused(checkRoundingReplay(graph, rings, 1e-6, 'boundary'), 'outside bracket')
  left[0] = right[0] = origin
  refused(checkRoundingReplay(graph, rings, 1e-6, 'boundary'), 'merged tips')
})

test('a bracketed change can reverse a turn without merging vertices', async () => {
  const { request } = cases.find(c => c.label === 'turn/500000000/6')
  const graph = await computeAlgebraicBoolean(request)
  const result = roundLinearBoundary(graph, request.tolerance, 'boundary')
  assert.equal(result.status, 'verified_checked', result.reason)
  const rings = readback(result.contours)
  const { vertices } = rings[0]
  const tip = vertices.find(v => v.point[1] === 0).point
  assert.equal(tip[0], origin + ulp)
  tip[0] = origin
  assert.equal(new Set(vertices.map(v => v.point.join(','))).size, 8)
  refused(checkRoundingReplay(graph, rings, request.tolerance, 'boundary'), 'turn reversal')
})

test('empty intersections and oriented holes replay exactly and require the complete set of rings', async () => {
  const outer = ring([[0, 0], [5, 0], [5, 5], [0, 5]])
  const inner = ring([[1, 1], [2, 1], [2, 2], [1, 2]])
  const away = ring([[7, 7], [8, 7], [8, 8], [7, 8]])
  const empty = await computeAlgebraicBoolean({ operation: 'intersection', contours: [outer, away] })
  const frame = await computeAlgebraicBoolean({ operation: 'difference', contours: [outer, inner] })
  const zero = { n: '0', d: '1' }
  const exact = { maxDistanceUpper: zero, cumulativeDistanceUpper: zero, symmetricDifferenceUpper: zero }
  const check = (graph, rings) => checkRoundingReplay(graph, rings, 1e-7, 'cumulative')
  verified(check(empty, []), exact, 'empty')
  refused(check(empty, [outer]), 'extra ring')

  const hole = { ...inner, vertices: inner.vertices.toReversed(), hole: true }
  const rings = readback([{ ...outer, hole: false }, hole])
  verified(check(frame, rings), exact, 'hole')
  verified(check(frame, rings.map(({ closed, vertices }) => ({ closed, vertices }))), exact, 'unlabelled hole')
  refused(check(frame, [outer]), 'missing hole')
  refused(check(frame, [outer, inner]), 'wrong winding')
  refused(check(frame, [outer, { ...hole, hole: false }]), 'wrong hole flag')
})

test('an oriented square can admit two cyclic assignments with different displacement bounds', async () => {
  const near = rows => ring(rows.map(([x,y]) => [origin + x*ulp, origin + y*ulp]))
  const request = {operation:'intersection', contours:[
    near([[-4,9],[4,-7],[5,-8],[-3,8]]),
    near([[-8,-4],[8,4],[7,4],[-9,-4]]),
  ]}
  const graph = await computeAlgebraicBoolean(request)
  const square = near([[0,0],[1,0],[1,1],[0,1]])
  // Total costs for the two viable correspondences are 2.4 and 3.2 ulps.
  // The witness below the second threshold is unique. Above it, file
  // order alone cannot establish which displacement a vertex underwent.
  for (let i=0; i<4; i++) {
    const unique = checkRoundingReplay(graph,[square],1.5e-7,'cumulative')
    assert.equal(unique.status,'verified_checked')
    assert.deepEqual(unique.cumulativeDistanceUpper,{n:'3',d:'20971520'})
    const ambiguous = {status:'refused',reason:'ambiguous-replay'}
    assert.deepEqual(checkRoundingReplay(graph,[square],2e-7,'cumulative'),ambiguous)
    assert.deepEqual(await verifyPlanarContourApproximation({...request,tolerance:2e-7},[square]),ambiguous)
    square.vertices.push(square.vertices.shift())
  }
})

test('two touching loops must preserve both occurrences of the shared vertex', async () => {
  const left = ring([[0,0],[1,0],[1,1],[0,1]])
  const right = ring([[1,1],[2,1],[2,2],[1,2]])
  const graph = await computeAlgebraicBoolean({operation:'union',contours:[left,right]})
  assert.equal(graph.points.length,7)
  for (const reversed of [false,true]) {
    const loops = structuredClone(reversed ? [right,left] : [left,right])
    assert.equal(checkRoundingReplay(graph,loops,1e-7,'cumulative').status,'verified_checked')
    const split = loops[0].vertices.find(({point:[x,y]}) => x === 1 && y === 1)
    split.point[0] += Number.EPSILON
    refused(checkRoundingReplay(graph,loops,1e-7,'cumulative'),'split junction')
  }
})
