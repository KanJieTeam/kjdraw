import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/packages/kjdraw-sdk/src/version.js')
  await page.evaluate(async () => {
    const { createKJDrawSDK } = await import('/packages/kjdraw-sdk/src/index.js')
    window.sdk = createKJDrawSDK()
    window.original = sdk.createDocument()
    window.makeDxf = (count = 1, large = false, invalid = false) => {
      const parts = ['0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1032\n']
      if (large) parts.push('999\n', 'x'.repeat(1024 ** 2), '\n')
      parts.push('0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nTEXT\n5\n10\n10\n0\n20\n0\n40\n2\n1\n中文图签\n')
      for (let i = 0; i < count; i++) {
        parts.push('0\nLINE\n5\n' + (i + 256).toString(16).toUpperCase() + '\n10\n' + i + '\n20\n0\n11\n' + (i + 0.25) + '\n21\n1\n')
      }
      if (invalid) parts.push('broken\nvalue\n')
      parts.push('0\nENDSEC\n0\nEOF\n')
      return new File([parts.join('')], 'synthetic.dxf')
    }
    // Instrument the native Worker without replacing the parser or its transport.
    window.stats = { attempts: 0, requests: 0, terminated: 0, pages: 0, mainReads: 0 }
    const slice = Blob.prototype.slice
    Blob.prototype.slice = function (...args) {
      stats.mainReads++
      return slice.apply(this, args)
    }
    window.Worker = class extends Worker {
      constructor(url, options) {
        stats.attempts++
        if (window.denyConstruction) throw new DOMException('Worker blocked', 'SecurityError')
        super(url, options)
        this.addEventListener('message', e => {
          if (e.data.type === 'page') {
            stats.pages++
            window.abortOnPage?.abort()
          }
        })
      }
      postMessage(data, ...args) {
        if (data !== 'next') stats.requests++
        return super.postMessage(data, ...args)
      }
      terminate() {
        stats.terminated++
        return super.terminate()
      }
    }
    window.readError = async (source, options = {}) => {
      try { await sdk.readDocument(source, { format: 'DXF', ...options }) }
      catch (error) { return error.cause?.message || error.message }
      throw Error('Unexpectedly opened a drawing')
    }
  })
})

test('DXF Worker selection, multilingual text, paged transfer and DXF reopen preserve geometry', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const small = makeDxf(), large = makeDxf(1600, true)
    const plain = await sdk.readDocument(small, { format: 'DXF' })
    const inline = await sdk.readDocument(large, { format: 'DXF', dxfWorker: false })
    const inlineWorkers = stats.attempts
    const bytes = new Uint8Array(await small.arrayBuffer())
    const forced = await sdk.readDocument(bytes, { format: 'DXF', dxfWorker: true })
    const events = []
    const pagesBefore = stats.pages, readsBefore = stats.mainReads
    const auto = await sdk.readDocument(large, {
      format: 'DXF', dxfWorker: 'auto',
      onProgress(e) {
        if (!Object.isFrozen(e)) throw Error('Mutable progress')
        if (e.phase === 'import') events.push(e.completed)
      },
    })
    const pages = stats.pages - pagesBefore, mainReads = stats.mainReads - readsBefore
    const encoded = await sdk.writeDocument(auto, { format: 'DXF', version: '2018' })
    const reopened = await sdk.readDocument(encoded, { format: 'DXF', dxfWorker: true })
    const geometry = doc => JSON.stringify(doc.listEntities().map(({ handle, type, payload }) =>
      [handle, type, payload.start, payload.end, payload.position, payload.text]))
    return {
      inlineWorkers, inputIntact: bytes.byteLength === small.size, pages, mainReads, stats, events,
      text: forced.listEntities()[0].payload.text, count: auto.listEntities().length,
      matches: geometry(plain) === geometry(forced) && geometry(auto) === geometry(inline) && geometry(auto) === geometry(reopened),
      valid: reopened.validate().valid,
    }
  })
  expect(result).toMatchObject({
    inlineWorkers: 0, inputIntact: true, mainReads: 0, text: '中文图签', count: 1601, matches: true, valid: true,
    stats: { attempts: 3, requests: 3, terminated: 3 },
    events: [0, 512, 1024, 1536, 1601],
  })
  expect(result.pages).toBeGreaterThanOrEqual(4)
})

for (const failure of ['constructor', 'module']) {
  test('DXF ' + failure + ' bootstrap failure falls back only in automatic mode', async ({ page }) => {
    if (failure === 'module') {
      await page.route('**/dxf-reader.worker.js', route => route.fulfill({
        status: 403, contentType: 'text/javascript', body: '',
      }))
    }
    const result = await page.evaluate(async failure => {
      window.denyConstruction = failure === 'constructor'
      const large = makeDxf(2, true)
      const rejected = await readError(large, { dxfWorker: true })
      const unchanged = sdk.documents.size === 1 && sdk.activeDocument === original && stats.mainReads === 0
      const recovered = await sdk.readDocument(large, { format: 'DXF' })
      return { rejected, unchanged, count: recovered.listEntities().length, stats }
    }, failure)
    expect(result.rejected).toBeTruthy()
    expect(result).toMatchObject({
      unchanged: true, count: 3,
      stats: { attempts: 2, requests: 0, terminated: failure === 'module' ? 2 : 0 },
    })
    expect(result.stats.mainReads).toBeGreaterThan(0)
  })
}

test('DXF errors, limits, cancellation and host callback exceptions terminate without retries or partial attachment', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const large = makeDxf(1100, true)
    const messages = []
    const already = new AbortController()
    already.abort()
    messages.push(await readError(large, { signal: already.signal }))
    messages.push(await readError(large, { limits: { maxBytes: large.size - 1 } }))
    const beforeWorker = stats.attempts
    messages.push(await readError(makeDxf(1, true, true)))
    messages.push(await readError(large, { limits: { maxTags: 5 } }))
    messages.push(await readError(large, { limits: { maxEntities: 2 } }))
    messages.push(await readError(large, { onProgress() { throw Error('progress failed') } }))
    messages.push(await readError(large, { onDxfPreview() { throw Error('preview failed') } }))
    const controller = new AbortController()
    messages.push(await readError(large, { signal: controller.signal, onDxfPreview() { controller.abort() } }))
    window.abortOnPage = new AbortController()
    messages.push(await readError(large, { signal: abortOnPage.signal }))
    return { messages, beforeWorker, stats, untouched: sdk.documents.size === 1 && sdk.activeDocument === original }
  })
  expect(result.messages).toEqual([
    expect.stringMatching(/aborted/), expect.stringMatching(/byte read limit/), expect.stringMatching(/group code/),
    expect.stringMatching(/tag count/), expect.stringMatching(/entity count/), 'progress failed', 'preview failed',
    expect.stringMatching(/aborted/), expect.stringMatching(/aborted/),
  ])
  expect(result).toMatchObject({
    untouched: true, beforeWorker: 0,
    stats: { attempts: 7, requests: 7, terminated: 7, pages: 1, mainReads: 0 },
  })
})
