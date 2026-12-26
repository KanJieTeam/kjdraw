// node tests/precision-oracle/benchmark.mjs [--wasm path/to/kjcore.wasm] [--json]
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { hrtime } from 'node:process'
import { parseArgs } from 'node:util'
import * as sdk from '../../packages/kjdraw-sdk/src/index.js'

const { values } = parseArgs({
  options: { wasm: { type: 'string' }, json: { type: 'boolean' } },
})
const asset = values.wasm ?? new URL('../../web/public/kjcore/kjcore.wasm', import.meta.url)
const bytes = await readFile(asset)
const { instance } = await WebAssembly.instantiate(bytes)
assert.equal(typeof instance.exports.orientation_2d_with_tolerance, 'function')
// Call the adapter directly so the SDK stays on JS and WASM cannot fall back to JS.
const wasm = sdk.createWasmGeometryBackend(instance)
assert.equal(wasm.authoritative, true)
assert.equal(wasm.abi, sdk.KJCORE_WASM_ABI)
assert.equal(sdk.getGeometryBackendStatus().mode, 'reference')

const ORIENT = 'orientation2'
const LL = 'intersectLineLine2'
const LC = 'intersectLineCircle2'
const CC = 'intersectCircleCircle2'
const h = 2 ** 1023
const u = Number.MIN_VALUE
const A = [u, u]
const B = [h, h]
const C = [u, h]
const D = [h, u]
const n = 2 ** 52
const tight = { tolerance: new sdk.KJTolerance({ absolute: 2 ** -120, relative: 2 ** -120 }) }
const m = 2 ** 80
const y = 2 ** -500
const r = 2 + 2 ** -50
const near = 1 - 2 ** -53 // The binary64 predecessor of 1.

// Fixed calls per batch, identical for both backends. Keep wide-exponent cases small.
const cases = [
  ['ordinary', ORIENT, 16000, [0, 0], [8, 4], [2, -2]],
  ['ordinary', LL, 300, [0, 0], [8, 4], [2, -2], [2, 2]],
  ['ordinary', LC, 120, [-9, -12], [9, 12], [1, 1], 5],
  ['ordinary', CC, 240, [0, 0], 5, [6, 0], 5],

  // The supports meet at (6, 3), with tA = 1.5 for the segment and -0.5 for the reversed ray.
  ['miss', LL, 800, [0, 0], [4, 2], [3, 7], [9, -1]],
  // The perpendicular distance to the slanted support is 5, with the foot at the origin.
  ['miss', LC, 800, [-9, -12], [9, 12], [-4, 3], 2, { mode: 'line' }],
  ['miss', CC, 800, [0, 0], 5, [6, 8], 4],
  ['miss-contained', CC, 800, [0, 0], 9, [3, 4], 2],
  ['miss-ray', LL, 800, [4, 2], [0, 0], [3, 7], [9, -1], { modeA: 'ray' }],

  ['extreme', ORIENT, 80, A, B, C],
  ['extreme', LL, 20, A, B, C, D],
  ['extreme', LC, 8, A, B, [h / 2, h / 2], h / 2],
  ['extreme', CC, 8, A, 0.75 * h, B, 0.75 * h],

  // n² - (n-1)(n+1) = 1. The two products round to the same binary64 value.
  ['cancellation', ORIENT, 500, [0, 0], [n, n - 1], [n + 1, n], tight],
  ['cancellation', LL, 240, [-n, 1 - n], [n, n - 1], [-n - 1, -n], [n + 1, n], tight],
  // Two distinct points with identical rounded line parameters.
  ['cancellation', LC, 64, [-m, y], [m, y], [-1, 0], 1],
  ['cancellation', CC, 160, [0, 0], r, [2, 2], r],

  ['near-tangent', LC, 160, [-1, near], [1, near], [0, 0], 1],
  ['near-tangent', CC, 240, [0, 0], 1, [2 * near, 0], 1],
]

// Finish every check before the first timed batch. Deep strict comparison includes
// point order, both parameter arrays in order, and the sign of zero.
const ids = new Set()
const checked = cases.map(([group, op, iterations, ...args]) => {
  const id = `${group}/${op}`
  assert.ok(!ids.has(id), `Duplicate benchmark: ${id}`)
  ids.add(id)
  const run = { js: sdk[op].bind(sdk, ...args), wasm: wasm[op].bind(wasm, ...args) }
  const expected = run.js()
  assert.deepStrictEqual(run.wasm(), expected, id)
  if (op === ORIENT) {
    assert.equal(expected, group === 'ordinary' ? -1 : 1, id)
  } else if (group.startsWith('miss')) {
    assert.deepStrictEqual(expected, { kind: 'none', points: [], parametersA: [], parametersB: [] }, id)
  } else {
    assert.equal(expected.kind, 'point', id)
    assert.equal(expected.points.length, op === LL ? 1 : 2, id)
    assert.equal(expected.parametersA.length, op === CC ? 0 : expected.points.length, id)
    assert.equal(expected.parametersB.length, op === LL ? 1 : 0, id)
  }
  return { group, op, iterations, id, run, expected }
})

const warmupRounds = 2
const rounds = 8

function median(samples) {
  samples.sort((a, b) => a - b)
  const mid = Math.floor(samples.length / 2)
  return samples.length % 2 ? samples[mid] : (samples[mid - 1] + samples[mid]) / 2
}

function measure({ group, op, iterations, id, run, expected }) {
  const samples = { js: [], wasm: [] }
  for (let round = 0; round < warmupRounds + rounds; round++) {
    const order = round % 2 ? ['wasm', 'js'] : ['js', 'wasm']
    for (const backend of order) {
      const call = run[backend]
      let last
      const start = hrtime.bigint()
      for (let i = 0; i < iterations; i++) last = call()
      const elapsed = hrtime.bigint() - start
      assert.deepStrictEqual(last, expected, `${id}/${backend}`)
      if (round >= warmupRounds) samples[backend].push(Number(elapsed) / 1000 / iterations)
    }
  }
  return {
    group,
    op,
    iterations,
    jsMedianUs: median(samples.js),
    wasmMedianUs: median(samples.wasm),
  }
}

const wasmSha256 = createHash('sha256').update(bytes).digest('hex')
const results = checked.map(measure)
if (values.json) {
  console.log(JSON.stringify({ node: process.version, wasmSha256, warmupRounds, rounds, results }))
} else {
  console.log(`Node ${process.version}  WASM SHA-256 ${wasmSha256}`)
  console.log(
    `Median us/call over ${rounds} alternating rounds after ${warmupRounds} warmup rounds`,
  )
  console.table(
    results.map(({ jsMedianUs, wasmMedianUs, ...row }) => ({
      ...row,
      jsMedianUs: Number(jsMedianUs.toFixed(4)),
      wasmMedianUs: Number(wasmMedianUs.toFixed(4)),
    })),
  )
}
