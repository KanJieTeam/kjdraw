import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, test } from 'node:test'
import * as sdk from '../packages/kjdraw-sdk/src/index.js'

// Keep the public SDK on its reference path. Calling the actual WASM adapter
// directly leaves the global registry alone and cannot fall back via dispatch.
const asset = new URL('../web/public/kjcore/kjcore.wasm', import.meta.url)
const { instance } = await WebAssembly.instantiate(await readFile(asset))
const wasm = sdk.createWasmGeometryBackend(instance)
assert.equal(wasm.authoritative, true)
assert.equal(wasm.abi, sdk.KJCORE_WASM_ABI)
assert.equal(sdk.getGeometryBackendStatus().mode, 'reference')

const options = (absolute, relative = 2 ** -120) => ({
  tolerance: new sdk.KJTolerance({ absolute, relative }),
})
const tight = options(2 ** -120)
const smallest = options(Number.MIN_VALUE, Number.MIN_VALUE)
const none = { kind: 'none', points: [], parametersA: [], parametersB: [] }
const infinite = { ...none, kind: 'overlap', infinite: true }
const hit = (point, t, u) => ({ kind: 'point', points: [point], parametersA: [t], parametersB: [u] })

function orientations(turn) {
  // Only cycle when the determinant stays on the same side of the tolerance
  // for all three origins. The relative scale depends on the chosen origin.
  function permutations(a, b, c, sign, opts) {
    const orders = [[a, b, c], [b, c, a], [c, a, b], [a, c, b], [c, b, a], [b, a, c]]
    const opposite = sign === 0 ? 0 : -sign
    assert.deepEqual(orders.map(triple => turn(...triple, opts)), [sign, sign, sign, opposite, opposite, opposite])
  }

  for (const [absolute, sign] of [[25 - 2 ** -48, 1], [25, 0], [25 + 2 ** -48, 0]]) {
    test(`orientation compares the unrounded determinant with absolute ${absolute}`, () => {
      // n^2 - (n-5)(n+5) = 25, even though the two products round alike.
      const n = 2 ** 32
      permutations([0, 0], [n, n - 5], [n + 5, n], sign, options(absolute))
    })
  }

  test('orientation uses the relative scale at the first vertex', () => {
    const n = 2 ** 42
    // |sin| = 1/sqrt(n^2+1), strictly between these adjacent binary64 values.
    for (const [relative, sign] of [[(1 - 2 ** -53) / n, 1], [1 / n, 0]]) {
      const opts = options(2 ** -120, relative)
      assert.equal(turn([0, 0], [n, 0], [n, 1], opts), sign)
      assert.equal(turn([0, 0], [n, 1], [n, 0], opts), sign ? -1 : 0)
    }
  })

  test('orientation retains the short edge when the opposite vertex is remote', () => {
    const m = 2 ** 80
    permutations([-3, 1], [1, -2], [m, m], 1, tight) // 7m + 5
  })

  for (const exponent of [300, 600]) {
    test(`orientation survives overflow of scale or products at 2^${exponent}`, () => {
      const h = 2 ** exponent
      permutations([0, 0], [3 * h, h], [h, 2 * h], 1) // 5h^2
    })
  }

  test('an overflowing pair of equal products is still collinear', () => {
    const h = 2 ** 600
    permutations([0, 0], [3 * h, h], [6 * h, 2 * h], 0)
  })

  test('orientation spans 1050 binary exponents without losing the short edge', () => {
    const h = 2 ** 500, u = 2 ** -550
    permutations([0, 0], [3 * h, h], [-u, 2 * u], 1, smallest) // 7 * 2^-50
  })

  test('orientation just above the smallest positive absolute tolerance', () => {
    const u = 2 ** -538
    permutations([0, 0], [8 * u, 3 * u], [u, u], 1, smallest) // 5u^2 = 1.25 * MIN_VALUE
  })
}

function linePairs(lines) {
  const e = 2 ** -20
  const opts = options(e)
  const projection = {
    kind: 'overlap', points: [[1, 0], [3, 0]], parametersA: [0.25, 0.75], parametersB: [],
  }

  test('parallel offset at the absolute limit projects onto A, one ULP farther misses', () => {
    const at = (y, modes) => lines([0, 0], [4, 0], [1, y], [3, y], { ...opts, ...modes })
    assert.deepEqual(at(e / 4), projection)
    assert.deepEqual(at(e / 4, { modeB: 'line' }), {
      kind: 'overlap', points: [[0, 0], [4, 0]], parametersA: [0, 1], parametersB: [],
    })
    assert.deepEqual(at(e / 4 * (1 + Number.EPSILON)), none)
  })

  test('collinear rays respect direction, finite endpoints, and closed contact', () => {
    const a = [0, 0], b = [1, 0], c = [2, 0], d = [3, 0]
    const ray = { modeB: 'ray' }
    const rays = { modeA: 'ray', modeB: 'ray' }
    assert.deepEqual(lines(a, b, c, d, ray), none)
    assert.deepEqual(lines(c, d, a, b, { modeA: 'ray' }), none)
    assert.deepEqual(lines(a, b, b, d, ray), {
      kind: 'point', points: [b], parametersA: [1], parametersB: [],
    })
    assert.deepEqual(lines(a, b, c, d, rays), infinite)
    assert.deepEqual(lines(b, a, c, d, rays), none)
    assert.deepEqual(lines(a, b, c, b, rays), {
      kind: 'overlap', points: [a, c], parametersA: [0, 2], parametersB: [],
    })
    assert.deepEqual(lines(c, b, a, b, rays), {
      kind: 'overlap', points: [c, a], parametersA: [0, 2], parametersB: [],
    })
  })

  test('a shared endpoint survives the near-parallel filter in either direction', () => {
    const p = [2 ** 40, 0]
    for (const [a, ta] of [[[[0, 0], p], 1], [[p, [0, 0]], 0]]) {
      for (const [b, tb] of [[[[0, 1], p], 1], [[p, [0, 1]], 0]]) {
        assert.deepEqual(lines(...a, ...b), hit(p, ta, tb))
        assert.deepEqual(lines(...b, ...a), hit(p, tb, ta))
      }
    }
  })

  test('moving the origin of a collinear line preserves a bounded overlap', () => {
    const distance = 2 ** 40
    const a = [0, 0], b = [1, 0]
    for (const shift of [0, -distance, distance]) {
      assert.deepEqual(lines([shift, 0], [shift + 1, 0], a, b, { modeA: 'line' }), {
        kind: 'overlap', points: [a, b], parametersA: [0 - shift, 1 - shift], parametersB: [],
      })
    }
  })

  test('separated parallel segments do not project past the overflow boundary', () => {
    const m = Number.MAX_VALUE, h = 2 ** 1023, u = 2 ** 971
    const a = [[0, m / 2], [m / 2, m]], b = [[h, m - u], [h + u, m]]
    assert.deepEqual(lines(...a, ...b), none)
    assert.deepEqual(lines(...b, ...a), none)
  })

  test('near-parallel crossing at the determinant limit projects on the dominant axis', () => {
    const h = e / 8
    assert.deepEqual(lines([0, 0], [4, 0], [1, -h], [3, h], opts), projection)
    assert.deepEqual(lines([0, 4], [0, 0], [h, 3], [-h, 1], opts),
      { ...projection, points: [[0, 3], [0, 1]] })
  })

  test('one ULP above the parallel threshold gives a single crossing', () => {
    const h = e / 8 * (1 + Number.EPSILON)
    assert.deepEqual(lines([0, 0], [4, 0], [1, -h], [3, h], opts), hit([2, 0], 0.5, 0.5))
  })

  test('segment and ray limits include equality but exclude an excess hidden by rounding', () => {
    const delta = 2 ** -80
    for (const [modeA, x, step] of [['segment', 1 + e, 1], ['ray', -e, -1]]) {
      const a = [[0, 0], [1, 0]]
      const b = [[x, -delta], [x + step, 1]]
      // t = x + step * delta/(1+delta) rounds to x, outside by a positive amount.
      assert.deepEqual(lines(...a, [x, -1], [x, 1], { ...opts, modeA }), hit([x, 0], x, 0.5))
      assert.deepEqual(lines(...a, ...b, { ...opts, modeA }), none)
      assert.deepEqual(lines(...b, ...a, { ...opts, modeB: modeA }), none)
      assert.deepEqual(lines(...a, ...b, { ...opts, modeA: 'line' }), hit([x, 0], x, delta))
    }
  })

  test('relative segment limit solves t <= 1 + t/8, including t = 8/7', () => {
    const at = x => lines([0, 0], [7, 0], [x, -1], [x, 1], options(e, 1 / 8))
    assert.deepEqual(at(8), hit([8, 0], 8 / 7, 0.5))
    assert.deepEqual(at(8 + 2 ** -49), none)
  })

  function crossing(a, b, point, t, u) {
    assert.deepEqual(lines(...a, ...b, tight), hit(point, t, u))
    assert.deepEqual(lines(...b, ...a, tight), hit(point, u, t))
    assert.deepEqual(lines(a[1], a[0], b[1], b[0], tight), hit(point, 1 - t, 1 - u))
  }

  test('translated nonparallel segments with cancelling products preserve both parameters', () => {
    const n = 2 ** 34
    // Directions before stretching have determinant (n+3)(n-3) - n^2 = -9.
    const a = k => [7 + k * (n + 3), -11 + k * n]
    const b = k => [7 + k * n, -11 + k * (n - 3)]
    crossing([a(-1), a(3)], [b(-3), b(1)], [7, -11], 0.25, 0.75)
  })

  test('a rounded midpoint parameter must not erase a representable intersection', () => {
    const m = 2 ** 80
    // y = 2x and x = 3. Both (m+3)/(2m) and (m-3)/(2m) round to 1/2.
    crossing([[-m, -2 * m], [m, 2 * m]], [[3, -2], [3, 30]], [3, 6], 0.5, 0.25)
  })

  for (const power of [0, 300, 600]) {
    test(`perpendicular segments under uniform scaling by 2^${power}`, () => {
      const s = 2 ** power
      crossing([[-s, s], [7 * s, s]], [[s, -5 * s], [s, 3 * s]], [s, s], 0.25, 0.75)
    })
  }
}

function circlePairs(circles) {
  test('coincident point circles have one intersection', () => {
    assert.deepEqual(circles([3, 4], 0, [3, 4], 0), {
      kind: 'point', points: [[3, 4]], parametersA: [], parametersB: [],
    })
  })
  const contacts = (...points) => ({ ...none, kind: 'point', points })

  function both(a, ra, b, rb, expected, opts) {
    assert.deepEqual(circles(a, ra, b, rb, opts), expected)
    // For a secant the first point lies to the left of the directed line of centers.
    assert.deepEqual(circles(b, rb, a, ra, opts), { ...expected, points: [...expected.points].reverse() })
  }

  const gap = 2 ** -31
  test('a tolerated point circle returns its center with positive zeros', () => {
    both([1, 0], 1 + gap, [0, 0], 0, contacts([0, 0]))
    both([1, 0], 1 - gap, [-0, -0], -0, contacts([0, 0]))
  })

  test('a point circle at MAX_VALUE stays finite when the radical axis foot overflows', () => {
    const m = Number.MAX_VALUE
    both([m / 2, 0], 2 ** 1023, [m, 0], 0, contacts([m, 0]))
  })

  // At d = 1 the imaginary half-height is |1 - r²| / 2. Outside, the
  // distance gap is larger. Inside, the height exceeds it by gap² / 2.
  for (const [gate, radius, limit, ulpBelow] of [
    ['distance', 1 - gap, gap, gap * Number.EPSILON / 2],
    ['imaginary half-height', 1 + gap, gap + gap * gap / 2, gap * Number.EPSILON],
  ]) {
    test(`point circle at the ${gate} limit misses with one ULP less tolerance`, () => {
      const a = [2, -2], b = [2, -1]
      both(a, radius, b, 0, none, options(limit - ulpBelow))
      both(a, radius, b, 0, contacts([2, -1]), options(limit))
    })
  }

  for (const power of [-1074, -600, 0, 600, 1017]) {
    test(`translated, rotated and reflected secants at scale 2^${power}`, () => {
      // Centers (0,0) and (14,0) share (5,±12) by the 5-12-13 and 9-12-15 triangles.
      const s = 2 ** power
      for (const sign of [1, -1]) {
        // (3x-4y, 4x+3y) rotates and scales by 5. Reflection reverses the order.
        const p = (x, y) => [(7 + 3 * x - 4 * y) * s, sign * (4 * x + 3 * y - 11) * s]
        both(p(0, 0), 65 * s, p(14, 0), 75 * s,
          contacts(p(5, sign * 12), p(5, -sign * 12)), smallest)
      }
    })
  }

  test('external tangency survives overflow of both the distance and the radius sum', () => {
    const m = Number.MAX_VALUE
    both([-m, 7], m, [m, 7], m, contacts([0, 7]))
  })

  test('a radius ratio of 2^1048 preserves a subnormal chord offset and both endpoints', () => {
    const big = 2 ** 1023, small = 2 ** -25
    // Subtracting the circle equations gives x = -small²/(2 big) = -2^-1074.
    // sqrt(small² - x²) rounds to small, far below the default distance tolerance here.
    const x = -Number.MIN_VALUE
    both([-big, 0], big, [0, 0], small, contacts([x, small], [x, -small]))
  })

  test('an oblique chord retains the small coordinate after cancellation', () => {
    const u = 2 ** -50
    // x+y = 2 and x²+y² = (2+u)². The smaller root is
    // 1-sqrt(1+2u+u²/2) = -u+u²/4+O(u³). Rounding the root of the
    // radicand before subtraction would lose two ULPs of the result.
    const x = -u + u * u / 4
    both([0, 0], 2 + u, [2, 2], 2 + u, contacts([x, 2 + u], [2 + u, x]))
  })

  test('two distinct endpoints that round to the same point are unrepresentable', () => {
    const y = 2 ** 80
    // Both (3, y ± 4) round to (3, y).
    assert.throws(() => circles([0, y], 5, [6, y], 5), sdk.KJValidationError)
  })

  const delta = 2 ** -80
  test('concentric circles compare the radius difference before rounding', () => {
    const a = [3, -4], u = 2 ** -40
    both(a, 1, a, 1, infinite)
    both(a, 1 + u, a, u, infinite, options(1))
    // Both radii are exact, but their difference 1 + delta rounds down to 1.
    both(a, 1 + u, a, u - delta, none, options(1))
  })

  const r = 2 ** 30
  for (const [name, opts] of [['absolute', options(1)], ['relative', options(2 ** -120, 1 / r)]]) {
    test(`coincidence includes both ${name} limits and excludes either excess`, () => {
      // epsilon = 1. The predecessor of r-1 is one ULP (2^-23) smaller.
      both([0, 0], r, [1, 0], r - 1, infinite, opts)
      both([0, 0], r, [1, 0], r - 1 - 2 ** -23, none, opts)
      // d = 1 + delta rounds to 1. The midpoint rounds to 1/2 and sqrt(r²-d²/4) to r.
      both([-delta, 0], r, [1, 0], r, contacts([0.5, r], [0.5, -r]), opts)
    })
  }

  // Move A by ±delta so the rounded center distance always looks tangent.
  // For d = 2-z the external chord foot measured from A is 1-z/2.
  // For d = 1+z the internal foot is 2-z+3z²/(2d). Thus h² = ra²-foot²
  // is z-z²/4 or 4z-7z²+O(z³), respectively.
  for (const [side, ra, d, shift, h] of [
    ['external', 1, 2, delta, 2 ** -40],
    ['internal', 2, 1, -delta, 2 ** -39],
  ]) {
    const b = [d, 0]
    const tangent = contacts([ra, 0])
    test(`${side} tangency gives one point, a positive chord shorter than epsilon gives two`, () => {
      both([0, 0], ra, b, 1, tangent, tight)
      both([shift, 0], ra, b, 1, contacts([ra, h], [ra, -h]), options(4 * h))
    })

    test(`${side} gap within epsilon still requires the unrounded imaginary half-height`, () => {
      // At z = -delta the imaginary half-height rounds to h but strictly exceeds it.
      both([-shift, 0], ra, b, 1, none, options(h))
      both([-shift, 0], ra, b, 1, tangent, options(h * (1 + Number.EPSILON)))
    })
  }

  for (const [side, d] of [['external', 50], ['internal', 24]]) {
    test(`${side} imaginary half-height includes equality and rejects one ULP less tolerance`, () => {
      // At x = 37 both circles have y² = 35²-37² = 5²-13² = -12².
      // The distance gap (10 outside, 6 inside) passes either tolerance.
      both([0, 0], 35, [d, 0], 5, contacts([37, 0]), options(12))
      both([0, 0], 35, [d, 0], 5, none, options(12 - 2 ** -49))
    })
  }

  test('external gap must fit the distance limit even when the imaginary half-height fits', () => {
    // epsilon = d/2, so |imaginary height|² = d²/4-4 < epsilon².
    // The gap d-4 fits iff d <= 8. The second distance rounds down to 8.
    const opts = options(2 ** -120, 0.5)
    both([0, 0], 2, [8, 0], 2, contacts([4, 0]), opts)
    both([0, 0], 2, [8, delta], 2, none, opts)
  })
}

for (const [label, api] of [['JS reference', sdk], ['KJCore WASM', wasm]]) {
  describe(label, () => {
    orientations(api.orientation2)
    linePairs(api.intersectLineLine2)
    describe('circle-circle', () => circlePairs(api.intersectCircleCircle2))
  })
}
