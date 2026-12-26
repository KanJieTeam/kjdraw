import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, beforeEach, describe } from 'node:test'
import * as sdk from '../../packages/kjdraw-sdk/src/index.js'

const url = new URL('../../web/public/kjcore/kjcore.wasm', import.meta.url)
const { instance } = await WebAssembly.instantiate(await readFile(url))
const raw = instance.exports
const codes = []
const wasm = sdk.createWasmGeometryBackend({
  ...raw,
  line_circle_intersection_2d(...args) {
    const code = raw.line_circle_intersection_2d(...args)
    codes.push(code)
    return code
  },
})

describe('registered KJCore WASM line-circle precision', { concurrency: false }, async () => {
  const callsPerTest = []
  beforeEach(t => {
    assert.equal(sdk.getGeometryBackendStatus().mode, 'reference')
    const start = codes.length
    const identity = sdk.registerGeometryBackend(wasm)
    t.after(() => {
      sdk.unregisterGeometryBackend()
      callsPerTest.push(codes.length - start)
    })
    assert.equal(sdk.requireAuthoritativeGeometryBackend(), identity)
  })

  after(() => {
    assert.equal(sdk.getGeometryBackendStatus().mode, 'reference')
    assert.deepEqual(callsPerTest, [1, 1, 1, 1, 1, 1, 1, 1, 36, 2, 3, 6, 4])
    // Unrepresentable pair, invalid radius, then two degenerate directions.
    const errors = codes.filter(code => code < 0)
    assert.deepEqual(errors, [-7, -3, -2, -2])
    console.log(`WASM line_circle_intersection_2d: ${codes.length} calls, ${errors.length} expected rejections`)
  })

  await import('../line-circle-precision.spec.mjs?registered-wasm')
})
