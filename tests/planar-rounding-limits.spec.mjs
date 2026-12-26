import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicBoolean, computePlanarContourApproximation } from '../packages/kjdraw-sdk/src/index.js'
import { checkCells } from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'
import { roundingCases } from './planar-rounding-cases.mjs'

// In units u = 2^-28, sum L1 once per distinct vertex. Keep the original
// straight edges, cyclic correspondence and simple rings. Only the large
// world axis must be binary64 here. The other axis can move continuously,
// with no bracket or turn-sign restriction. These bounds do not apply to
// a boundary-only budget, changed vertex sets or translated local frames.
const H = 1n << 28n
const cutoff = 27n
const radius = 32n // Any larger total displacement already clears all three bounds.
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
    // Every candidate within the radius stays in the same world binade
    // 2^28 <= |X| < 2^29. Its translated x must be a multiple of 16 ticks.
    assert.ok(abs(x) - radius >= H * H && abs(x) + radius < 2n * H * H)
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
  assert.equal(costs.reduce((sum, c) => sum + c, 0n), 32n)
  assert.ok(cutoff < 32n && 32n <= radius)
}

function proveTurn(loops, k, origin) {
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
  assert.ok(minimum + step > radius)
  assert.ok(0n < k && 2n * k < step)
  assert.equal(costs[3] + costs[4], 0n)
  const other = minimum - costs[2] - costs[5]
  const q = H + 8n
  const bound = k === 5n ? 30n * q : 28n * q - 64n
  assert.ok(cutoff * q < bound && bound < radius * q)
  const D = (32n - 4n * k) * H  // Dk = D/q
  let tight = 0
  for (const [x2, x5, expectedX, expectedYq] of [
    [0n, 0n, 5n * k, k * q],
    [0n, step, 16n + k, D],
    [step, 0n, 16n + 3n * k, 0n],
    [step, step, 32n - k, D - k * q],
  ]) {
    const X = other + abs(x2 - p[2][0]) + abs(x5 - p[5][0])
    assert.equal(X, expectedX)
    if (x2 > x5) {
      assert.ok(X * q > bound)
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
    assert.ok(x4 < x1 - radius && x1 + radius < 0n)
    assert.ok(0n <= x2 && x2 <= xj)
    for (const end of [4, j]) assert.ok(y1 + radius < p[end][1] - radius)

    // P1 starts strictly below the edge and the entire path stays in
    // its x span. By continuity Pi must finish strictly below it too.
    // At x=0 the edge height is (xj*y4 - x4*yj)/width. Each coefficient
    // in the scaled gap has magnitude <= width, so allowing all vertices
    // to move by total vertical cost Y closes at most width*Y of this gap.
    const width = xj - x4
    assert.ok(x4 < 0n && xj >= 0n)
    const gap = width * p[i][1] - xj * p[4][1] + x4 * p[j][1]
    assert.equal(gap * q, expectedYq * width)
    // Equality still puts Pi on the disjoint edge, so Y > gap/width.
    assert.ok(gap > 0n && (X * width + gap) * q >= bound * width)
    if (X * q + expectedYq === bound) {
      ++tight
      // At the limiting cost P2 meets P3 (k=5), or P3 hits P4--P5 (k=6).
      assert.deepEqual([i, j], k === 5n ? [2, 3] : [3, 5])
      assert.equal(width * (p[i][1] * q - expectedYq), (xj * p[4][1] - x4 * p[j][1]) * q)
    }
  }
  assert.equal(tight, 1)
  checkNearLimit(p, k, origin, bound, q)
}

// Moving an already representable y lies outside the SDK bracket search.
// Simple binary64 rings can cost (30 + 2^-23)u and (28 - 2^-23)u.
// In particular, rounding the k=6 lower bound up to 28u would be false.
function checkNearLimit(p, k, origin, bound, q) {
  const f = 1n << 23n
  const points = p.map(([x, y]) => [((x + step / 2n) >> 4n) * step * f, y * f])
  if (k === 5n) {
    points[2] = [0n, -5n * f - 1n]
    points[5][0] = 0n
  } else {
    points[2][0] = step * f
    points[3][1] = -8n * f + 1n
  }
  let cost = 0n
  for (const [i, [x, y]] of points.entries()) {
    // The common scale H*f is a power of two. Check the world numerators.
    for (const v of [origin * H * f + x, y]) assert.equal(BigInt(Number(v)), v)
    cost += abs(x - p[i][0] * f) + abs(y - p[i][1] * f)
  }
  assert.equal(cost, k === 5n ? 30n * f + 1n : 28n * f - 1n)
  assert.ok(cost * q > bound * f)

  // Strict turns exclude overlapping adjacent edges. Each nonadjacent
  // pair is separated by at least one of its two supporting lines.
  const side = ([x, y], [a, b], [s, t]) => (a - x) * (t - y) - (b - y) * (s - x)
  const at = i => points[i % points.length]
  for (let i = 0; i < points.length; i++) {
    const a = at(i), b = at(i + 1)
    assert.notEqual(side(a, b, at(i + 2)), 0n)
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue
      const c = at(j), d = at(j + 1)
      assert.ok(side(a, b, c) * side(a, b, d) > 0n || side(c, d, a) * side(c, d, b) > 0n)
    }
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
        proveTurn(loops, BigInt(k), BigInt(shift))
        ++turn
      }
    }
    const result = await computePlanarContourApproximation(request)
    assert.equal(result.status, half || narrow ? 'refused' : 'verified_checked')
  })
  assert.deepEqual([cross, turn], [4, 4])
})
