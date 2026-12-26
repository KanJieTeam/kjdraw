import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import * as sdk from '../packages/kjdraw-sdk/src/index.js'

const asset = new URL('../web/public/kjcore/kjcore.wasm', import.meta.url)
const { instance } = await WebAssembly.instantiate(await readFile(asset))
const wasm = sdk.createWasmGeometryBackend(instance)
const raw = instance.exports

function rawLength(vertices, { closed }) {
  const count = 2 * vertices.length
  const pointer = raw.kjcore_alloc_f64(count)
  try {
    new Float64Array(raw.memory.buffer, pointer, count).set(vertices.flat())
    return raw.polyline_length_2d(pointer, count, Number(closed))
  } finally {
    raw.kjcore_free_f64(pointer, count)
  }
}

for (const [mode, length] of [
  ['reference', sdk.polylineLength2], ['raw WASM', rawLength],
  ['WASM adapter', wasm.polylineLength2], ['registered WASM', sdk.polylineLength2],
]) {
  test(`${mode} straight paths preserve low bits through the final edge`, () => {
    assert.equal(sdk.getGeometryBackendStatus().mode, 'reference')
    if (mode === 'registered WASM') sdk.registerGeometryBackend(wasm)
    try {
      const n = 2 ** 53, t = Number.MIN_VALUE, h = 2 ** 900
      for (const [p, closed, expected] of [
        [[[0, 0], [n, 0], [n, 1], [n, 2]], false, n + 2],
        [[[n, 1], [-1, 1], [-1, 2]], false, n + 2],
        [[[0, 0], [n, 0], [n, 1]], false, n],
        // sqrt(n² + t²) > n even though its individual rounding equals n.
        [[[0, t], [n, 0], [n, 1]], false, n + 2],
        [[[0, 0], [t, t]], true, 3 * t],
        [[[0, 0], [3 * h, 4 * h]], true, 10 * h],
        [[[0, 0], [1, 1], [2, 0], [3, 1]], false, 4.242640687119285],
      ]) {
        assert.equal(length(p, { closed }), expected)
        assert.equal(length(p.slice().reverse(), { closed }), expected)
      }
    } finally {
      if (mode === 'registered WASM') sdk.unregisterGeometryBackend()
    }
  })
}

test('straight paths still delegate to a custom backend, including its errors', () => {
  const n = 2 ** 53
  const path = [{ point: [0, 0] }, [n, 0], [n, 1], [n, 2]]
  let calls = 0
  sdk.registerGeometryBackend({
    ...wasm,
    polylineLength2(points, { closed }) {
      calls++
      assert.deepEqual(points, [[0, 0], [n, 0], [n, 1], [n, 2]])
      if (!closed) throw new Error('custom path failure')
      return 123.125
    },
  })
  try {
    assert.equal(sdk.polylineLength2(path, { closed: true }), 123.125)
    assert.throws(() => sdk.polylineLength2(path), /custom path failure/)
    assert.equal(calls, 2)
    const partial = { ...wasm }
    delete partial.polylineLength2
    sdk.registerGeometryBackend(partial)
    assert.equal(sdk.polylineLength2(path), n + 2)
  } finally {
    sdk.unregisterGeometryBackend()
  }
})

// Opt in to the larger independent interval run. It uses the Python
// standard library and loads the same public binary as the small tests.
if (process.env.KJDRAW_PATH_ORACLE === '1') {
  test('integer root enclosures agree on forward and reversed paths', async () => {
    const { execFileSync } = await import('node:child_process')
    const { fileURLToPath } = await import('node:url')
    const python = process.env.KJDRAW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
    const script = fileURLToPath(new URL('./precision-oracle/line_length.py', import.meta.url))
    const rows = JSON.parse(execFileSync(python, ['-B', script], { encoding: 'utf8', maxBuffer: 8 << 20 }))
    assert.equal(rows.length, 2448)
    for (const [points, closed, expected] of rows) {
      for (const path of [points, points.slice().reverse()]) {
        assert.equal(rawLength(path, { closed }), expected)
        assert.equal(wasm.polylineLength2(path, { closed }), expected)
        assert.equal(sdk.polylineLength2(path, { closed }), expected)
        sdk.registerGeometryBackend(wasm)
        try {
          assert.equal(sdk.polylineLength2(path, { closed }), expected)
        } finally {
          sdk.unregisterGeometryBackend()
        }
      }
    }
  })
}
