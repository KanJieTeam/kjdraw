import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicBoolean, computePlanarContourApproximation } from '../packages/kjdraw-sdk/src/index.js'
import { checkCells } from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'
import { roundingCases } from './planar-rounding-cases.mjs'

// Work in ticks of u = 2^-28. Exclude every simple straight-edge embedding
// with the same vertex correspondence and total L1 displacement below 27u.
// In particular, y may move continuously and no turn signs are prescribed.
const H = 1n << 28n
const cutoff = 27n
const step = (H * H) >> 52n
const abs = x => x < 0n ? -x : x

async function worldLoops(request, origin, rotated) {
  const graph = await computeAlgebraicBoolean(request)
  const contours = request.contours.map(r => r.vertices.map(({ point: [x, y], bulge }) => {
    assert.equal(bulge, 0)
    return [x, y, bulge]
  }))
  checkCells({ operation: request.operation, contours }, graph)
  const shift = origin * H
  assert.equal(shift % step, 0n)
  const points = graph.points.map(p => {
    assert.equal(BigInt(p.u), 0n)
    assert.equal(BigInt(p.v), 0n)
    const d = BigInt(p.w) << BigInt(Math.max(0, -graph.exponent))
    const ticks = value => {
      const n = BigInt(value) * H << BigInt(Math.max(0, graph.exponent))
      assert.equal(n % d, 0n)
      return n / d
    }
    const x = ticks(rotated ? p.y : p.x)
    const y = rotated ? -ticks(p.x) : ticks(p.y)
    // Every candidate within the cutoff stays in the same world binade
    // 2^28 <= |X| < 2^29. Its translated x must be a multiple of 16 ticks.
    assert.ok(abs(x) - cutoff >= H * H && abs(x) + cutoff < 2n * H * H)
    return [x - shift, y]
  })
  assert.equal(points.length, 8)
  const loops = graph.loops.map(loop => loop.map(id => points[graph.edges[id].from]))
  const vertices = loops.flat()
  assert.equal(vertices.length, points.length)
  assert.equal(new Set(vertices).size, vertices.length)
  return loops
}

function gridDistance(x) {
  const r = abs(x) % step
  return r < step - r ? r : step - r
}

function proveCross(loops) {
  assert.deepEqual(loops.map(r => r.length), [4, 4])
  const costs = loops.flat().map(([x]) => gridDistance(x))
  assert.deepEqual(costs.sort(), [0n, 0n, 0n, 0n, 8n, 8n, 8n, 8n])
  assert.ok(costs.reduce((sum, c) => sum + c, 0n) >= cutoff)
}

function proveTurn(loops, k) {
  assert.equal(loops.length, 1)
  const [ring] = loops
  const start = ring.findIndex(([x, y]) => x === -5n * H && y === -6n * H)
  assert.ok(start >= 0)
  const p = ring.slice(start).concat(ring.slice(0, start))
  assert.deepEqual(p.slice(2, 6), [[k, 0n], [0n, -k], [-2n * H, -4n * H], [2n * k, 4n * k]])

  const costs = p.map(([x]) => gridDistance(x))
  const minimum = costs.reduce((sum, c) => sum + c, 0n)
  // Leaving the two enclosing grid values costs at least one extra step
  // over the nearest value. For an on-grid x even one move costs that much.
  assert.ok(minimum + step >= cutoff)
  assert.ok(0n < k && 2n * k < step)
  assert.equal(costs[3] + costs[4], 0n)
  const other = minimum - costs[2] - costs[5]
  const q = H + 8n
  const D = (32n - 4n * k) * H  // Dk = D/q
  for (const [x2, x5, expectedX, expectedYq] of [
    [0n, 0n, 5n * k, k * q],
    [0n, step, 16n + k, D],
    [step, 0n, 16n + 3n * k, 0n],
    [step, step, 32n - k, D - k * q],
  ]) {
    const X = other + abs(x2 - p[2][0]) + abs(x5 - p[5][0])
    assert.equal(X, expectedX)
    if (x2 > x5) {
      assert.ok(X >= cutoff)
      continue
    }

    // Follow P1..Pi to x=0, underneath the disjoint edge P4--Pj.
    // For (0,0) use P1--P2 vs P4--P3. For (0,16) and (16,16)
    // use P4--P5, following through P2 to P3 in the last case.
    const i = x2 === 0n ? 2 : 3
    const j = x5 === 0n ? 3 : 5
    const [x1, y1] = p[1]
    const x4 = p[4][0], xj = j === 3 ? p[3][0] : x5
    assert.ok(i < j && i < 4)
    assert.equal(i === 2 ? x2 : p[3][0], 0n)
    assert.ok(x4 < x1 - cutoff && x1 + cutoff < 0n)
    assert.ok(0n <= x2 && x2 <= xj)
    for (const end of [4, j]) assert.ok(y1 + cutoff < p[end][1] - cutoff)

    // P1 starts strictly below the edge and the entire path stays in
    // its x span. By continuity Pi must finish strictly below it too.
    // At x=0 the edge height is (xj*y4 - x4*yj)/width. Each coefficient
    // in the scaled gap has magnitude <= width, so allowing all vertices
    // to move by total vertical cost Y closes at most width*Y of this gap.
    const width = xj - x4
    assert.ok(x4 < 0n && xj >= 0n)
    const gap = width * p[i][1] - xj * p[4][1] + x4 * p[j][1]
    assert.equal(gap * q, expectedYq * width)
    assert.ok(gap > 0n && X * width + gap >= cutoff * width)
  }
}

test('8 of 18 world binary64 graphs cannot meet the cumulative L1 limit of 1e-7', async t => {
  const cases = roundingCases()
  assert.equal(cases.length, 18)
  assert.equal(new Set(cases.map(c => c.label)).size, 18)
  assert.ok(cutoff * 10_000_000n > H)
  let cross = 0, turn = 0
  for (const { label, request } of cases) await t.test(label, async () => {
    assert.equal(request.tolerance, 1e-7)
    assert.ok(Number(cutoff) / Number(H) > request.tolerance)
    const [family, shift, k, rotated] = label.split('/')
    const large = abs(BigInt(shift)) === 500_000_000n
    const half = large && family === 'cross' && k === '4'
    const narrow = large && family === 'turn' && (k === '5' || k === '6')
    if (half || narrow) {
      const loops = await worldLoops(request, BigInt(shift), rotated === 'true')
      if (half) {
        proveCross(loops)
        ++cross
      } else {
        proveTurn(loops, BigInt(k))
        ++turn
      }
    }
    const result = await computePlanarContourApproximation(request)
    assert.equal(result.status, half || narrow ? 'refused' : 'verified_checked')
  })
  assert.deepEqual([cross, turn], [4, 4])
})
