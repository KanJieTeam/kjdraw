import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

// Synthetic only. Each row has a half-chord of 4096 * 5 and sagitta 5.
// Consecutive rows are 40 apart, so only pairs within one row can meet.
// For all line endpoints 2^26 < y < 2^27. A single ULP in y moves
// the tangent by 3/5 ULP toward or away from the arc's center.
test('oblique pairs distinguish one-ULP clearance, tangency and secancy', async () => {
  const input = [], counts = []
  let hits = 0, lenses = 0, tangencies = 0
  for (let i = 0; i < 144; i++) {
    const point = (u, v, delta = 0) => [
      -90_000_000 + 3 * u - 4 * v, 90_000_000 + 4 * u + 3 * v + delta, 0,
    ]
    const reverse = i % 2 === 1
    const x = reverse ? 4096 : -4096, y = 8 * i
    input.push({ start: point(x, y), end: point(-x, y), bulge: -1 / x })
    // Mix one line per five arcs. Keep the remaining arcs isolated.
    if (i % 5) {
      counts.push(1)
      continue
    }
    const k = i % 3, delta = (k - 1) * 2 ** -26
    input.push({ start: point(-x, y - 1, delta), end: point(x, y - 1, delta), bulge: 0 })
    counts.push(1 + k, 1 + k)
    hits += k
    if (k === 2) lenses++
    if (k === 1) tangencies++
  }

  for (const reverse of [false, true]) {
    const graph = await computeAlgebraicNetwork(reverse ? input.reverse() : input)
    const n = input.length
    assert.equal(graph.points.length, 2 * n + hits)
    assert.equal(graph.edges.length, n + 2 * hits)
    assert.equal(graph.walks.length, n - tangencies)
    assert.equal(graph.faces.length, 1 + lenses)
    const uses = Array(n).fill(0)
    for (const edge of graph.edges) {
      assert.equal(edge.uses.length, 1)
      uses[edge.uses[0].source]++
    }
    assert.deepEqual(reverse ? uses.reverse() : uses, counts)
  }
})
