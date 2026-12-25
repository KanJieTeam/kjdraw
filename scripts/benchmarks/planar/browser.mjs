// Track D. Run from Node with Playwright Chromium or KJDRAW_CHROME_PATH.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import { chromium } from '@playwright/test'

// Expose only the public ESM dependency chain and WASM to a loopback browser.
const root = new URL('../../../packages/kjdraw-sdk/src/', import.meta.url)
const files = new Map()
for (const name of ['planar-contours.js', 'geometry/contour-wasm.js', 'geometry/disk-validation.js', 'geometry/planar-certificate.js', 'geometry/arc-certificate.js', 'errors.js', 'utils.js', 'edit-policy.js', 'assets/kjcontour.wasm']) {
  files.set('/' + name, await readFile(new URL(name, root)))
}
const wasm = files.get('/assets/kjcontour.wasm')
const wasmSha256 = createHash('sha256').update(wasm).digest('hex')
const server = createServer((request, response) => {
  const file = files.get(request.url)
  if (!file && request.url !== '/') return response.writeHead(404).end()
  response.writeHead(200, {
    'Content-Type': !file ? 'text/html' : file === wasm ? 'application/wasm' : 'text/javascript',
    'Cache-Control': 'no-store',
  })
  response.end(file ?? '<!doctype html><title>Contour benchmark</title>')
})

async function measure() {
  // Observe the memory of the real cached SDK instance. The browser runs the
  // original WebAssembly.instantiate with the original bytes and imports.
  let memory, initialBytes, instantiateMs
  const instantiate = WebAssembly.instantiate
  WebAssembly.instantiate = async (...args) => {
    const start = performance.now()
    const result = await instantiate(...args)
    instantiateMs = performance.now() - start
    if (memory) throw Error('Multiple instances during cold start')
    memory = result.instance.exports.memory
    initialBytes = memory.buffer.byteLength
    return result
  }
  const circle = x => ({ closed: true, vertices: [
    { point: [x - 5, 0, 0], bulge: 1 }, { point: [x + 5, 0, 0], bulge: 1 },
  ] })
  const workloads = [
    { name: 'lens', input: { operation: 'intersection', contours: [circle(0), circle(6)], tolerance: 1e-7 },
      count: 1, area: 50 * Math.acos(0.6) - 24 },
    { name: '32-disks', input: { operation: 'offset', distance: 2,
      contours: Array.from({ length: 32 }, (_, i) => circle(i * 20)), tolerance: 1e-7 },
      count: 32, area: 32 * Math.PI * 49 },
  ]
  function check(result, test) {
    if (test.name === 'lens' && (result.receipt.validation?.status !== 'verified_checked' ||
        !(result.receipt.validation.maxObservedError <= test.input.tolerance))) {
      throw Error('Missing independent disk checks')
    }
    if (result.contours.length !== test.count || !Number.isFinite(result.area) || Math.abs(result.area - test.area) > 1e-7 ||
        result.contours.some(r => !r.closed || r.hole || !r.vertices.length || r.vertices.some(v => !v.bulge))) {
      throw Error('Invalid geometry for ' + test.name)
    }
  }
  const start = performance.now()
  const { computePlanarContours } = await import('/planar-contours.js')
  const imported = performance.now()
  const first = await computePlanarContours(workloads[0].input)
  const finished = performance.now()
  check(first, workloads[0])
  if (!(memory instanceof WebAssembly.Memory)) throw Error('Missing WASM instance')
  const cold = { importMs: imported - start, firstCallMs: finished - imported,
    totalMs: finished - start, instantiateMs, initialBytes, afterCallBytes: memory.buffer.byteLength }
  const warm = []
  for (const test of workloads) {
    for (let i = 0; i < 5; i++) check(await computePlanarContours(test.input), test)
    const times = [], batchSize = 10
    for (let sample = 0; sample < 30; sample++) {
      const results = []
      const before = performance.now()
      for (let j = 0; j < batchSize; j++) results.push(await computePlanarContours(test.input))
      times.push((performance.now() - before) / batchSize)
      for (const result of results) check(result, test)
    }
    const sorted = times.toSorted((a, b) => a - b)
    const percentile = p => sorted[Math.ceil(p * sorted.length) - 1]
    warm.push({ name: test.name, batchSize, samples: times.length,
      p50MsPerCall: percentile(0.5), p95MsPerCall: percentile(0.95), linearBytes: memory.buffer.byteLength })
  }
  WebAssembly.instantiate = instantiate
  // Linear memory grows in pages and cannot shrink within this instance.
  return { cold, warm, highWaterLinearBytes: memory.buffer.byteLength }
}

server.listen(0, '127.0.0.1')
await once(server, 'listening')
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.KJDRAW_CHROME_PATH || undefined })
  const trials = []
  for (let i = 0; i < 3; i++) {
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:' + server.address().port + '/')
    const trial = await page.evaluate(measure)
    assert.ok(trial.highWaterLinearBytes >= trial.cold.afterCallBytes && trial.cold.afterCallBytes >= trial.cold.initialBytes)
    trials.push(trial)
    await page.close()
  }
  console.log(JSON.stringify({ track: 'D', browser: browser.version(), platform: process.platform, arch: process.arch,
    wasmSha256, wasmBytes: wasm.length, wasmGzipBytes: gzipSync(wasm, { level: 9 }).length, trials }, null, 2))
} finally {
  await browser?.close()
  server.close()
}
