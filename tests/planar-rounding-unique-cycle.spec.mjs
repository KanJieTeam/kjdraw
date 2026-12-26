import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 2e8, ulp = 2 ** -25
const a = [[1,1],[-2,-1],[-1,-2]], b = [[1,-1],[0,3],[-2,3]]
const ring = row => ({
  closed: true,
  vertices: row.map(([x, y]) => ({ point: [origin + x * ulp, origin + y * ulp, 0], bulge: 0 })),
})
const input = { operation: 'intersection', tolerance: 1e-7, contours: [ring(a), ring(b)] }
const square = [[0,0],[1,0],[1,1],[0,1]]
const alternative = [[0,0],[0,-1],[1,0],[1,1]]
const rotate = (row, i) => row.slice(i).concat(row.slice(0, i))
const cycle = row => row.map((_, i) => rotate(row, i).join('|')).sort()[0]
const abs = x => x < 0n ? -x : x

// Intersect the four crossing edge pairs directly in units of ulp/3927.
const D = 3n * 17n * 11n * 7n
const scale = D << 25n
const sub = ([x, y], [u, v]) => [x - u, y - v]
const det = ([x, y], [u, v]) => x * v - y * u
function cut(i, j) {
  const p = a[i].map(BigInt), q = b[j].map(BigInt)
  const u = sub(a[(i + 1) % 3].map(BigInt), p)
  const v = sub(b[(j + 1) % 3].map(BigInt), q)
  const t = det(sub(q, p), v) * D
  return p.map((x, axis) => {
    const n = u[axis] * t, d = det(u, v)
    assert.equal(n % d, 0n)
    return x * D + n / d
  })
}
const exact = [cut(0, 2), cut(2, 2), cut(2, 0), cut(0, 0)]

// Strictly positive turns keep a quadrilateral convex over the whole motion.
// In homogeneous time the turn is a*s² + b*s*t + c*t². The doubled
// midpoint gives a+b+c, so the interior minimum needs no floating roots.
const turns = row => row.map((p, i) =>
  det(sub(row[(i + 1) % 4], p), sub(row[(i + 2) % 4], p)))
const initial = turns(exact)
function convexMotion(target) {
  const end = turns(target)
  const mid = turns(target.map(([x, y], i) => [x + exact[i][0], y + exact[i][1]]))
  return initial.every((start, i) => {
    const mixed = mid[i] - start - end[i]
    return start > 0n && end[i] > 0n && (mixed >= 0n || mixed * mixed < 4n * start * end[i])
  })
}

function enumerate() {
  const bracket = x => {
    const lo = x - (x % D + D) % D
    return lo === x ? [x] : [lo, lo + D]
  }
  let rows = [[]]
  for (const [x, y] of exact) {
    const options = bracket(x).flatMap(u => bracket(y).map(v => [u, v]))
    rows = rows.flatMap(row => options.map(p => [...row, p]))
  }
  assert.equal(rows.length, 128)
  return rows.filter(convexMotion).map(row => {
    const costs = row.map(([x, y], i) => abs(x - exact[i][0]) + abs(y - exact[i][1]))
    return {
      key: cycle(row.map(p => p.map(x => x / D))),
      cumulative: costs.reduce((x, y) => x + y),
      boundary: costs.reduce((x, y) => x > y ? x : y),
    }
  }).sort((x, y) => Number(x.cumulative - y.cumulative))
}
const valid = enumerate()

test('128 bracket assignments give six convex motions and five directed cycles', () => {
  assert.deepEqual(valid.map(r => [r.cumulative, r.boundary]), [
    [10022n,3213n], [11248n,3570n], [12178n,4851n],
    [13487n,4851n], [14356n,6468n], [14713n,6468n],
  ])
  assert.equal(new Set(valid.map(r => r.key)).size, 5)
  assert.equal(valid[0].key, cycle(square))
  assert.equal(valid[1].key, cycle(square))
  assert.equal(valid[2].key, cycle(alternative))
  assert.deepEqual(valid.filter(r => r.cumulative << 76n <= BigInt(input.tolerance * 2 ** 76) * scale),
    valid.slice(0, 3))
})

function check(proof, expected) {
  assert.equal(proof.status, 'verified_checked', proof.reason)
  assert.equal(proof.contours.length, 1)
  const row = proof.contours[0].vertices.map(v => v.point.slice(0, 2).map(x => (x - origin) / ulp))
  assert.equal(cycle(row), expected.key)
  for (const [bound, price] of [[proof.cumulativeDistanceUpper, expected.cumulative],
    [proof.maxDistanceUpper, expected.boundary]]) {
    assert.equal(BigInt(bound.n) * scale, price * BigInt(bound.d))
  }
}

// All six thresholds lie strictly between neighboring positive binary64 values.
function adjacent(price) {
  const exponent = Math.floor(Math.log2(Number(price) / Number(scale)))
  const unit = 1n << BigInt(52 - exponent)
  const lo = price * unit / scale
  assert.ok(lo >= 2n ** 52n && lo + 1n < 2n ** 53n)
  assert.notEqual(price * unit % scale, 0n)
  return [Number(lo) / Number(unit), Number(lo + 1n) / Number(unit)]
}

for (const budget of ['cumulative', 'boundary']) {
  test(`${budget} selects a uniquely replayable alternative at the original tolerance`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    const options = { budget }
    check(await computePlanarContourApproximation(input, options), valid[2])
    for (let i = 0; i < 4; i++) {
      const old = [ring(rotate(square, i))]
      const chosen = [ring(rotate(alternative, i))]
      assert.deepEqual(checkRoundingReplay(graph, old, input.tolerance, budget),
        { status: 'refused', reason: 'ambiguous-replay' })
      assert.equal((await verifyPlanarContourApproximation(input, old, options)).status, 'refused')
      check(await verifyPlanarContourApproximation(input, chosen, options), valid[2])
    }
  })

  test(`${budget} distinguishes adjacent doubles at the first, ambiguous and fallback prices`, async () => {
    const solve = tolerance => computePlanarContourApproximation({ ...input, tolerance }, { budget })
    const [below, first] = adjacent(valid[0][budget])
    const [lastUnique, ambiguous] = adjacent(valid[1][budget])
    const [before, fallback] = adjacent(valid[2][budget])
    assert.equal((await solve(below)).status, 'refused')
    check(await solve(first), valid[0])
    check(await solve(lastUnique), valid[0])
    for (const limit of [ambiguous, before]) {
      assert.deepEqual(await solve(limit), { status: 'refused', reason: 'ambiguous-replay' })
    }
    check(await solve(fallback), valid[2])
    const replay = tolerance => verifyPlanarContourApproximation(
      { ...input, tolerance }, [ring(alternative)], { budget })
    assert.equal((await replay(before)).status, 'refused')
    check(await replay(fallback), valid[2])
  })
}
