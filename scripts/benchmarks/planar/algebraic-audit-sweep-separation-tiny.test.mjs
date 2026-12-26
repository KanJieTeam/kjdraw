// The two drawings pair opposite points of the same radius-25 circle.
// The Hausdorff distance depends only on the vertical translation.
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

const circle = [
  [0, -25, 1 / 2, 24, 7],
  [24, 7, 3 / 4, -24, 7],
  [-24, 7, 1 / 2, 0, -25],
]
const unit = 1n << 40n
const zero = { mantissa: '0', exponent: 0 }
const tiny = { mantissa: '1', exponent: -40 }
const json = (value) => JSON.parse(JSON.stringify(value))

// Exact comparison with n * 2^-40, even when a bound has finer resolution.
function difference({ mantissa, exponent }, n) {
  const e = Math.min(exponent, -40)
  return (BigInt(mantissa) << BigInt(exponent - e)) - (n << BigInt(-40 - e))
}

// Check the input independently. Both tips are on the circle and
// 2 k (A+B) + (1-k²) J(B-A) = 0 puts each arc center at the origin.
// Three consecutive positive minor arcs close in exactly one turn.
function checkCircle() {
  for (const [i, [x, y, k, u, v]] of circle.entries()) {
    assert.deepEqual([u, v], circle[(i + 1) % 3].slice(0, 2))
    assert.equal(x * x + y * y, 25 ** 2)
    assert.ok(k > 0 && k < 1)
    assert.equal(2 * k * (x + u), (1 - k * k) * (v - y))
    assert.equal(2 * k * (y + v), (1 - k * k) * (x - u))
  }
}

// A translated copy of the second arc, on a separate support.
const withOpenArc = [...circle, [152, 7, 3 / 4, 104, 7]]

async function fixture(raw, transform) {
  checkCircle()
  const graph = await computeAlgebraicNetwork(
    raw.map(([x, y, bulge, u, v]) => ({
      start: [x, y, 0],
      bulge,
      end: [u, v, 0],
    })),
  )
  assert.equal(graph.edges.length, raw.length)
  const { base, labels, path, result } = auditSweep(raw, graph)
  assert.equal(result.status, 'preserved')
  assert.deepEqual(result.drift.upper, zero)
  for (const [i, { from, to }] of graph.edges.entries())
    assert.deepEqual([...base.points[from], base.bulges[i], ...base.points[to]], raw[i])

  const points = base.points.map(([x, y]) =>
    transform(BigInt(x) * unit, BigInt(y) * unit).map((n) => {
      const v = Number(n) * 2 ** -40
      assert.equal(BigInt(v * 2 ** 40), n)
      return v
    }),
  )
  const candidate = { points, bulges: [...base.bulges] }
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
  return { graph, base, candidate, interval, replay }
}

function checkBounds({ lower, upper }, truth) {
  assert.ok(difference(lower, truth) <= 0n && difference(upper, truth) >= 0n)
  if (truth > 0n) assert.ok(difference(lower, 0n) > 0n)
}

async function halfTurn(h, raw = circle) {
  const f = await fixture(raw, (x, y) => (x > 25n * unit ? [x, y] : [-x, h - y]))
  // At the south pole the paired displacement reaches 50 + h * 2^-40.
  // Translation alone matches the two entire circles within h ticks.
  // Their north poles attain this bound. A fixed distant arc cannot
  // change the distance at either pole.
  checkBounds(f.interval.paired, 50n * unit + h)
  assert.ok(difference(f.interval.paired.lower, 49n * unit) > 0n)
  checkBounds(f.interval, h)
  if (raw === circle) {
    const expected = h ? tiny : zero
    assert.deepEqual(f.interval.circle, { lower: expected, upper: expected })
    assert.deepEqual(f.interval.upper, expected)
    assert.deepEqual(f.interval.lower, expected)
    const wrong = json(f.interval)
    wrong.circle.lower = h ? zero : tiny
    assert.throws(() => f.replay(wrong), { code: 'ERR_ASSERTION' })
  } else assert.equal(f.interval.circle, undefined)
  return f
}

test('a half turn alone has zero Hausdorff distance despite diameter-sized motion', async () => {
  const { graph, base, candidate, interval } = await halfTurn(0n)
  assert.deepEqual(interval.lower, zero)
  assert.throws(
    () =>
      verifySeparation(
        graph,
        base,
        candidate,
        { side: 1, edge: 0, numerator: -1, denominator: 1 },
        tiny,
      ),
    /unproved separation/,
  )
})

test('a pole certifies the exact 2^-40 shift below the original 20-bit mesh', async () => {
  const { graph, base, candidate, interval, replay } = await halfTurn(1n)
  assert.ok(difference(interval.paired.upper, 1n << 20n) > 0n)
  // Edge 0 starts at the original south pole and the candidate north
  // pole. Either side certifies the exact distance.
  for (const side of [1, 0]) {
    const witness = { side, edge: 0, numerator: -1, denominator: 1 }
    verifySeparation(graph, base, candidate, witness, tiny)
    const exact = { ...interval, lower: tiny, separation: { witness, radius: tiny } }
    assert.deepEqual(replay(exact), exact)
    // The next binary64 radius above 2^-40 overstates the separation.
    const larger = { mantissa: String((1n << 52n) + 1n), exponent: -92 }
    assert.throws(
      () => replay({ ...exact, lower: larger, separation: { witness, radius: larger } }),
      /unproved separation/,
    )
  }
})

test('automatic separation still resolves 2^-40 with a fixed open component', async () => {
  const { interval } = await halfTurn(1n, withOpenArc)
  assert.ok(interval.separation.witness)
  assert.ok(difference(interval.separation.radius, 0n) > 0n)
  assert.ok(difference(interval.separation.radius, 1n) <= 0n)
})

test('doubling the radius at fixed phase gives distance 25', async () => {
  const { interval } = await fixture(circle, (x, y) => [2n * x, 2n * y])
  assert.equal(interval.circle, undefined)
  checkBounds(interval, 25n * unit)
  checkBounds(interval.paired, 25n * unit)
})

test('opposite open arcs on the same circle are 40 apart', async () => {
  const { graph, base, candidate, interval, replay } = await fixture(withOpenArc, (x, y) =>
    x > 25n * unit ? [256n * unit - x, -y] : [x, y],
  )
  // Relative to (128,0) the top midpoint (0,25) is nearest to
  // (±24,-7) on the bottom arc. Distance to the nearer endpoint
  // decreases on either side of that midpoint. The separate full
  // circle is at least 128 - 2*25 = 78 away.
  assert.equal(24 ** 2 + (25 + 7) ** 2, 40 ** 2)
  checkBounds(interval, 40n * unit)
  assert.equal(interval.circle, undefined)
  const witness = { side: 0, edge: 3, numerator: 0, denominator: 1 }
  const radius = { mantissa: '5', exponent: 3 }
  verifySeparation(graph, base, candidate, witness, radius)
  const exact = { ...interval, lower: radius, separation: { witness, radius } }
  assert.deepEqual(replay(exact), exact)
})

test('irrational center distance is rounded outward at adjacent subnormal ticks', async () => {
  const { interval } = await fixture(circle, (x, y) => [unit - x, unit - y])
  const ticks = (d) => BigInt(d.mantissa) << BigInt(d.exponent + 1074)
  const lo = ticks(interval.lower), hi = ticks(interval.upper)
  assert.deepEqual(interval.circle, { lower: interval.lower, upper: interval.upper })
  assert.equal(hi - lo, 1n)
  const target = 2n << 2148n
  assert.ok(lo * lo < target && target < hi * hi)
})
