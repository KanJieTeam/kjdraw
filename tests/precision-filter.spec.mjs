import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, test } from 'node:test'
import { pathToFileURL } from 'node:url'

// Run the same independent expectations against an optional pre-filter snapshot.
async function suite(label, root, asset = new URL('kjcore.wasm', root)) {
  const js = await import(new URL('geometry/intersections.js', root))
  const { createWasmGeometryBackend } = await import(new URL('geometry/wasm.js', root))
  const { instance } = await WebAssembly.instantiate(await readFile(asset))
  const wasm = createWasmGeometryBackend(instance)
  assert.equal(wasm.authoritative, true)
  describe(`${label} JS`, () => cases(js))
  describe(`${label} WASM`, () => cases(wasm))
}

const o = [0, 0], tiny = 2 ** -70, u = 2 ** -53
const tight = { tolerance: { absolute: tiny, relative: tiny } }
const limits = [['absolute', 16, 1 / 16, tiny], ['relative', 15, tiny, 1 / 16]]
const points = (values, parametersA = [], parametersB = []) => ({
  kind: values.length ? 'point' : 'none', points: values, parametersA, parametersB,
})
const none = points([])
const degenerate = { name: 'KJValidationError', message: /non-zero|degenerate direction/ }
const collapsed = { name: 'KJValidationError', message: /distinct finite points/ }

function cases({ intersectLineLine2: ll, intersectLineCircle2: lc, intersectCircleCircle2: cc }) {
  test('subnormal tolerance times the determinant can underflow', () => {
    const h = 2 ** -200
    const opts = { tolerance: { absolute: Number.MIN_VALUE, relative: Number.MIN_VALUE } }
    const at = x => ll(o, [h, 0], [x, 0], [x, h], opts)
    assert.deepEqual(at(h), points([[h, 0]], [1], [0]))
    assert.deepEqual(at(h * (1 + Number.EPSILON)), none)
    assert.deepEqual(at(2 * h), none)
  })

  for (const [name, span, absolute, relative] of limits) {
    const opts = { tolerance: { absolute, relative } }
    test(`${name} segment and ray boundaries on either operand`, () => {
      // Upper t = 17/16 (absolute) or 16/15 (relative). Lower t = -1/16.
      const a = [o, [span, 0]]
      for (const [mode, x, sign] of [['segment', span + 1, 1], ['ray', -span / 16, -1]]) {
        const b = [[x, -1], [x, 1]]
        const left = { ...opts, modeA: mode }, right = { ...opts, modeB: mode }
        assert.deepEqual(ll(...a, ...b, left), points([[x, 0]], [x / span], [0.5]))
        assert.deepEqual(ll(...b, ...a, right), points([[x, 0]], [0.5], [x / span]))
        // The oblique crossing exceeds the limit by tiny/(1+tiny) in x but rounds to x.
        const tilted = [[x, -tiny], [x + sign, 1]]
        assert.deepEqual(ll(...a, ...tilted, { ...opts, modeA: 'line' }), points([[x, 0]], [x / span], [tiny]))
        for (const outside of [tilted, [[x + sign * 8, -1], [x + sign * 8, 1]]]) {
          assert.deepEqual(ll(...a, ...outside, left), none)
          assert.deepEqual(ll(...outside, ...a, right), none)
        }
      }
    })

    test(`${name} squared direction threshold precedes separation`, () => {
      const far = [[8, -1], [8, 1]]
      for (const end of [o, [1 / 8, 0], [1 / 4, 0]]) {
        assert.throws(() => ll(o, end, ...far, opts), degenerate)
        assert.throws(() => ll(...far, o, end, opts), degenerate)
        assert.throws(() => lc(o, end, [8, 8], 1, opts), degenerate)
      }
      // The length rounds to 1/4 but its exact square exceeds 1/16.
      const a = [[-tiny, 0], [0.25, 0]]
      assert.deepEqual(ll(...a, [0.25, -1], [0.25, 1], opts), points([a[1]], [1], [0.5]))
      assert.deepEqual(lc(...a, [0.25, 1], 1, opts), points([a[1]], [1]))
    })

    test(`${name} external and contained gaps also test the imaginary half-chord`, () => {
      // Both gaps fit 1/16. Both imaginary heights lie strictly between 1/16 and 2/16.
      const g = 2 ** -9
      for (const [ra, d, rb, foot] of [[1 - 2 * g, 2, 1 - 2 * g, 1], [2, 1, 1 - g, 2 + g - g * g / 2]]) {
        const expected = relative > absolute ? points([[foot, 0]]) : none
        assert.deepEqual(cc(o, ra, [d, 0], rb, opts), expected)
        assert.deepEqual(cc([d, 0], rb, o, ra, opts), expected)
      }
    })
  }

  test('a cancelled numerator places the exact endpoint behind the ray in binary64', () => {
    // p = b0 + 3(b1-b0). Rounding 1.5 + 3u to 1.5 + 4u gives a spurious negative t.
    const p = [0.5, 0.5 + 3 * u], a = [p, [0.5, 1.5]], b = [[-1, -1], [-0.5, -0.5 + u]]
    assert.deepEqual(ll(...a, ...b, { ...tight, modeA: 'ray', modeB: 'ray' }), points([p], [0], [3]))
    assert.deepEqual(ll(...b, ...a, { ...tight, modeA: 'line' }), points([p], [3], [0]))
  })

  test('cancelling products retain a crossing and near-parallel projection', () => {
    const v = 2 ** -27 // (1+v)(1-v) rounds to 1, yet the determinant is 4v².
    assert.deepEqual(ll([-1, -1 - v], [1, 1 + v], [v - 1, -1], [1 - v, 1], tight), points([o], [0.5], [0.5]))
    const end = [1, 0] // The supports meet at t = -1 but the spans project onto each other.
    assert.deepEqual(ll(o, end, [0, tiny / 2], [1, tiny], tight),
      { ...points([o, end], [0, 1]), kind: 'overlap' })
  })

  test('line-circle cancellation cannot discard a secant, tangent or rejection', () => {
    // Translation rounds 6u to 8u. On y=x the roots in units of u from 1/2
    // are 3 ± sqrt((r/u)²/2 - 9). At r=17u/4 both round to the same point.
    const diagonal = r => lc([-2, -2], [2, 2], [0.5, 0.5 + 6 * u], r, tight)
    const at = k => [0.5 + k * u, 0.5 + k * u]
    assert.deepEqual(diagonal(5 * u), points([at(1), at(5)], [0.625, 0.625 + u]))
    assert.throws(() => diagonal(17 * u / 4), collapsed)
    assert.deepEqual(diagonal(4 * u), none)
    const r = 1 + 3 * 2 ** -27 // r²·2.25 - (1.5r)² rounds negative.
    const cut = y => lc([-0.75, r], [0.75, r], [0, y], r)
    const delta = r * 2 ** -61, h = r * 2 ** -30 // Exact half-chord squared = h²(1-2^-62).
    assert.deepEqual(cut(-delta), none)
    assert.deepEqual(cut(0), points([[0, r]], [0.5]))
    assert.deepEqual(cut(delta), points([[-h, r], [h, r]], [0.5 - h / 1.5, 0.5 + h / 1.5]))
  })

  test('circle tangency and near-tangency preserve root counts and order', () => {
    const r = 1 + 7 * 2 ** -26 // (3r)² + (4r)² rounds below (5r)².
    assert.deepEqual(cc(o, 10 * r, [3 * r, 4 * r], 5 * r, tight), points([[6 * r, 8 * r]]))
    assert.deepEqual(cc(o, 5 * r, [6 * r, 8 * r], 5 * r, tight), points([[3 * r, 4 * r]]))
    const w = 2 ** -50, h = 2 ** -24 // ra²-x² = rb²-(x-d)² = 4w.
    for (const [ra, d, x] of [[1 + w, 2 - 2 * w, 1 - w], [2 + w / 2, 1 + w / 2, 2 - w / 2]]) {
      assert.deepEqual(cc(o, ra, [d, 0], 1 + w), points([[x, h], [x, -h]]))
      assert.deepEqual(cc([d, 0], 1 + w, o, ra), points([[x, -h], [x, h]]))
    }
    assert.throws(() => cc([tiny * tiny, 1], 1, [2, 1], 1), collapsed)
  })

  test('clear misses still validate radii first', () => {
    assert.deepEqual(lc(o, [2, 1], [1, 8], 1), none)
    assert.deepEqual(cc(o, 2, [3, 4], 1), none)
    assert.deepEqual(cc(o, 8, [3, 4], 1), none)
    assert.throws(() => lc(o, [2, 1], [1, 8], -1), /radius/)
    assert.throws(() => cc(o, 2, [3, 4], -1), /radii|radius/)
  })
}

const snapshot = process.env.KJCORE_PRECISION_BASELINE
if (snapshot) await suite('baseline', pathToFileURL(`${snapshot}/`))
await suite('current', new URL('../packages/kjdraw-sdk/src/', import.meta.url),
  process.env.KJCORE_PRECISION_WASM || new URL('../web/public/kjcore/kjcore.wasm', import.meta.url))
