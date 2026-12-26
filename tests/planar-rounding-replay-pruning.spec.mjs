import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12_000_000, ulp = 2 ** -29, tolerance = 1e-7
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [origin + x * ulp, origin + y * ulp, 0], bulge: 0 })),
})
const rotate = (row, start) => row.slice(start).concat(row.slice(0, start))

function sample(n) {
  const mirror = n === 8
  const place = (i, row) => row.map(([x, y]) => [
    (mirror ? -1 : 1) * (x + 4 * i), y + (mirror ? 3 : 1) * i,
  ])
  const tooth = mirror ? [[-1,-2],[1,1],[-2,-4]] : [[0,-1],[1,3],[1,2],[0,-2]]
  const a = []
  for (let i = 0; i < n; i++) a.push(...place(i, tooth))
  a.push(...place(n - 1, [mirror ? [-5,-9] : [-1,-6]]), ...place(0, [mirror ? [-5,-8] : [-1,-5]]))
  const b = mirror ? [[-1,-1],[31,23],[32,24],[-4,-3]] : [[-1,0],[19,5],[18,5],[-2,0]]
  const request = { operation: 'intersection', tolerance, contours: [ring(a), ring(place(0, b))] }

  // Local cuts before reflection. Intersect y=(3x-1)/2 and (5x-2)/3
  // with (3x-1)/4 and 3x/4, or y=4x-1 and 4x-2 with (x+1)/4 and (x+2)/4.
  const denominator = mirror ? 66 : 15
  const cuts = mirror ? [[22,0],[44,33],[48,36],[30,6]] : [[6,9],[5,5],[9,6],[10,10]]
  const square = mirror ? [[0,0],[0,1],[1,1],[1,0]] : [[0,1],[0,0],[1,0],[1,1]]
  const exact = Array.from({ length: n }, (_, i) => {
    const [[dx, dy]] = place(i, [[0,0]])
    return place(0, cuts).map(([x, y]) => [x + dx * denominator, y + dy * denominator])
  })
  const rounded = Array.from({ length: n }, (_, i) => place(i, square))
  return { request, denominator, exact, rounded }
}

const abs = x => x < 0n ? -x : x
function turns(row) {
  return row.map(([x, y], i) => {
    const [u, v] = row[(i + 1) % 4], [w, z] = row[(i + 2) % 4]
    return (u - x) * (z - y) - (v - y) * (w - x)
  })
}

// For a quadrilateral strict positive turns imply strict convexity throughout.
// In homogeneous time (s,t), each turn is a*s² + b*s*t + c*t².
// Evaluating the doubled midpoint gives a+b+c without dividing.
function convexMotion(p, q) {
  const end = turns(q)
  const mid = turns(p.map(([x, y], i) => [x + q[i][0], y + q[i][1]]))
  return turns(p).every((a, i) => {
    const c = end[i], b = mid[i] - a - c
    return a > 0n && c > 0n && (b >= 0n || b * b < 4n * a * c)
  })
}

function countMappings({ exact, rounded, denominator }) {
  const d = BigInt(denominator)
  let total = 1, valid = 1, cheapest = 0n, largest = 0n
  const boxes = []
  for (const [i, row] of exact.entries()) {
    const p = row.map(pair => pair.map(BigInt))
    const square = rounded[i].map(pair => pair.map(x => BigInt(x) * d))
    // Every path stays inside its own unit square. Disjoint x intervals
    // exclude cross-ring assignments and collisions for every combination.
    const xs = square.map(([x]) => x).sort((a, b) => Number(a - b))
    const lo = xs[0], hi = xs[3]
    assert.ok(boxes.every(([l, h]) => hi < l || lo > h))
    boxes.push([lo, hi])
    for (const axis of [0, 1]) {
      const min = square.map(v => v[axis]).reduce((a, b) => a < b ? a : b)
      assert.ok(p.every(v => min <= v[axis] && v[axis] <= min + d))
    }
    const costs = [], feasible = []
    for (let start = 0; start < 4; start++) {
      const q = rotate(square, start)
      const gaps = p.flatMap((point, j) => point.map((x, k) => abs(x - q[j][k])))
      if (gaps.some(gap => gap >= d)) continue
      const cost = gaps.reduce((a, b) => a + b, 0n)
      costs.push(cost)
      if (convexMotion(p, q)) feasible.push(cost)
    }
    total *= costs.length
    valid *= feasible.length
    cheapest += feasible.reduce((a, b) => a < b ? a : b)
    largest += costs.reduce((a, b) => a > b ? a : b)
  }
  assert.ok(largest <= 36n * d && 36 * ulp < tolerance)
  return { total, valid, cheapest }
}

function canonical(rows) {
  return rows.map(row => row.map((_, i) => rotate(row, i).join('|')).sort()[0]).sort()
}

for (const n of [8, 5]) {
  const fixture = sample(n)
  const { request, exact, rounded, denominator } = fixture
  test(`${n} separated squares have ${n === 8 ? 1 : 243} admissible correspondences`, async () => {
    const graph = await computeAlgebraicBoolean(request)
    const actual = graph.loops.map(loop => loop.map(id => {
      const p = graph.points[graph.edges[id].from]
      assert.equal(BigInt(p.u), 0n)
      assert.equal(BigInt(p.v), 0n)
      return [p.x, p.y].map(x => {
        const w = BigInt(p.w) << BigInt(Math.max(0, -29 - graph.exponent))
        const num = (BigInt(x) << BigInt(Math.max(0, 29 + graph.exponent))) * BigInt(denominator)
        assert.equal(num % w, 0n)
        return num / w - BigInt(origin / ulp) * BigInt(denominator)
      })
    }))
    assert.deepEqual(canonical(actual), canonical(exact))
    assert.deepEqual(countMappings(fixture), n === 8
      ? { total: 256, valid: 1, cheapest: 8n * 189n }
      : { total: 1024, valid: 243, cheapest: 5n * 44n })
  })

  for (const budget of ['cumulative', 'boundary']) {
    test(`${n} rings keep the same ${budget} replay result under all four cyclic starts`, async () => {
      const graph = await computeAlgebraicBoolean(request)
      const results = [await computePlanarContourApproximation(request, { budget })]
      for (let start = 0; start < 4; start++) {
        const contours = rounded.map(row => ring(rotate(row, start)))
        if (start % 2) contours.reverse()
        results.push(checkRoundingReplay(graph, contours, tolerance, budget))
        results.push(await verifyPlanarContourApproximation(request, contours, { budget }))
      }
      for (const result of results) {
        if (n === 5) {
          assert.deepEqual(result, { status: 'refused', reason: 'ambiguous-replay' })
        } else {
          assert.equal(result.status, 'verified_checked', result.reason)
          assert.deepEqual(result.cumulativeDistanceUpper, { n: '63', d: '1476395008' })
        }
      }
    })
  }
}
