import assert from 'node:assert/strict'
import test from 'node:test'
import { checkRoundingTopology as check } from '../packages/kjdraw-sdk/src/geometry/rounding-topology.js'
import { checkReplayMotion } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'
import { computePlanarContourApproximation } from '../packages/kjdraw-sdk/src/index.js'

const point = (x, y) => [BigInt(x), BigInt(y)]
const edge = (from, to) => ({ from, to })
const fork = [edge(0, 1), edge(0, 2)]
const disjoint = [edge(0, 1), edge(2, 3)]

function checkMotion(start, end, edges, expected) {
  assert.equal(check(start, start, edges), undefined, 'initial embedding')
  assert.equal(check(end, end, edges), undefined, 'final embedding')
  assert.equal(check(start, end, edges), expected, 'forward motion')
  assert.equal(check(end, start, edges), expected, 'reverse motion')
  assert.equal(checkReplayMotion(start, end, edges), expected === undefined, 'real roots, forward')
  assert.equal(checkReplayMotion(end, start, edges), expected === undefined, 'real roots, reverse')
}

test('distinct endpoints collide at t = 1/3, but a one-unit transverse offset is safe', () => {
  const start = [point(0, 0), point(1, 0)]
  const end = [point(3, 3), point(1, 3)]
  checkMotion(start, end, [edge(0, 1)], 'vertex-collision')
  checkMotion(start, [point(3, 4), end[1]], [edge(0, 1)], undefined)
})

test('independent real-root and Bernstein checks agree on seeded moving quadrilaterals', () => {
  const start = [point(0, 0), point(6, 0), point(7, 8), point(-2, 5)]
  const edges = start.map((_, i) => edge(i, (i + 1) % 4))
  let seed = 119279
  function coordinate() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return ((seed >>> 10) % 81) - 40
  }
  let safe = 0
  for (let i = 0; i < 25000; ++i) {
    const end = start.map(() => point(coordinate(), coordinate()))
    const reason = check(start, end, edges)
    assert.notEqual(reason, 'topology-budget')
    const verified = checkReplayMotion(start, end, edges)
    assert.equal(verified, reason === undefined, 'motion ' + i)
    if (verified) ++safe
  }
  assert.equal(safe, 1946)
})

test('all directed segment motions on a small grid agree with independent root replay', () => {
  // Fix the tested vertex at the origin. Include collinearity at either
  // endpoint, persistent collinearity and a second interior root.
  const origin = point(0, 0), rays = [], segment = [edge(1, 2)]
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++)
    if (x || y) rays.push(point(x, y))
  const positions = rays.flatMap(a => rays.filter(b => b !== a).map(b => [origin, a, b]))
  assert.equal(positions.length, 56)
  for (const start of positions) for (const end of positions) {
    const result = check(start, end, segment)
    assert.notEqual(result, 'topology-budget')
    assert.equal(result === undefined, checkReplayMotion(start, end, segment))
  }
})

// For U = (x, 1) and V = (c - 2x, x - 2), det(U,V) = x² - c.
// As x runs from -2 to 2, both endpoint signs are positive for c = 0, 1.
const rays = (x, c) => [point(x, 1), point(c - 2n * x, x - 2n)]

test('nonincident segments cross or touch only in the interior of the motion', () => {
  // UV cuts y = 0 at (x² - c)/(x - 3). At x = 0 this is c/3.
  const segments = (x, c) => [...rays(x, c), point(0, 0), point(1, 0)]
  for (const c of [2n, 1n, 0n]) {
    checkMotion(segments(-2n, c), segments(2n, c), disjoint, 'separation-unproved')
  }
  checkMotion(segments(-2n, -1n), segments(2n, -1n), disjoint, undefined)
})

test('incident rays reject both a temporary turn reversal and a double zero', () => {
  for (const c of [2n, 1n, 0n]) {
    const bend = (x) => [point(0, 0), ...rays(x, c)]
    checkMotion(bend(-2n), bend(2n), fork, 'turn')
  }
})

test('initially collinear rays must stay collinear throughout the motion', () => {
  const start = [point(0, 0), point(-1, 0), point(2, 0)]
  const end = [point(0, 0), point(0, -1), point(0, 2)]
  checkMotion(start, end, fork, undefined)
  checkMotion(start, [end[0], end[1], point(0, 3)], fork, 'turn')
})

test('a vertex may cross the supporting line beyond the segment', () => {
  // At t = 1/2 the two collinear segments occupy [0, 2] and [3, 4].
  // Their projections overlap initially, so a single axis gap cannot suffice.
  const start = [point(0, 0), point(2, 0), point(0, 1), point(1, 1)]
  const end = [start[0], start[1], point(6, -1), point(7, -1)]
  checkMotion(start, end, disjoint, undefined)
})

test('a turn with a minimum at 1/3 distinguishes positive, tangent and inverted motion', () => {
  for (const exponent of [95n, 96n, 512n, 4096n]) {
    const k = 1n << exponent
    for (const c of [-1n, 0n, 1n]) {
      // det = k² (3t - 1)² - c. At c = 0 the interior contact
      // is a double root that no midpoint subdivision can hit.
      const bend = x => [point(0, 0), ...rays(x, c)]
      for (const edges of [fork, fork.slice().reverse()]) {
        checkMotion(bend(-k), bend(2n * k), edges, c < 0n ? undefined : 'turn')
      }
    }
  }
})

test('a moving polygon with strictly positive determinants needs no subdivision', () => {
  // Multiplication by s + i multiplies each turn by s² + 1.
  const loop = Array.from({ length: 32 }, (_, i) => edge(i, (i + 1) % 32))
  const polygon = s => loop.map(({ from }) => {
    const x = BigInt(from)
    const y = x * x
    return point(s * x - y, x + s * y)
  })
  for (const k of [1n << 15n, 1n << 16n, 1n << 96n]) {
    checkMotion(polygon(-k), polygon(2n * k), loop, undefined)
  }
})

test('near misses and contacts are distinguished beyond the former depth limit', () => {
  // The moving segment crosses y = 0 to the left of the fixed one.
  // For its right tip the outside polynomial 2s² - 18s + 17 is
  // negative at s = 2. At depth 96, s = 2^96 (3t - 1) still has
  // a cell [-1, 2] requiring two different separation proofs.
  const segments = (s, offset) => [
    point(0, 0), point(16, 0), point(s + offset, s), point(s + offset - 1n, s),
  ]
  for (const exponent of [95n, 96n, 1074n, 4096n, 8188n]) {
    const k = 1n << exponent
    for (const [offset, expected] of [
      [-1n, undefined], [0n, 'vertex-collision'], [2n, 'separation-unproved'], [18n, undefined],
    ]) {
      checkMotion(segments(-k, offset), segments(2n * k, offset), disjoint, expected)
    }
  }
})

test('512 simultaneous near misses are certified without exhausting a subdivision budget', () => {
  // Each of the 32 moving tips crosses the line of each fixed segment
  // outside its left end. The 512 close calls require over 32 splits
  // each at scale 2^48, exceeding the shared budget before the depth cap.
  const edges = Array.from({ length: 32 }, (_, i) => edge(2 * i, 2 * i + 1))
  const segments = s => edges.flatMap((_, i) => i < 16
    ? [point(-i, -i), point(256 - i, -i)]
    : [point(s - BigInt(2 * i - 31), s), point(s - BigInt(2 * i - 30), s)])
  for (const exponent of [12n, 48n, 1074n]) {
    const k = 1n << exponent
    const start = segments(-k), end = segments(2n * k)
    checkMotion(start, end, edges, undefined)
  }
})

test('vertex, edge and coordinate budgets reject overflow at their respective limits', () => {
  const grid = Array.from({ length: 64 }, (_, i) => point(i % 8, Math.floor(i / 8)))
  const edges = []
  for (let i = 0; i < grid.length; i++) {
    if (i % 8 < 7) edges.push(edge(i, i + 1))
    if (i < 56) edges.push(edge(i, i + 8))
    if (i < 56 && i % 8 < 7) edges.push(edge(i, i + 9))
  }
  assert.equal(check(grid, grid, edges.slice(0, 128)), undefined)
  assert.equal(check(grid, grid, edges.slice(0, 129)), 'topology-budget')
  const extra = [...grid, point(8, 8)]
  assert.equal(check(extra, extra, []), 'topology-budget')

  const limit = 1n << 8192n
  const inside = [point(1n - limit, limit - 1n)]
  assert.equal(check(inside, inside, []), undefined)
  assert.equal(check([point(-limit, 0)], inside, []), 'topology-budget')
  assert.equal(check(inside, [point(0, limit)], []), 'topology-budget')
})

test('the translated union missed by the prototype fits the default cumulative budget', async () => {
  const origin = 5e8
  const step = 2 ** -24
  const a = [
    [4, -1],
    [2, 4],
    [1, -1],
  ]
  const b = [
    [2, 2],
    [-1, 3],
    [-3, 0],
    [-1, 1],
  ]
  const contours = [a, b].map((ring) => ({
    closed: true,
    vertices: ring.map(([x, y]) => ({
      point: [origin + step * x, origin + step * y, 0],
      bulge: 0,
    })),
  }))
  const request = { operation: 'union', tolerance: 1e-7, contours }
  const result = await computePlanarContourApproximation(request)
  assert.equal(result.status, 'verified_checked', result.reason)
  assert.equal(result.budget, 'cumulative')
  assert.equal(result.contours.length, 1)
  const [ring] = result.contours
  assert.equal(ring.closed, true)
  assert.equal(ring.hole, false)
  const local = ring.vertices.map(({ point: [x, y, z], bulge }) => {
    assert.equal(bulge, 0)
    assert.equal(z, 0)
    return [(x - origin) / step, (y - origin) / step]
  })
  const first = local.findIndex(([x, y]) => x === 4 && y === -1)
  assert.ok(first >= 0)
  assert.deepEqual(local.slice(first).concat(local.slice(0, first)), [
    a[0],
    a[1],
    [1, 2],
    ...b.slice(1),
    [2, 2],
    a[2],
  ])

  // The two cuts on A's left edge are (13/8, 17/8) and (11/7, 13/7).
  // Moving them to (1, 2) and (2, 2) costs 3/4 + 4/7 = 37/28 grid steps.
  assert.deepEqual(result.maxDistanceUpper, { n: '3', d: String(4 / step) })
  assert.deepEqual(result.cumulativeDistanceUpper, { n: '37', d: String(28 / step) })
  const tighter = await computePlanarContourApproximation({ ...request, tolerance: 1.25 * step })
  assert.equal(tighter.status, 'refused')
})
