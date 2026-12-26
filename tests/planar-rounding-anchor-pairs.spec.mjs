import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundLinearBoundary } from '../packages/kjdraw-sdk/src/geometry/rounding.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 99e6, ulp = 2 ** -26, tolerance = 1e-7
const a = [[6,-4],[-1,1],[-5,4],[2,-1],[12,-8],[12,102],[16,14],
  [20,21],[24,18],[28,25],[32,22],[36,114],[36,-15],[0,-15]]
const b = [[-2,-2],[4,3],[10,-4],[38,10],[38,27],[10,13],[5,4],[-1,-1]]
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin + x*ulp, origin + y*ulp, 0], bulge: 0 })),
})
const input = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }
const square = ring([[0,0],[1,0],[1,1],[0,1]])
const saw = [[12,14],[12,-3],[36,9],[36,26],[32,24],[32,22],[30,23],
  [26,21],[24,18],[22,19],[18,17],[16,14],[16,16]]
const rotate = (row, i) => row.slice(i).concat(row.slice(0, i))
function cycles(contours) {
  return contours.map(({ closed, vertices }) => {
    assert.equal(closed, true)
    const row = vertices.map(({ point, bulge }) => [...point, bulge].join(','))
    return row.map((_, i) => rotate(row, i).join('|')).sort()[0]
  }).sort().join(';')
}

// The six nonintegral vertices are cuts of A with 2y = x + 16 on B.
// Work in local ulps so even the small offsets survive the large translation.
function alternatives() {
  const side = ([x,y]) => 2*y - x - 16
  const choices = []
  for (let i = 5; i <= 10; i++) {
    const p = a[i], q = a[i+1], s = side(p), d = s - side(q)
    assert.ok(s * side(q) < 0)
    const [x,y] = p.map((v,j) => (v*d + s*(q[j]-v)) / d)
    const index = saw.findIndex(([u,v]) => u === Math.round(x) && v === Math.round(y))
    assert.notEqual(index, -1)
    for (const u of [Math.floor(x), Math.ceil(x)]) for (const v of [Math.floor(y), Math.ceil(y)]) {
      if (u !== saw[index][0] || v !== saw[index][1]) choices.push({ index, point: [u,v] })
    }
  }
  assert.equal(new Set(choices.map(c => c.index)).size, 6)
  assert.equal(choices.length, 18)
  return choices
}

test('two distinct saw vertices must move to disambiguate the unchanged square at 1e-7', async () => {
  const graph = await computeAlgebraicBoolean(input)
  const replay = rows => checkRoundingReplay(graph, rows, tolerance, 'cumulative')
  const raw = roundLinearBoundary(graph, tolerance, 'cumulative')
  assert.equal(raw.status, 'verified_checked', raw.reason)
  assert.equal(cycles(raw.contours), cycles([square, ring(saw)]))
  assert.deepEqual(replay(raw.contours), { status: 'refused', reason: 'ambiguous-replay' })

  const singles = {}, pairs = {}, valid = new Map()
  function count(tally, row) {
    const contours = [square, ring(row)]
    const proof = replay(contours)
    const result = proof.reason ?? proof.status
    tally[result] = (tally[result] ?? 0) + 1
    if (proof.status === 'verified_checked') {
      assert.deepEqual(proof.cumulativeDistanceUpper, { n: '653', d: '6543114240' })
      valid.set(cycles(contours), proof)
    }
  }
  const choices = alternatives()
  for (const [i, first] of choices.entries()) {
    const row = saw.with(first.index, first.point)
    count(singles, row)
    for (const second of choices.slice(i+1)) {
      if (first.index !== second.index) count(pairs, row.with(second.index, second.point))
    }
  }
  assert.deepEqual(singles, { 'unverified-replay': 14, 'ambiguous-replay': 4 })
  assert.deepEqual(pairs, { 'unverified-replay': 129, verified_checked: 6 })
  assert.equal(valid.size, 6)

  const selected = await computePlanarContourApproximation(input)
  assert.equal(selected.status, 'verified_checked', selected.reason)
  const proof = valid.get(cycles(selected.contours))
  assert.ok(proof, 'expected one of the six independently replayed pairs')
  const reordered = selected.contours.toReversed().map(({ vertices }, i) =>
    ({ closed: true, vertices: rotate(vertices, i+1) }))
  const reopened = await verifyPlanarContourApproximation(input, reordered)
  assert.equal(reopened.status, 'verified_checked', reopened.reason)
  for (const key of ['cumulativeDistanceUpper', 'maxDistanceUpper', 'symmetricDifferenceUpper']) {
    assert.deepEqual(selected[key], proof[key])
    assert.deepEqual(reopened[key], proof[key])
  }
  assert.equal((await verifyPlanarContourApproximation(input, raw.contours)).status, 'refused')
})
