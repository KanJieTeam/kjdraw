// node scripts/benchmarks/dxf-browser.mjs --entities=100000 --worker=auto --runs=3 [--wasm] [--out=report.json]
// Set KJDRAW_CHROME_PATH to use a locally installed Chrome. No drawing leaves the browser.
import { cpus, platform, arch } from 'node:os'
import { writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'

const { values } = parseArgs({ options: {
  entities: { type: 'string', default: '100000' }, worker: { type: 'string', default: 'auto' },
  runs: { type: 'string', default: '1' }, wasm: { type: 'boolean', default: false }, out: { type: 'string' },
} })
const count = Number(values.entities), repeats = Number(values.runs)
if (!Number.isSafeInteger(count) || count < 10 || count > 250000 || !Number.isSafeInteger(repeats) || repeats < 1 || repeats > 10) throw Error('Expected 10–250000 entities and 1–10 runs')
if (!['auto', 'true', 'false'].includes(values.worker)) throw Error('Expected --worker=auto, true or false')
const worker = values.worker === 'auto' ? 'auto' : values.worker === 'true'
const viewport = { width: 1280, height: 800 }

// Sample V8 in each isolate. Neither heap includes graphics allocations or WASM
// linear memory. The independent maxima may occur at different times.
async function heapMonitor(page) {
  const cdp = await page.context().newCDPSession(page)
  const workers = new Set(), pending = new Set()
  const stats = { mainPeakBytes: 0, mainSamples: 0, workerPeakBytes: null, workerSamples: 0 }
  await page.exposeFunction('benchmarkHeap', stage => {
    if (stage === 'start') { stats.mainPeakBytes = 0; stats.mainSamples = 0 }
    if (stage === 'editable') stats.mainThroughFitPeakBytes = stats.mainPeakBytes
  })
  cdp.on('Target.attachedToTarget', ({ sessionId, targetInfo }) => {
    if (targetInfo.type === 'worker') workers.add(sessionId)
  })
  cdp.on('Target.detachedFromTarget', ({ sessionId }) => workers.delete(sessionId))
  cdp.on('Target.receivedMessageFromTarget', ({ sessionId, message }) => {
    const { result } = JSON.parse(message)
    pending.delete(sessionId)
    if (!result?.usedSize) return
    stats.workerPeakBytes = Math.max(stats.workerPeakBytes ?? 0, result.usedSize)
    stats.workerSamples++
  })
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: false, filter: [{ type: 'worker' }] })
  let id = 0, busy = false
  const timer = setInterval(() => {
    for (const sessionId of workers) {
      if (pending.has(sessionId)) continue
      pending.add(sessionId)
      const message = JSON.stringify({ id: ++id, method: 'Runtime.getHeapUsage' })
      cdp.send('Target.sendMessageToTarget', { sessionId, message }).catch(() => pending.delete(sessionId))
    }
    if (busy) return
    busy = true
    cdp.send('Runtime.getHeapUsage').then(({ usedSize }) => {
      stats.mainPeakBytes = Math.max(stats.mainPeakBytes, usedSize)
      stats.mainSamples++
    }).catch(() => {}).finally(() => { busy = false })
  }, 50)
  return () => { clearInterval(timer); return stats }
}

async function run({ count, worker, wasm }) {
  const { createKJDrawSDK, createKJCoreDocumentAuthority } = await import('/packages/kjdraw-sdk/src/index.js')
  const { KJCanvasRenderer } = await import('/packages/kjdraw-sdk/src/canvas-renderer.js')
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 800
  document.body.replaceChildren(canvas)
  document.body.style.cssText = 'margin:0;position:relative'
  const renderer = new KJCanvasRenderer(canvas, { grid: false, pixelRatio: 1 })
  const preview = (await import('/packages/kjdraw-sdk/src/dxf-preview.js')).createDxfPreview(canvas)
  const native = wasm ? (await WebAssembly.instantiateStreaming(fetch('/web/public/kjcore/kjcore.wasm'))).instance.exports : null
  // Count calls at the real WASM boundary. Use the native implementations throughout.
  const nativeCalls = {}
  const api = { ...native }
  if (native) for (const op of ['import_append', 'export_page', 'commit_object_delta']) {
    const name = 'kjcore_document_' + op
    nativeCalls[op] = 0
    api[name] = (...args) => { nativeCalls[op]++; return native[name](...args) }
  }
  const sdk = createKJDrawSDK(native ? { documentAuthority: createKJCoreDocumentAuthority(api) } : {})
  const fixture = () => {
    const chunks = ['0\r\nSECTION\r\n2\r\nHEADER\r\n9\r\n$ACADVER\r\n1\r\nAC1032\r\n0\r\nENDSEC\r\n0\r\nSECTION\r\n2\r\nENTITIES\r\n']
    let chunk = ''
    for (let i = 0; i < count; i++) {
      const x = i % 400 * 10, y = Math.floor(i / 400) * 10, circle = i % 5 === 4
      chunk += '0\r\n' + (circle ? 'CIRCLE' : 'LINE') + '\r\n5\r\n' + (i + 4096).toString(16).toUpperCase() + '\r\n8\r\n0\r\n10\r\n' + x + '\r\n20\r\n' + y + '\r\n'
      chunk += circle ? '40\r\n3\r\n' : '11\r\n' + (x + 7) + '\r\n21\r\n' + (y + 6) + '\r\n'
      if (chunk.length > 262144) { chunks.push(chunk); chunk = '' }
    }
    chunks.push(chunk, '0\r\nENDSEC\r\n0\r\nEOF\r\n')
    return new File(chunks, 'synthetic.dxf')
  }
  const file = fixture()
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  const result = { bytes: file.size, sha256, count, nativeCalls, progress: {}, firstPreviewMs: null, previewFrameMs: null, batches: 0, segments: 0 }
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const now = () => performance.now()
  const round = n => Math.round(n * 10) / 10
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const heap = () => { window.gc(); return performance.memory.usedJSHeapSize }
  await frame()
  result.beforeBytes = heap()
  await window.benchmarkHeap('start')
  const start = now(), elapsed = () => round(now() - start)
  const ticks = [0]
  let displayed = 0
  result.previewFrames = 0
  function beat() {
    ticks.push(elapsed())
    const segments = Number(document.querySelector('canvas[data-dxf-preview]')?.dataset.dxfPreview)
    if (segments > displayed) { displayed = segments; result.previewFrames++ }
    request = requestAnimationFrame(beat)
  }
  let request = requestAnimationFrame(beat)
  const doc = await sdk.readDocument(file, {
    format: 'DXF', dxfWorker: worker,
    onProgress({ phase, completed }) {
      const p = result.progress[phase] ??= { firstMs: elapsed() }
      p.lastMs = elapsed()
      p.completed = completed
    },
    onDxfPreview(segments) {
      check(segments instanceof Float64Array && segments.length && segments.length % 4 === 0, 'Invalid preview')
      result.batches++
      result.segments += segments.length / 4
      preview.push(segments)
      if (result.firstPreviewMs === null) {
        result.firstPreviewMs = elapsed()
        requestAnimationFrame(() => {
          if (document.querySelector('canvas[data-dxf-preview]')) result.previewFrameMs = elapsed()
        })
      }
    },
  }).catch(error => { throw error.cause ?? error })
  result.readMs = elapsed()
  result.authoritative = doc.hasAuthoritativeBackend
  check(result.authoritative === wasm, 'Unexpected authority binding')
  result.readHeapBytes = performance.memory.usedJSHeapSize
  await frame()
  renderer.setDocument(doc)
  renderer.fit()
  preview.dispose()
  result.fitMs = elapsed()
  await frame()
  await frame()
  result.editableFrameMs = elapsed()
  cancelAnimationFrame(request)
  result.editableBytes = performance.memory.usedJSHeapSize
  await window.benchmarkHeap('editable')
  // Each interval starts at t=0 or the last RAF. Clip to the phase boundary
  // so a blocking final commit or fit is visible even with no RAF in that phase.
  const summarize = end => {
    if (!end) return { intervals: 0, maxMs: 0, p95Ms: 0, over50Ms: 0 }
    const times = ticks.filter(t => t < end)
    const gaps = times.map((t, i) => (times[i + 1] ?? end) - t).sort((a, b) => a - b)
    return { intervals: gaps.length, maxMs: round(gaps.at(-1)), p95Ms: round(gaps[Math.floor(gaps.length * 0.95)]), over50Ms: gaps.filter(ms => ms > 50).length }
  }
  result.frameGaps = { duringImport: summarize(result.progress.import.lastMs), duringRead: summarize(result.readMs), throughFit: summarize(result.editableFrameMs) }
  result.editableGcBytes = heap()
  result.wasmLinearBytes = native?.memory.buffer.byteLength ?? null
  const { total, rendered, unsupported, overviewEntities } = renderer.report
  result.render = { total, rendered, unsupported, overviewEntities }
  check(total === count && rendered + overviewEntities === count && !unsupported, 'Canvas scene mismatch')
  const entities = doc.listEntities({ ownerId: doc.spaces.modelSpaceId })
  check(entities.length === count, 'Model entity count mismatch')
  for (let i = 0; i < count; i++) {
    const e = entities[i], circle = i % 5 === 4, [x, y] = circle ? e.payload.center : e.payload.start
    const correctType = e.type === (circle ? 'CIRCLE' : 'LINE')
    const correctHandle = e.handle === (i + 4096).toString(16).toUpperCase()
    const correctStart = x === i % 400 * 10 && y === Math.floor(i / 400) * 10
    const correctSize = circle ? e.payload.radius === 3 : e.payload.end[0] === x + 7 && e.payload.end[1] === y + 6
    check(correctType && correctHandle && correctStart && correctSize, 'Geometry or handle mismatch at ' + i)
  }
  const time = async fn => { const t = now(); await fn(); return round(now() - t) }
  result.zoomMs = await time(() => renderer.zoomAt(6))
  await frame()
  result.panMs = await time(() => renderer.panBy(15, -30))
  const id = entities[0].id, last = entities.at(-1), untouched = JSON.stringify(last)
  const verify = x => {
    check(doc.getObject(id).payload.start[0] === x && doc.getObject(id).payload.end[0] === x + 7, 'Edited line mismatch')
    check(JSON.stringify(doc.getObject(last.id)) === untouched, 'Unrelated object changed')
  }
  result.editMs = await time(() => doc.transact('Move line', tx => tx.updateObject(id, { payload: { start: [2, 0, 0], end: [9, 6, 0] } })))
  verify(2)
  result.undoMs = await time(() => doc.undo())
  verify(0)
  result.redoMs = await time(() => doc.redo())
  verify(2)
  if (native) {
    check(nativeCalls.import_append > 0 && nativeCalls.export_page > 0, 'Expected native paged document binding')
    check(nativeCalls.commit_object_delta === 3, 'Expected native object delta for edit, undo and redo')
  }
  renderer.dispose()
  sdk.closeDocument(doc.id)
  return result
}

process.env.PORT = '0'
const { server } = await import('../serve.mjs')
if (!server.listening) await once(server, 'listening')
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.KJDRAW_CHROME_PATH || undefined, args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] })
  const report = {
    browser: browser.version(), node: process.version, platform: platform(), arch: arch(), cpu: cpus()[0].model,
    viewport, worker, wasm: values.wasm, runs: [],
    scope: 'Synthetic DXF File with loaded SDK. Timings include worker bootstrap. Preview means an animation frame with partial geometry. Editable means two animation frames after canvas fit. Frame gaps start at read invocation. Heap peaks are independent 50 ms CDP samples, excluding GPU and WASM linear memory.',
  }
  for (let i = 0; i < repeats; i++) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
    await page.goto('http://127.0.0.1:' + server.address().port + '/packages/kjdraw-sdk/src/version.js')
    let workers = 0
    page.on('worker', () => workers++)
    const stop = await heapMonitor(page)
    try {
      const result = await page.evaluate(run, { count, worker, wasm: values.wasm })
      result.sampledHeap = stop()
      result.workers = workers
      result.closedGcBytes = await page.evaluate(() => {
        document.body.replaceChildren()
        window.gc()
        return performance.memory.usedJSHeapSize
      })
      const expectedWorker = worker === true || (worker === 'auto' && result.bytes >= 1024 ** 2)
      if (workers !== Number(expectedWorker)) throw Error('Unexpected Worker count: ' + workers)
      if (page.workers().length) throw Error('DXF Worker still running after close')
      if (expectedWorker && result.bytes >= 1024 ** 2 && (!result.batches || result.previewFrameMs === null || result.previewFrameMs >= result.readMs)) throw Error('Missing progressive preview')
      if (expectedWorker && count >= 100000 && (result.batches < 2 || result.previewFrames < 2)) throw Error('Expected multiple distinct partial drawings')
      report.runs.push(result)
      console.log(JSON.stringify(result))
    } finally {
      stop()
      await page.close()
    }
  }
  if (values.out) await writeFile(values.out, JSON.stringify(report, null, 2) + '\n')
} finally {
  await browser?.close()
  server.close()
}
