import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as sdk from '../packages/kjdraw-sdk/src/index.js'

const asset = new URL('../web/public/kjcore/kjcore.wasm', import.meta.url)
const { instance } = await WebAssembly.instantiate(await readFile(asset))
const wasm = sdk.createWasmGeometryBackend(instance)
assert.equal(wasm.abi, sdk.KJCORE_WASM_ABI)
assert.equal(wasm.authoritative, true)
assert.equal(typeof instance.exports.orientation_2d_with_tolerance, 'function')
assert.equal(sdk.getGeometryBackendStatus().mode, 'reference')

const min = Number.MIN_VALUE
const tight = { tolerance: new sdk.KJTolerance({ absolute: min, relative: min }) }
const result = (points, parametersA = [], parametersB = []) => ({
  kind: points.length ? 'point' : 'none',
  points,
  parametersA,
  parametersB,
})

// All parameters below are exact binary fractions, away from clipping limits.
const directions = (a, b, t) => [
  [a, b, t],
  [b, a, 1 - t],
]

const e = 2 ** -20
const tolerance = new sdk.KJTolerance({ absolute: e, relative: 2 ** -50 })
const infiniteOverlap = { ...result([]), kind: 'overlap', infinite: true }

for (const [name, api] of Object.entries({ JS: sdk, WASM: wasm })) {
  test(`${name} unequal parallel supports check the offset against both lengths`, () => {
    for (const y of [e / 4, e / 4 * (1 + Number.EPSILON)]) {
      const a = [0, 0], b = [1, 0], c = [0, y], d = [4, y]
      // On the boundary the output is still projected onto the first operand.
      const ab = result([a, b], [0, 1])
      const ba = result([c, [1, y]], [0, 0.25])
      ab.kind = ba.kind = 'overlap'
      assert.deepEqual(api.intersectLineLine2(a, b, c, d, { tolerance }), y === e / 4 ? ab : result([]))
      assert.deepEqual(api.intersectLineLine2(c, d, a, b, { tolerance }), y === e / 4 ? ba : result([]))
    }
  })

  const unbounded = ['line', 'ray']
  for (const modeA of unbounded) for (const modeB of unbounded) {
    test(`${name} unequal parallel ${modeA}/${modeB} supports at the absolute offset limit`, () => {
      // The longer direction gives area 4y. At a power of two the step below is half the step above.
      const limit = e / 4
      for (const y of [limit * (1 - Number.EPSILON / 2), limit, limit * (1 + Number.EPSILON), e / 2]) {
        for (const [a, b, flipA] of directions([0, 0], [1, 0], 0)) {
          for (const [c, d, flipB] of directions([0, y], [4, y], 0)) {
            const label = `y=${y}, short reversed=${flipA}, long reversed=${flipB}`
            const bounded = modeA === 'ray' && modeB === 'ray' && flipA !== flipB
            // Opposing rays face inward here. Their common span runs between their origins.
            const expected = (p, q, length) => {
              if (y > limit) return result([])
              if (!bounded) return infiniteOverlap
              const span = Math.abs(q[0] - p[0])
              return { ...result([p, [q[0], p[1]]], [0, span / length]), kind: 'overlap' }
            }
            assert.deepEqual(api.intersectLineLine2(a, b, c, d, { modeA, modeB, tolerance }),
              expected(a, c, 1), `short first, ${label}`)
            assert.deepEqual(api.intersectLineLine2(c, d, a, b, { modeA: modeB, modeB: modeA, tolerance }),
              expected(c, a, 4), `long first, ${label}`)
          }
        }
      }
    })
  }

  // Only segments can reverse without extending the domain across the gap.
  const gapDirections = (mode, near, far) =>
    mode === 'ray' ? [[near, far, 0]] : directions(near, far, 0)
  const gapModes = [['segment', 'segment'], ['segment', 'ray'], ['ray', 'segment']]
  for (const [modeA, modeB] of gapModes) {
    for (const [label, gap] of [['e', e], ['one ULP above e', e * (1 + Number.EPSILON)], ['2e', 2 * e]]) {
      test(`${name} collinear ${modeA}/${modeB} gap ${label} must fit both parameters`, () => {
        // Anchor the gap at zero so the ULP survives. The long side admits all
        // three gaps, but only e fits the unit side's parameter tolerance.
        const left = [0, 0], right = [gap, 0]
        for (const [a, b, ta] of gapDirections(modeA, left, [-1, 0])) {
          for (const [c, d, tb] of gapDirections(modeB, right, [4 + gap, 0])) {
            // The interval start on the first operand can lie beyond t = 1.
            const ab = ta ? result([right], [1 + e]) : result([left], [0])
            const ba = tb ? result([left], [1 + e / 4]) : result([right], [0])
            const ends = `short at t=${ta}, long at t=${tb}`
            assert.deepEqual(api.intersectLineLine2(a, b, c, d, { modeA, modeB, tolerance }),
              gap === e ? ab : result([]), `short first, ${ends}`)
            assert.deepEqual(api.intersectLineLine2(c, d, a, b, { modeA: modeB, modeB: modeA, tolerance }),
              gap === e ? ba : result([]), `long first, ${ends}`)
          }
        }
      })
    }
  }

  test(`${name} collinear segment gap uses each parameter's relative scale`, () => {
    const options = { tolerance: new sdk.KJTolerance({ absolute: 2 ** -50, relative: e }) }
    const gap = e * (1 + e)
    const a = [-1, 0], b = [0, 0], c = [gap, 0], d = [4 + gap, 0]
    // gap/4 < e on the long segment. On the short one, e < gap < e*(1+gap),
    // so only the extension past t = 1 fits, not the one before t = 0.
    assert.deepEqual(api.intersectLineLine2(a, b, c, d, options), result([c], [1 + gap]))
    assert.deepEqual(api.intersectLineLine2(c, d, a, b, options), result([c], [0]))
    assert.deepEqual(api.intersectLineLine2(b, a, c, d, options), result([]))
    assert.deepEqual(api.intersectLineLine2(c, d, b, a, options), result([]))
  })

  for (const [modeA, modeB] of gapModes) {
    test(`${name} ${modeA}/${modeB} gaps must pass on both dominant axes`, () => {
      const t = e / 16
      const a = [0, 0], b = [-0.5, t - 0.5]
      // Only the small gap fits both projections. The last pair even
      // overlaps on y, while the x gap exceeds the short span's allowance.
      for (const [x, y] of [[1, 1], [3, 1], [1, 3], [3, -1]]) {
        const c = [x * e / 4, y * e / 4], d = [c[0] + 0.5 - t, c[1] + 0.5]
        const hit = x === 1 && y === 1
        assert.deepEqual(api.intersectLineLine2(a, b, c, d, { modeA, modeB, tolerance }),
          hit ? result([a], [0]) : result([]))
        assert.deepEqual(api.intersectLineLine2(c, d, a, b, { modeA: modeB, modeB: modeA, tolerance }),
          hit ? result([c], [0]) : result([]))
      }
    })
  }

  const rays = { modeA: 'ray', modeB: 'ray', tolerance }
  const span = (start, end, t) => ({ ...result([start, end], [0, t]), kind: 'overlap' })
  function checkOpposingRays(a, b, c, d, ab, ba) {
    assert.deepEqual(api.intersectLineLine2(a, b, c, d, rays), ab, 'short ray first')
    assert.deepEqual(api.intersectLineLine2(c, d, a, b, rays), ba, 'long ray first')
  }

  for (const x of [2 * e, e, -e, -2 * e]) {
    test(`${name} opposing shallow rays with signed span ${x / e}e`, () => {
      const a = [0, 0], b = [1, 0], c = [x, e / 8], d = [x - 4, 3 * e / 8]
      if (x === 2 * e) {
        // Project onto the first ray. On the long ray x = 0 at t = e/2.
        checkOpposingRays(a, b, c, d, span(a, [2 * e, 0], 2 * e),
          span(c, [0, e / 8 + e * e / 8], e / 2))
      } else if (x === -2 * e) {
        checkOpposingRays(a, b, c, d, result([]), result([]))
      } else {
        // A collapsed span and a tolerated gap both use the interval start.
        checkOpposingRays(a, b, c, d, result([a], [0]), result([c], [0]))
      }
    })
  }

  for (const axis of ['x', 'y']) {
    const at = x => axis === 'x' ? [x, 0] : [0, x]
    const below = e * (1 - Number.EPSILON / 2), above = e * (1 + Number.EPSILON)
    for (const x of [below, e, above, -below, -e, -above]) {
      test(`${name} opposing collinear rays on ${axis} at signed span ${x}`, () => {
        const a = at(0), b = at(1), c = at(x), d = at(x - 4)
        if (x === above) {
          // Rounding x - 4 changes the long span by 2^-72. Its parameter still rounds to x/4.
          checkOpposingRays(a, b, c, d, span(a, c, x), span(c, a, x / 4))
        } else if (x === -above) {
          checkOpposingRays(a, b, c, d, result([]), result([]))
        } else {
          checkOpposingRays(a, b, c, d, result([a], [0]), result([c], [0]))
        }
      })
    }
  }

  test(`${name} parallel lines use the nearest endpoints for the relative offset limit`, () => {
    // The closest endpoints differ by 2^29 in x. At y = 2^-50 * 2^29 the long
    // direction's area is 2e. One step higher, only this nearest pair fails.
    const x = 1 + 2 ** 29
    const options = { modeA: 'line', modeB: 'line', tolerance }
    for (const y of [e / 2, e / 2 * (1 + Number.EPSILON)]) {
      const expected = y === e / 2 ? infiniteOverlap : result([])
      for (const [a, b] of directions([0, 0], [1, 0], 0)) {
        for (const [c, d] of directions([x, y], [x + 4, y], 0)) {
          assert.deepEqual(api.intersectLineLine2(a, b, c, d, options), expected)
          assert.deepEqual(api.intersectLineLine2(c, d, a, b, options), expected)
        }
      }
    }
  })

  test(`${name} a shallow crossing beyond both defining spans keeps the parallel threshold`, () => {
    // Both forward rays reach x = 5, but neither defining span straddles the other support.
    const a = [0, 0], b = [1, 0], c = [0, 5 * e / 16], d = [4, e / 16]
    for (const modeA of unbounded) for (const modeB of unbounded) {
      assert.deepEqual(api.intersectLineLine2(a, b, c, d, { modeA, modeB, tolerance }), result([]))
      assert.deepEqual(api.intersectLineLine2(c, d, a, b, { modeA: modeB, modeB: modeA, tolerance }), result([]))
    }
  })

  test(`${name} reversing a finite span beside a shallow line cannot create overlap`, () => {
    const h = 2 ** 40
    for (const [a, b] of directions([0, 0], [h, 0], 0)) {
      for (const [c, d] of directions([0, 0.25], [h / 2, 1 / 16], 0)) {
        // The supporting lines meet at x = 2h/3 beyond the segment.
        assert.deepEqual(api.intersectLineLine2(a, b, c, d, { modeA: 'line' }), result([]))
        assert.deepEqual(api.intersectLineLine2(c, d, a, b, { modeB: 'line' }), result([]))
      }
    }
  })

  test(`${name} shallow crossings keep both parameters across all line domains`, () => {
    const h = 2 ** 40
    const a = [0, 0], b = [h, 0], c = [h / 4, 3 / 16], d = [1.5 * h, -7 / 16]
    const modes = ['segment', 'ray', 'line']
    for (const modeA of modes) for (const modeB of modes) {
      const options = { modeA, modeB }
      // x = 5h/8. Only the reverse projection fails the alignment check.
      // Round each parameter directly, including 7/10 on reversal.
      const point = [[5 * h / 8, 0]]
      assert.deepEqual(api.intersectLineLine2(a, b, c, d, options), result(point, [5 / 8], [3 / 10]))
      assert.deepEqual(api.intersectLineLine2(d, c, a, b, options), result(point, [7 / 10], [5 / 8]))
      assert.deepEqual(api.intersectLineLine2(a, b, [0, 1], b, options), result([b], [1], [1]))
    }
  })

  test(`${name} shallow span test precedes rounding a parameter to one`, () => {
    const h = 2 ** 40
    const at = y => api.intersectLineLine2([0, 0], [h, 0], [0, 0.25], [h / 2, y])
    const endpoint = result([[h / 2, 0]], [0.5], [1])
    assert.deepEqual(at(-min), endpoint)
    assert.deepEqual(at(0), endpoint)
    assert.deepEqual(at(min), result([]))
  })

  test(`${name} a distant segment meets a forward ray but misses a backward ray`, () => {
    const h = 2 ** 40
    const a = [0, 0], c = [0, 1], d = [h, 0]
    for (const [p, q, t] of directions(c, d, 1)) {
      for (const step of [0.25, 1, h]) {
        const b = [step, 0]
        assert.deepEqual(api.intersectLineLine2(a, b, p, q, { modeA: 'ray' }), result([d], [h / step], [t]))
        assert.deepEqual(api.intersectLineLine2(p, q, a, b, { modeB: 'ray' }), result([d], [t], [h / step]))
        assert.deepEqual(api.intersectLineLine2(a, [-step, 0], p, q, { modeA: 'ray' }), result([]))
      }
    }
    // Both supports would have to be extended to reach x = h. The
    // parallel threshold still applies when neither span straddles.
    const lines = { modeA: 'line', modeB: 'line' }
    assert.deepEqual(api.intersectLineLine2(a, [1, 0], c, [1, 1 - 1 / h], lines), result([]))
  })

  for (const exponent of [-530, 0, 600, 1014]) {
    const label = `${name} at 2^${exponent}`
    const options = exponent < 0 ? tight : {}
    const s = 2 ** exponent
    const unit = 13 * s
    const offset = exponent === 0 ? 2 ** 50 : 7
    // Exact similarity using 5² + 12² = 13². The small case needs a smaller area floor.
    const p = (x, y) => [(offset + 5 * x - 12 * y) * s, (12 * x + 5 * y - offset) * s]
    const origin = p(0, 0)
    const [low, high] = [p(6, -8), p(6, 8)]

    test(`${label} line-line swaps domains and reverses either direction`, () => {
      // x = 6 meets y = 5 + x/2 at high. The sine of the angle is 2/sqrt(5).
      const at = (x) => p(x, 5 + x / 2)
      for (const mode of ['segment', 'line']) {
        const x = mode === 'segment' ? 0 : 12
        for (const [a, b, t] of directions(p(6, -12), p(6, 20), 5 / 8)) {
          for (const [c, d, v] of directions(at(x), at(x + 24), (6 - x) / 24)) {
            const ab = api.intersectLineLine2(a, b, c, d, { ...options, modeB: mode })
            const ba = api.intersectLineLine2(c, d, a, b, { ...options, modeA: mode })
            assert.deepEqual(ab, result([high], [t], [v]))
            assert.deepEqual(ba, result([high], [v], [t]))
          }
        }
      }
    })

    test(`${label} line-circle reverses roots and complements their parameters`, () => {
      const intersect = (a, b) => api.intersectLineCircle2(a, b, origin, 10 * unit, options)
      function check(x, y, points, ts) {
        const a = p(x, y)
        const b = p(x, 20)
        const reversed = ts.toReversed().map((t) => 1 - t)
        assert.deepEqual(intersect(a, b), result(points, ts))
        assert.deepEqual(intersect(b, a), result(points.toReversed(), reversed))
      }
      check(6, -12, [low, high], [1 / 8, 5 / 8])
      check(6, 4, [high], [1 / 4]) // The low root is outside the segment.
      check(10, -12, [p(10, 0)], [3 / 8])
      check(11, -12, [], [])
    })

    test(`${label} circle exchange reverses only a two-point chord`, () => {
      function check(a, b, expected) {
        const { points } = expected
        const swapped = points.length === 2 ? result(points.toReversed()) : expected
        assert.deepEqual(api.intersectCircleCircle2(...a, ...b, options), expected)
        assert.deepEqual(api.intersectCircleCircle2(...b, ...a, options), swapped)
      }
      // 6² + 8² = 10² and 15² + 8² = 17². Left of the directed centers comes first.
      const a = [origin, 10 * unit]
      const point = [p(10, 0), 0]
      const contact = result([p(10, 0)])
      check(a, [p(21, 0), 17 * unit], result([high, low]))
      check(a, [p(27, 0), 17 * unit], contact)
      check(a, [p(-7, 0), 17 * unit], contact)
      check(a, [origin, 17 * unit], result([]))
      check(a, a, { ...result([]), kind: 'overlap', infinite: true })
      check(a, point, contact)
      check(point, point, contact)
      if (exponent === 0) {
        const d = 2 ** -32 // Distinct centers within the default absolute tolerance.
        const b = [2 * d, -2 * d]
        check([[0, 0], 0], [b, 0], result([[d, -d]]))
        check([[0, 0], d], [b, 0], result([b]))
      }
    })

    test(`${label} orientation swaps vectors at a fixed origin`, () => {
      const b = p(21, 0)
      function check(c, sign) {
        assert.equal(api.orientation2(origin, b, c, options), sign)
        assert.equal(api.orientation2(origin, c, b, options), sign ? -sign : 0)
      }
      check(high, 1)
      check(low, -1)
      check(p(6, 0), 0)
      if (exponent > 0) check(p(6, 2 ** -40), 0) // Nonzero turn within relative tolerance.
    })
  }
}
