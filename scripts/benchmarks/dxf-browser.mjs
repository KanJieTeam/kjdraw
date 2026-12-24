// node scripts/benchmarks/dxf-browser.mjs --entities=100000 --worker=auto --runs=3 [--wasm] [--fit-on-open] [--out=report.json]
// Set KJDRAW_CHROME_PATH to use a locally installed Chrome. No drawing leaves the browser.
import { cpus, platform, arch } from 'node:os'
import { writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'

const { values } = parseArgs({ options: {
  entities: { type: 'string', default: '100000' }, worker: { type: 'string', default: 'auto' },
  runs: { type: 'string', default: '1' }, wasm: { type: 'boolean', default: false }, out: { type: 'string' },
  'fit-on-open': { type: 'boolean', default: false },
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

async function run({ count, worker, wasm, fitOnOpen }) {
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
  const nativeCalls = {}, nativeTimes = {}, nativeBounds = {}, nativeMax = {}
  const now = () => performance.now()
  const round = n => Math.round(n * 10) / 10
  let renders = 0, renderMs = 0, fits = 0, fitMs = 0
  let deltaStart = 0, deltaEnd = 0, deltaBytes = 0
  const render = renderer.render.bind(renderer), fit = renderer.fit.bind(renderer)
  renderer.render = (...args) => {
    renders++
    const started = now()
    try { return render(...args) }
    finally { renderMs += now() - started }
  }
  renderer.fit = (...args) => {
    fits++
    const started = now()
    try { return fit(...args) }
    finally { fitMs += now() - started }
  }
  const api = { ...native }
  if (native) for (const op of ['import_begin', 'import_append', 'import_validate_step', 'import_finish', 'export_page', 'commit_object_delta']) {
    const name = 'kjcore_document_' + op
    if (typeof native[name] !== 'function') continue
    nativeCalls[op] = 0
    nativeTimes[op] = 0
    nativeMax[op] = 0
    api[name] = (...args) => {
      nativeCalls[op]++
      const started = now()
      if (op === 'commit_object_delta') { deltaStart = started; deltaBytes = args[2] }
      try { return native[name](...args) }
      finally {
        const ended = now()
        if (op === 'commit_object_delta') deltaEnd = ended
        nativeBounds[op] ??= { start: started }
        nativeBounds[op].end = ended
        nativeBounds[op].lastMs = ended - started
        nativeTimes[op] += ended - started
        nativeMax[op] = Math.max(nativeMax[op], ended - started)
      }
    }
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
  const check = (ok, message) => { if (!ok) throw Error(message) }
  const heap = () => { window.gc(); return performance.memory.usedJSHeapSize }
  await frame()
  result.beforeBytes = heap()
  await window.benchmarkHeap('start')
  // Chromium reports long tasks on the window thread. Observe passively, leave
  // the loading schedule intact and defer aggregation until after presentation.
  const entries = []
  const observer = new PerformanceObserver(list => entries.push(...list.getEntries()))
  check(PerformanceObserver.supportedEntryTypes.includes('longtask'), 'Long Tasks API required')
  observer.observe({ type: 'longtask' })
  await frame()
  const start = now(), elapsed = () => round(now() - start)
  // A ready timer can be starved by a train of short prioritized tasks while
  // RAF callbacks still run. Measure both queues over the same interval.
  const ticks = [0], timerTicks = [0]
  const timer = setInterval(() => timerTicks.push(elapsed()), 20)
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
  renders = renderMs = fits = fitMs = 0
  const canvasStart = now()
  const prepare = fitOnOpen && typeof renderer.prepareDocument === 'function'
  if (prepare) await renderer.prepareDocument(doc, {})
  const setStart = now()
  if (fitOnOpen) renderer.setDocument(doc, { fit: true })
  else renderer.setDocument(doc)
  const setEnd = now(), nestedFitMs = fitMs
  if (!fitOnOpen) renderer.fit()
  const canvasEnd = now()
  result.initialCanvas = {
    prepared: prepare, prepareMs: prepare ? round(setStart - canvasStart) : 0,
    setDocumentMs: round(setEnd - setStart - nestedFitMs), setDocumentInclusiveMs: round(setEnd - setStart),
    fitMs: round(fitMs),
    totalMs: round(canvasEnd - canvasStart), renders, renderMs: round(renderMs),
  }
  if (fitOnOpen) check(renders === 1 && fits === 1, 'Expected one initial fitted render')
  preview.dispose()
  result.fitMs = elapsed()
  await frame()
  await frame()
  result.editableFrameMs = elapsed()
  cancelAnimationFrame(request)
  clearInterval(timer)
  result.editableBytes = performance.memory.usedJSHeapSize
  entries.push(...observer.takeRecords())
  observer.disconnect()
  await window.benchmarkHeap('editable')
  const boundaries = [
    ['sourceAndParse', result.progress.import.firstMs],
    ['entityImport', result.progress.import.lastMs],
    ...(native ? [
      ['beforeNative', nativeBounds.import_begin.start - start],
      ['nativeImport', (nativeBounds.import_validate_step ?? nativeBounds.import_finish).start - start],
      ...(nativeBounds.import_validate_step ? [['nativeValidate', nativeBounds.import_finish.start - start]] : []),
      ['nativeFinish', nativeBounds.import_finish.end - start],
      ['nativeReadback', nativeBounds.export_page.end - start],
    ] : []),
    ['documentReady', result.readMs],
    ['beforeFit', canvasStart - start],
    ...(prepare ? [['prepareScene', setStart - start]] : []),
    ['initialCanvas', result.fitMs],
    ['present', result.editableFrameMs],
  ]
  let lower = 0
  const phases = boundaries.map(([phase, end]) => {
    const fromMs = lower, toMs = Math.max(fromMs, round(end))
    lower = toMs
    return { phase, fromMs, toMs, elapsedMs: round(toMs - fromMs) }
  })
  // A task can span several synchronous phases. Attribute only its actual
  // overlap to each phase, and count it just once for the load total.
  const overlap = (a, b, from, to) => Math.max(0, Math.min(b, to) - Math.max(a, from))
  const tasks = entries.map(e => ({ startMs: round(e.startTime - start), durationMs: e.duration }))
    .filter(t => t.startMs >= 0 && t.startMs < result.editableFrameMs)
  result.longTasks = {
    count: tasks.length, longestMs: Math.max(0, ...tasks.map(t => t.durationMs)),
    totalMs: tasks.reduce((sum, t) => sum + t.durationMs, 0),
    overBudgetMs: tasks.reduce((sum, t) => sum + Math.max(0, t.durationMs - 50), 0), tasks,
  }
  const maxGap = (samples, fromMs, toMs) => {
    let gap = 0
    for (let i = 0; i < samples.length; i++) {
      gap = Math.max(gap, overlap(samples[i], samples[i + 1] ?? result.editableFrameMs, fromMs, toMs))
    }
    return round(gap)
  }
  result.loadPhases = Object.fromEntries(phases.map(({ phase, fromMs, toMs, elapsedMs }) => {
    let longTaskMs = 0
    for (const t of tasks) longTaskMs += overlap(t.startMs, t.startMs + t.durationMs, fromMs, toMs)
    return [phase, { fromMs, toMs, elapsedMs, longTaskMs: round(longTaskMs),
      maxFrameGapMs: maxGap(ticks, fromMs, toMs), maxTimerGapMs: maxGap(timerTicks, fromMs, toMs) }]
  }))
  // Each interval starts at t=0 or the last RAF. Clip to the phase boundary
  // so a blocking final commit or fit is visible even with no RAF in that phase.
  const summarize = (samples, end) => {
    if (!end) return { intervals: 0, maxMs: 0, p95Ms: 0, over50Ms: 0 }
    const times = samples.filter(t => t < end)
    const gaps = times.map((t, i) => (times[i + 1] ?? end) - t).sort((a, b) => a - b)
    return { intervals: gaps.length, maxMs: round(gaps.at(-1)), p95Ms: round(gaps[Math.floor(gaps.length * 0.95)]), over50Ms: gaps.filter(ms => ms > 50).length }
  }
  const gaps = samples => ({ duringImport: summarize(samples, result.progress.import.lastMs),
    duringRead: summarize(samples, result.readMs), throughFit: summarize(samples, result.editableFrameMs) })
  result.frameGaps = gaps(ticks)
  result.timerGaps = gaps(timerTicks)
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
  // A fixed close-up of the first grid rows. Derive the expected visible
  // count from the synthetic coordinates, independent of the renderer index.
  Object.assign(renderer.camera, { centerX: 25, centerY: 15, scale: 20 })
  const expected = []
  let visible = 0
  for (let i = 0; i < count; i++) {
    const x = i % 400 * 10, y = Math.floor(i / 400) * 10
    // Viewport spans [-7,57] x [-5,35]. The 4 px stroke margin is 0.2 world units.
    if (x <= 50 && y <= 30) visible++
    if (x <= 40 && y <= 10) expected.push(entities[i].id)
  }
  const clip = () => renderer.render()
  const box = () => renderer.selectBox(renderer.worldToScreen([-1, -4]), renderer.worldToScreen([48, 17]))
  const hit = () => renderer.hitTest(renderer.worldToScreen([3.5, 3]), 2)?.entity.id
  const closeUp = await time(clip)
  const measure = fn => {
    const n = 50, started = now()
    for (let i = 0; i < n; i++) fn()
    return Math.round(1000 * (now() - started) / n) / 1000
  }
  result.viewport = { visible, culled: count - visible, selected: expected.length, closeUpMs: closeUp,
    clipAndRenderMs: measure(clip), boxMs: measure(box), hitMs: measure(hit) }
  const id = entities[0].id, last = entities.at(-1), untouched = JSON.stringify(last)
  const verify = x => {
    check(doc.getObject(id).payload.start[0] === x && doc.getObject(id).payload.end[0] === x + 7, 'Edited line mismatch')
    check(JSON.stringify(doc.getObject(last.id)) === untouched, 'Unrelated object changed')
    const shown = visible - Number(x !== 0)
    check(renderer.report.rendered === shown && renderer.report.culled === count - shown, 'Clipped viewport count mismatch')
    const found = box(), target = x === 0 ? expected : expected.slice(1)
    check(found.length === target.length && target.every(item => found.includes(item)), 'Spatial window result mismatch')
    check(hit() === (x === 0 ? id : undefined), 'Stale hit-test index')
  }
  verify(0)
  result.changes = {}
  for (const operation of ['edit', 'undo', 'redo']) {
    renders = renderMs = 0
    const previous = nativeTimes.commit_object_delta ?? 0
    const started = now()
    if (operation === 'edit') {
      await doc.transact('Move line out of viewport', tx => tx.updateObject(id, { payload: { start: [-100, 0, 0], end: [-93, 6, 0] } }))
    } else await doc[operation]()
    const finished = now(), totalMs = finished - started
    const nativeDeltaMs = (nativeTimes.commit_object_delta ?? 0) - previous
    // Remainder includes SDK validation, index updates, bridge work and GC.
    result.changes[operation] = {
      totalMs: round(totalMs), nativeDeltaMs: round(nativeDeltaMs),
      renders, renderMs: round(renderMs), remainderMs: round(totalMs - nativeDeltaMs - renderMs),
      ...(native ? { deltaBytes, beforeNativeMs: round(deltaStart - started), afterNativeExcludingRenderMs: round(finished - deltaEnd - renderMs) } : {}),
    }
    result[operation + 'Ms'] = round(totalMs)
    verify(operation === 'undo' ? 0 : -100)
  }
  result.nativeTimesMs = Object.fromEntries(Object.entries(nativeTimes).map(([op, ms]) => [op, round(ms)]))
  result.nativeMaxCallMs = Object.fromEntries(Object.entries(nativeMax).map(([op, ms]) => [op, round(ms)]))
  result.nativeLastCallMs = Object.fromEntries(Object.entries(nativeBounds).map(([op, timing]) => [op, round(timing.lastMs)]))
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
    viewport, worker, wasm: values.wasm, fitOnOpen: values['fit-on-open'], runs: [],
    scope: 'Synthetic DXF File with loaded SDK. Timings include worker bootstrap. Preview means an animation frame with partial geometry. Editable means two animation frames after canvas fit. Frame gaps start at read invocation. Heap peaks are independent 50 ms CDP samples, excluding GPU and WASM linear memory.',
    canvasScope: 'initialCanvas.totalMs includes async scene preparation when available. setDocumentMs excludes nested fit. renderMs overlaps these phases. Clipped redraw, hit and box timings average 50 calls. Edit moves one line out of view. Remainder excludes render and native delta time but includes SDK validation, bridge overhead and GC.',
    latencyScope: 'Main-thread long tasks through editable frame. overBudgetMs sums the portion of each task over 50 ms. Timer gaps measure a 20 ms interval. Phase durations include waits. Phase gaps and long task durations are clipped to phase boundaries. documentReady includes page transfer for JS, validation, index preparation and attachment. Native phases use first and last ABI call boundaries.',
  }
  for (let i = 0; i < repeats; i++) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
    await page.goto('http://127.0.0.1:' + server.address().port + '/packages/kjdraw-sdk/src/version.js')
    let workers = 0
    page.on('worker', () => workers++)
    const stop = await heapMonitor(page)
    try {
      const result = await page.evaluate(run, { count, worker, wasm: values.wasm, fitOnOpen: values['fit-on-open'] })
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
