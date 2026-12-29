import { test, expect } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

// Optional local file stays in this process and the browser. Only aggregate
// timings are written. By default CI exercises the same tool on a small DXF.
test('active line tool snaps to endpoints without copying the full drawing on pointer moves', async ({ page }) => {
  test.setTimeout(240_000)
  const input = process.env.KJDRAW_SNAP_DXF
  const count = Number(process.env.KJDRAW_SNAP_LINES ?? 1000)
  if (!Number.isSafeInteger(count) || count < 1 || count > 1_000_000) throw new RangeError('Expected 1 to 1,000,000 LINE entities')
  const samples = input || count > 10000 ? 120 : 8
  if (input) {
    const data = await readFile(input)
    const run = JSON.parse(await readFile(new URL('../../docs/media/lower-manhattan/run.json', import.meta.url)))
    expect(createHash('sha256').update(data).digest('hex')).toBe(run.file.sha256)
    await page.route('**/snap-benchmark.dxf', route => route.fulfill({ body: data, contentType: 'application/dxf' }))
  }
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1360, height: 840 })
  await page.goto('/docs/latest/geometry/')
  const result = await page.evaluate(async ({ city, count, samples }) => {
    const { createKJDrawSDK, createDXFFileAdapter, getDocumentSnapSettings } = await import('/packages/kjdraw-sdk/src/index.js')
    const { mountKJDrawWorkbench } = await import('/packages/kjdraw-sdk/src/workbench.js')
    const sdk = createKJDrawSDK()
    const host = document.createElement('div')
    host.style.cssText = 'width:1280px;height:780px'
    document.body.replaceChildren(host)
    function fixture() {
      const chunks = ['0\nSECTION\n2\nENTITIES\n']
      const cols = Math.ceil(Math.sqrt(count))
      let batch = ''
      for (let i = 0; i < count; ++i) {
        const x = i % cols * 10, y = Math.floor(i / cols) * 10
        batch += '0\nLINE\n8\n0\n10\n' + x + '\n20\n' + y + '\n11\n' + (x + 6) + '\n21\n' + (y + 3) + '\n'
        if (i % 8192 === 8191) { chunks.push(batch); batch = '' }
      }
      return new Blob([...chunks, batch, '0\nENDSEC\n0\nEOF\n'])
    }
    const blob = city ? await (await fetch('/snap-benchmark.dxf')).blob() : fixture()
    const start = performance.now()
    // Only raise the documented limits for this known synthetic fixture.
    const limits = !city && count > 250000 ? { maxEntities: count, maxTags: 6 * count + 16 } : undefined
    const drawing = await createDXFFileAdapter().read(blob, { limits })
    const opened = performance.now()
    const lines = drawing.listEntities({ ownerId: drawing.spaces.modelSpaceId })
    const settings = getDocumentSnapSettings(drawing)
    const costs = []
    let hits = 0, copied = 0
    const snap = sdk.snap.bind(sdk)
    sdk.snap = (point, options) => {
      const t = performance.now()
      const candidates = snap(point, options)
      costs.push(performance.now() - t)
      if (options.entityIds) copied += options.entityIds.length
      if (candidates.length) ++hits
      return candidates
    }
    const wb = mountKJDrawWorkbench(host, { sdk, document: drawing, locale: 'en', grid: false, showLayers: false, showInspector: false })
    await wb.ready
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    await frame()
    const renderer = wb.renderer, canvas = wb.root.querySelector('[data-canvas]')
    renderer.resize()
    renderer.fit()
    const rect = canvas.getBoundingClientRect()
    const fitScale = renderer.camera.scale
    wb.setTool('line')
    const ready = performance.now()
    const move = (x, y) => canvas.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true, pointerType: 'mouse', pointerId: 1, clientX: rect.left + x, clientY: rect.top + y,
    }))
    const sorted = a => a.slice().sort((a, b) => a - b)
    const metrics = a => {
      const values = sorted(a)
      return { n: a.length, p50: values[Math.ceil(a.length * .5) - 1], p95: values[Math.ceil(a.length * .95) - 1], max: values.at(-1) }
    }
    const events = []
    const [x, y] = lines[Math.floor(lines.length / 2)].payload.start
    Object.assign(renderer.camera, { centerX: x, centerY: y, scale: fitScale * 8 })
    renderer.render()
    await frame()
    for (let i = 0; i <= samples; ++i) {
      const step = performance.now()
      move(rect.width / 2 + 3 * Math.sin(i), rect.height / 2 + 2 * Math.cos(i))
      events.push(performance.now() - step)
      await frame()
    }
    const marker = wb.root.querySelector('[data-snap]')
    const hover = { cold: costs[0], warm: metrics(costs.slice(1)), handler: metrics(events.slice(1)), hits, copied, marker: marker.dataset.mode }
    async function trace(action, camera = false) {
      const times = [], work = []
      let repaints = 0, minRendered = Infinity, maxRendered = 0
      let last = await frame()
      for (let i = 0; i < samples; ++i) {
        const before = renderer.report, start = performance.now()
        action(i)
        work.push(performance.now() - start)
        if (camera) {
          const after = renderer.report
          if (before !== after && after.total === lines.length && after.scale === renderer.camera.scale) ++repaints
          minRendered = Math.min(minRendered, after.rendered)
          maxRendered = Math.max(maxRendered, after.rendered)
        }
        const now = await frame()
        times.push(now - last)
        last = now
      }
      return { ...metrics(times), work: metrics(work), over20ms: times.filter(t => t > 20).length,
        ...(camera ? { repaints, minRendered, maxRendered } : {}), fps: 1000 * times.length / times.reduce((a, b) => a + b, 0) }
    }
    const sweep = await trace(i => move(rect.width * (.15 + .7 * i / samples), rect.height * (.5 + .26 * Math.sin(i / 12))))
    const sweepHits = hits - hover.hits
    const pan = await trace(i => renderer.panBy(i % 20 < 10 ? 2 : -2, 1), true)
    const zoom = await trace(i => renderer.zoomAt(i % 20 < 10 ? 1.02 : 1 / 1.02), true)
    const initialHits = hits, initialQueries = costs.length
    const combined = await trace(i => {
      renderer.panBy(i % 20 < 10 ? 2 : -2, i % 20 < 10 ? 1 : -1)
      const [sx, sy] = renderer.worldToScreen([x, y])
      move(sx, sy)
    }, true)
    combined.hits = hits - initialHits
    combined.queries = costs.length - initialQueries
    return { dataset: city ? 'Lower Manhattan' : 'synthetic LINE', count: lines.length,
      modes: settings.modes, aperture: settings.aperture, viewport: [rect.width, rect.height],
      importMs: opened - start, mountMs: ready - opened, hover, sweep, sweepHits, pan, zoom, combined }
  }, { city: Boolean(input), count, samples })
  console.log(JSON.stringify(result))
  expect(errors).toEqual([])
  expect(result.count).toBe(input ? 107213 : count)
  expect(result.modes).toHaveLength(8)
  expect(result.hover.hits).toBe(samples + 1)
  expect(result.hover.copied).toBe(0)
  expect(result.hover.marker).toBeTruthy()
  for (const trace of [result.pan, result.zoom, result.combined]) expect(trace.repaints).toBe(samples)
  expect(result.combined.queries).toBe(samples)
  expect(result.combined.hits).toBe(samples)
  if (process.env.KJDRAW_SNAP_REPORT) await writeFile(process.env.KJDRAW_SNAP_REPORT, JSON.stringify(result, null, 2) + '\n')
})
