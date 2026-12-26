import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as sdk from '../packages/kjdraw-sdk/src/index.js'

const url = new URL('../web/public/kjcore/kjcore.wasm', import.meta.url)
const { instance } = await WebAssembly.instantiate(await readFile(url))
const raw = instance.exports
const wasm = sdk.createWasmGeometryBackend(instance)

test('legacy orientation stays strict while the SDK applies its configured margin', () => {
  const y = 2 ** -34
  assert.equal(raw.orientation_2d(0, 0, 1, 0, 1, y), 1)
  assert.equal(raw.orientation_2d_with_tolerance(0, 0, 1, 0, 1, y, 1e-9, 1e-12, 1e-10), 0)
  assert.equal(wasm.orientation2([0, 0], [1, 0], [1, y]), 0)
  const tolerance = new sdk.KJTolerance({ absolute: 1e-30, relative: 1e-30 })
  assert.equal(wasm.orientation2([0, 0], [1, 0], [1, y], { tolerance }), 1)
  assert.equal(raw.orientation_2d_with_tolerance(0, 0, 1, 0, 1, y, 0, 1e-12, 1e-10), -2147483648)
  assert.equal(raw.kjcore_last_error(), 4)
  assert.equal(raw.orientation_2d(0, 0, 1, 0, 1, y), 1)
  assert.equal(raw.kjcore_last_error(), 0)
})

test('both SDK paths accept Point2Input objects and reject nonfinite coordinates', () => {
  const origin = { x: 0, y: 0 }
  for (const api of [sdk, wasm]) {
    assert.equal(api.orientation2(origin, { x: 1, y: 0 }, [0, 1]), 1)
    assert.deepEqual(api.intersectLineLine2(origin, [2, 0], [1, -1], { x: 1, y: 1 }).points, [[1, 0]])
    assert.deepEqual(api.intersectLineCircle2({ x: -2, y: 0 }, [2, 0], origin, 1).points, [[-1, 0], [1, 0]])
    assert.deepEqual(api.intersectCircleCircle2(origin, 5, { x: 6, y: 0 }, 5).points, [[3, 4], [3, -4]])
    assert.throws(() => api.orientation2(origin, [1, 0], { x: NaN, y: 0 }), sdk.KJValidationError)
    assert.throws(() => api.orientation2(origin, [1, 0], [null, 1]), sdk.KJValidationError)
    assert.throws(() => api.intersectLineCircle2(origin, [1, 0], { x: 0, y: null }, 1), sdk.KJValidationError)
  }
})

test('strict-only raw and bindgen modules cannot claim conflicting tolerant results', () => {
  const legacy = [
    { ...raw, orientation_2d_with_tolerance: undefined },
    { kjcore_abi_version: () => sdk.KJCORE_WASM_ABI, orientation_2d: raw.orientation_2d },
  ]
  for (const module of legacy) {
    const backend = sdk.createWasmGeometryBackend(module)
    const a = [0, 0], b = [1, 0], c = [1, 2 ** -34]
    assert.equal(backend.orientation2(a, b, [0, 1]), 1)
    assert.equal(backend.orientation2(a, b, c, { tolerance: { absolute: 1e-25, relative: 1e-25 } }), 1)
    assert.throws(() => backend.orientation2(a, b, c), /orientation_2d_with_tolerance/)
    assert.throws(() => backend.orientation2(a, b, c, { tolerance: { absolute: 0 } }), /positive finite/)
  }
})

test('raw and bindgen reject corrupt points and distinguish missing parameter slots', () => {
  const args = [[-1, 0], [1, 0], [0, 0], 1]
  const invalid = [
    [1, 0, 1.5, 0, 0, 1, NaN],
    [1, 0, 1, NaN, NaN, NaN, NaN],
    [1, 0, 1, 1, 0, NaN, NaN],
    [1, 0, 1, 1, 0, Infinity, NaN],
    [1, 0, 1, 1, 0, 1, -Infinity],
    [1, 0, 2, -0, 1, 0, NaN, 0, 1, 1, NaN],
  ]
  for (const buffer of invalid) {
    const modules = [
      { ...raw, line_circle_intersection_2d: () => buffer.length,
        kjcore_result_len: () => buffer.length, kjcore_result_value: i => buffer[i] },
      { kjcore_abi_version: () => sdk.KJCORE_WASM_ABI, line_circle_intersection_2d: () => buffer },
    ]
    for (const module of modules) {
      const backend = sdk.createWasmGeometryBackend(module)
      assert.throws(() => backend.intersectLineCircle2(...args), sdk.KJValidationError)
    }
  }
  const contact = wasm.intersectLineLine2([0, 0], [1, 0], [1, 0], [2, 0])
  assert.deepEqual(contact, { kind: 'point', points: [[1, 0]], parametersA: [1], parametersB: [] })
})

test('serialized tolerance settings survive SDK backend switches', () => {
  const origin = [0, 0]
  const settings = Object.freeze({ absolute: 1e-12 })
  const queries = [
    ['orientation2', origin, [1, 0], [1, 1e-10]],
    ['intersectLineLine2', origin, [1, 0], [1, -1], [1, 1]],
    ['intersectLineCircle2', [-2, 0], [2, 0], origin, 1],
    ['intersectCircleCircle2', origin, 5, [6, 0], 5],
  ]
  const expected = queries.map(([op, ...args]) =>
    sdk[op](...args, { tolerance: new sdk.KJTolerance(settings) }))
  assert.equal(expected[0], 1)
  assert.deepEqual(expected.slice(1).map(hit => hit.kind), ['point', 'point', 'point'])
  function check(mode) {
    for (const [i, [op, ...args]] of queries.entries()) {
      assert.deepEqual(sdk[op](...args, { tolerance: settings }), expected[i])
      for (const invalid of [0, null, -1, NaN, Infinity]) {
        assert.throws(() => sdk[op](...args, { tolerance: { angular: invalid } }), sdk.KJValidationError)
        if (mode === 'native') assert.equal(raw.kjcore_last_error(), 4)
      }
      const inherited = Object.freeze(Object.assign(Object.create(sdk.KJTolerance.prototype),
        { absolute: 1e-9, relative: null, angular: 1e-10 }))
      assert.throws(() => sdk[op](...args, { tolerance: inherited }), sdk.KJValidationError)
      assert.equal(sdk.getGeometryBackendStatus().mode, mode)
    }
  }
  check('reference')
  try {
    sdk.registerGeometryBackend(wasm)
    check('native')
  } finally {
    sdk.unregisterGeometryBackend()
  }
  check('reference')
})

test('invalid domains fail even for collinear or disjoint inputs', () => {
  for (const api of [sdk, wasm]) {
    assert.throws(() => api.intersectLineLine2([0, 0], [1, 0], [3, 0], [4, 0], { modeA: 'bad' }),
      /Unknown line domain/)
    assert.throws(() => api.intersectLineCircle2([0, 0], [1, 0], [0, 2], 1, { mode: 'bad' }),
      /Unknown line domain/)
  }
})

test('the raw ABI separates finite equal parameters from unrepresentable point pairs', () => {
  const L = 2 ** 80
  const hit = wasm.intersectLineCircle2([-L, 0], [L, 0], [0, 0], 1)
  assert.deepEqual(hit.parametersA, [0.5, 0.5])
  assert.deepEqual(hit.points, [[-1, 0], [1, 0]])
  assert.equal(raw.kjcore_result_len(), 11)
  assert.throws(() => wasm.intersectLineCircle2([0, 0], [2, 0], [1, 0], 2 ** -80), /distinct finite points/)
  assert.equal(raw.kjcore_last_error(), 7)
  assert.equal(raw.kjcore_result_len(), 0)
  assert.deepEqual(wasm.intersectLineCircle2([-1, 1], [1, 1], [0, 0], 1).points, [[0, 1]])
  assert.equal(raw.kjcore_last_error(), 0)
})

function expectRawResult(code, expected) {
  assert.equal(code, expected.length)
  assert.equal(raw.kjcore_last_error(), 0)
  assert.equal(raw.kjcore_result_len(), expected.length)
  assert.deepEqual(Array.from({ length: code }, (_, i) => raw.kjcore_result_value(i)), expected)
  assert.ok(Number.isNaN(raw.kjcore_result_value(code)))
}

function expectRawFailure(code, error) {
  assert.equal(code, -error)
  assert.equal(raw.kjcore_last_error(), error)
  assert.equal(raw.kjcore_result_len(), 0)
  assert.ok(Number.isNaN(raw.kjcore_result_value(0)))
}

test('raw line-line clears failed results and restores both crossing parameters', () => {
  const intersect = raw.line_line_intersection_2d
  const tolerance = [1e-9, 1e-12, 1e-10]
  const crossing = () => expectRawResult(intersect(0, 0, 8, 0, 2, -3, 2, 1, 2, 2, ...tolerance),
    [1, 0, 1, 2, 0, 0.25, 0.75])
  const overlap = () => expectRawResult(intersect(0, 0, 8, 0, 2, 0, 6, 0, 2, 2, ...tolerance),
    [2, 0, 2, 2, 0, 0.25, NaN, 6, 0, 0.75, NaN])

  // Alternate distinct buffers so a stale result cannot satisfy the recovery check.
  overlap()
  expectRawFailure(intersect(0, 0, 0, 0, 2, -3, 2, 1, 2, 2, ...tolerance), 2)
  crossing()
  expectRawFailure(intersect(0, 0, 8, 0, 2, -3, 2, 1, 2, 3, ...tolerance), 5)
  overlap()
  // The point (x, 0) is finite, but the unbounded line's parameter 4x overflows.
  const x = 2 ** 1023
  expectRawFailure(intersect(0, 0, 0.25, 0, x, -1, x, 1, 0, 2, ...tolerance), 7)
  crossing()
})

test('raw circle-circle clears failed results and restores ordered points and empty parameter slots', () => {
  const intersect = raw.circle_circle_intersection_2d
  const tolerance = [1e-9, 1e-12, 1e-10]
  const chord = () => expectRawResult(intersect(0, 0, 5, 6, 0, 5, ...tolerance),
    [1, 0, 2, 3, 4, NaN, NaN, 3, -4, NaN, NaN])
  const tangent = () => expectRawResult(intersect(0, 0, 5, 10, 0, 5, ...tolerance),
    [1, 0, 1, 5, 0, NaN, NaN])

  chord()
  expectRawFailure(intersect(0, 0, 5, 6, 0, -1, ...tolerance), 3)
  tangent()
  expectRawFailure(intersect(0, 0, 5, NaN, 0, 5, ...tolerance), 1)
  chord()
  expectRawFailure(intersect(0, 0, 5, 6, 0, 5, 0, 1e-12, 1e-10), 4)
  tangent()
  // Both chord endpoints round to (3, y).
  const y = 2 ** 80
  expectRawFailure(intersect(0, y, 5, 6, y, 5, ...tolerance), 7)
  chord()
})
