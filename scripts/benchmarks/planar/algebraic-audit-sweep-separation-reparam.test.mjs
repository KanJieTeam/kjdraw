// Changing the subdivision of a trace can move paired points a long way.
// The SDK supplies the network only. All distances below follow from the input.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/index.js'
import { recoveryDrift } from './algebraic-audit-recovery-drift.mjs'
import { auditSweep } from './algebraic-audit-sweep.mjs'
import {
  bracketHausdorff,
  replayHausdorff,
  verifySeparation,
} from './algebraic-audit-sweep-hausdorff.mjs'

const grid = 4096
const rows = [
  [0, 0, 8 / 32, 3772, -2304],
  [3772, -2304, 9 / 32, 8092, 0],
  [8092, 0, 16 / 32, 5077, 7236],
  [5077, 7236, 16 / 32, -742, 2544],
  [-742, 2544, 4 / 32, 0, 0],
  [0, 0, 0, -2048, 0],
  [-2048, 0, 0, -8192, 0],
  // Reverse coincident sources cover the entire tail and the first arc.
  [-8192, 0, 0, 0, 0],
  [3772, -2304, -8 / 32, 0, 0],
]
const raw = rows.map(([x, y, k, u, v]) => [x / grid, y / grid, k, u / grid, v / grid])
const zero = { mantissa: '0', exponent: 0 }
const tiny = { mantissa: '1', exponent: -40 }
const json = (value) => JSON.parse(JSON.stringify(value))

// Exact center test at (4046, 9537/4) in grid coordinates.
// The two positive minor sweeps exchange places. Their common start,
// common end and total turn below 2 pi fix exactly the same subarc.
function onSupport([x, y, k, u, v]) {
  return (
    2 * k * (x + u - 8092) === (1 - k * k) * (v - y) &&
    2 * k * (y + v - 9537 / 2) === (1 - k * k) * (x - u)
  )
}

// Compare exactly with a fixture distance on the 2^-40 grid.
function compare({ mantissa, exponent }, distance) {
  const e = Math.min(-40, exponent)
  return (
    (BigInt(mantissa) << BigInt(exponent - e)) - (BigInt(distance * 2 ** 40) << BigInt(-40 - e))
  )
}

async function fixture({ shift = 0, extend = 0, moveLine = true } = {}) {
  const graph = await computeAlgebraicNetwork(
    raw.map(([x, y, bulge, u, v]) => ({ start: [x, y, 0], bulge, end: [u, v, 0] })),
  )
  const { base, labels, path, result } = auditSweep(raw, graph)
  assert.equal(result.status, 'preserved')
  assert.deepEqual(result.drift.upper, zero)
  assert.deepEqual(
    graph.edges.map((e) => e.uses.length),
    [2, 1, 1, 1, 1, 2, 2],
  )
  for (const [i, { from, to }] of graph.edges.entries())
    assert.deepEqual([...base.points[from], base.bulges[i], ...base.points[to]], raw[i])

  const candidate = structuredClone(base)
  const { points, bulges } = candidate
  const tip = (edge) => points[graph.edges[edge].to]
  tip(0)[0] = 4320 / grid
  bulges[0] = base.bulges[1]
  bulges[1] = base.bulges[0]
  for (const i of [0, 1]) {
    const { from, to } = graph.edges[i]
    const [x, y] = points[from],
      [u, v] = points[to]
    assert.ok(onSupport(rows[i]))
    assert.ok(onSupport([x * grid, y * grid, bulges[i], u * grid, v * grid]))
  }
  assert.ok(!onSupport(rows[2]))
  if (moveLine) tip(5)[0] = -1.5
  tip(6)[0] -= extend
  for (const p of points) {
    const x = p[0]
    p[0] -= shift
    assert.equal(x - p[0], shift)
  }

  const drift = recoveryDrift(graph, base, candidate, zero)
  const proof = {
    base,
    labels,
    path,
    bound: null,
    candidate,
    result: { ...result, status: 'constructed', drift },
  }
  const interval = bracketHausdorff(raw, graph, json(proof))
  const replay = (b) => replayHausdorff(raw, graph, json(proof), json(b))
  assert.deepEqual(replay(interval), interval)
  // Each minor arc lies within one sagitta of its chord. Bound chord
  // length by L1 so the leftmost point is provably the tail tip (-2,0).
  for (const [x, y, k, u, v] of raw.slice(0, 5)) {
    assert.ok(k > 0 && k < 1)
    assert.ok(Math.min(x, u) - (k * (Math.abs(x - u) + Math.abs(y - v))) / 2 > -2)
  }
  // Translation matches the common trace, with any excess tail matched
  // to the old tip. The new leftmost point attains the resulting bound.
  const truth = shift + extend
  assert.equal(compare(interval.lower, truth), 0n)
  assert.equal(compare(interval.upper, truth), 0n)
  assert.equal(interval.cover.segments, 1)
  assert.equal(interval.cover.circles, 4)
  assert.deepEqual(interval.cover.upper, interval.upper)
  const forged = json(interval)
  forged.cover.circles--
  assert.throws(() => replay(forged), { code: 'ERR_ASSERTION' })
  const cutMotion = moveLine ? 1 + shift : 548 / grid - shift
  assert.ok(compare(interval.paired.upper, cutMotion) >= 0n)
  assert.ok(compare(interval.paired.lower, moveLine ? 63 / 64 : 1 / 8) > 0n)
  const verify = (w, r) => verifySeparation(graph, base, candidate, w, r)
  return { interval, replay, verify }
}

test('a new cut on a proper subarc moves the paired endpoint but leaves the trace unchanged', async () => {
  const { interval, verify } = await fixture({ moveLine: false })
  assert.deepEqual(interval.lower, zero)
  // Each old or new cut lies strictly inside an opposite arc.
  for (const side of [0, 1]) {
    const cut = { side, edge: 0, numerator: 1, denominator: 1 }
    assert.throws(() => verify(cut, tiny), /unproved separation/)
  }
})

const end = { side: 1, edge: 6, numerator: 1, denominator: 1 }

test('moving both cuts and translating the mixed trace has exact distance 2^-40', async () => {
  const { interval, replay, verify } = await fixture({ shift: 2 ** -40 })
  verify(end, tiny)
  const exact = { ...interval, lower: tiny, separation: { witness: end, radius: tiny } }
  assert.deepEqual(replay(exact), exact)
  assert.throws(() => verify(end, { mantissa: '1', exponent: -39 }), /unproved separation/)
  assert.throws(() => verify(end, interval.paired.lower), /unproved separation/)
  // The displaced line cut remains in the other trace.
  assert.throws(() => verify({ ...end, edge: 5 }, tiny), /unproved separation/)
})

test('extending the tail on the very same line changes coverage by 1/4', async () => {
  const { interval, replay, verify } = await fixture({ extend: 1 / 4 })
  const radius = { mantissa: '1', exponent: -2 }
  verify(end, radius)
  const exact = { ...interval, lower: radius, separation: { witness: end, radius } }
  assert.deepEqual(replay(exact), exact)
  assert.throws(() => replay({ ...exact, upper: zero }), { code: 'ERR_ASSERTION' })
})
