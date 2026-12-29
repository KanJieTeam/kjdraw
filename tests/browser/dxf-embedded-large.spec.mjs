import { test, expect } from '@playwright/test'

async function mount(page, native = false) {
  await page.goto('/packages/kjdraw-sdk/src/version.js')
  await page.evaluate(async native => {
    const { createKJDrawEditor, createKJDrawSDK, createKJCoreDocumentAuthority } = await import('/packages/kjdraw-sdk/src/index.js')
    const host = document.createElement('div')
    host.style.cssText = 'height:640px;width:1100px'
    document.body.replaceChildren(host)
    const sdk = native ? createKJDrawSDK({ documentAuthority: createKJCoreDocumentAuthority(
      (await WebAssembly.instantiateStreaming(fetch('/web/public/kjcore/kjcore.wasm'))).instance.exports,
    ) }) : createKJDrawSDK()
    window.requests = []
    window.approve = () => false
    window.editor = createKJDrawEditor(host, { document: 'blank', sdk,
      confirmLargeDxf: request => { window.requests.push(request); return window.approve(request) },
    })
    await window.editor.ready
    window.original = window.editor.document
    window.makeDxf = (count, padding = false) => {
      const line = '0\nLINE\n8\n0\n10\n0\n20\n1\n11\n2\n21\n3\n'
      return new File(['0\nSECTION\n2\nENTITIES\n', line.repeat(count), '0\nENDSEC\n',
        ...(padding ? [('999\n' + ' '.repeat(4096) + '\n').repeat(5120)] : []),
        '0\nEOF\n'], 'project.dxf')
    }
  }, native)
}

test('a large DXF grant applies to one read and preserves explicit ceilings and cancellation', async ({ page }) => {
  await mount(page)
  const result = await page.evaluate(async () => {
    const file = makeDxf(2, true)
    const rejected = async (source, options) => {
      try { await editor.open(source, options); return 'accepted' }
      catch (e) { return e.cause?.message ?? e.message }
    }
    const before = await rejected(file)
    const wrongFormat = await rejected(file, { format: 'KJD', largeDxf: true })
    const lower = await rejected(makeDxf(2), { largeDxf: true, limits: { maxEntities: 1 } })
    const flat = await rejected(makeDxf(2), { largeDxf: true, maxEntities: 1, limits: { maxEntities: 9 } })
    const abort = new AbortController()
    try {
      await editor.open(file, { largeDxf: true, signal: abort.signal, onProgress: () => abort.abort() })
    } catch (e) { if (e.name !== 'AbortError') throw e }
    const preserved = editor.document === original && editor.sdk.documents.size === 1
    const doc = await editor.open(file, { largeDxf: true })
    const after = await rejected(file)
    editor.setOptions({ maxFileBytes: 32 })
    const hard = await rejected(file, { largeDxf: true })
    return { before, wrongFormat, lower, flat, preserved, count: doc.listEntities().length,
      after, hard, unchanged: editor.document === doc, requests: requests.length }
  })
  expect(result.before).toMatch(/maxFileBytes/)
  expect(result.wrongFormat).toMatch(/requires the built-in DXF/)
  expect(result.lower).toMatch(/entity count exceeds the 1 read limit/)
  expect(result.flat).toBe(result.lower)
  expect(result).toMatchObject({ preserved: true, count: 2, after: result.before, unchanged: true, requests: 0 })
  expect(result.hard).toMatch(/maxFileBytes.* > 32/)
})

test('a large DXF grant retains an explicit native document authority', async ({ page }) => {
  await mount(page, true)
  const state = await page.evaluate(async () => {
    const authority = editor.sdk.documentAuthority
    const doc = await editor.open(makeDxf(5), { largeDxf: true })
    return [!!authority, editor.sdk.documentAuthority === authority, doc.hasAuthoritativeBackend, doc.listEntities().length]
  })
  expect(state).toEqual([true, true, true, 5])
})

test('toolbar confirmation is single use and a superseded response cannot replace the current drawing', async ({ page }) => {
  await mount(page)
  await page.evaluate(() => {
    const file = makeDxf(3, true)
    window.pick = () => {
      const target = editor.element.querySelector('[data-file]')
      const transfer = new DataTransfer()
      transfer.items.add(file)
      target.files = transfer.files
      target.dispatchEvent(new Event('change'))
    }
    pick()
  })
  await expect(page.locator('[data-message]')).toHaveText('Open cancelled')
  const state = await page.evaluate(async () => {
    const kept = editor.document === original
    let answer
    window.approve = () => new Promise(resolve => { answer = resolve })
    pick()
    const active = await editor.open(makeDxf(4))
    answer(true)
    await new Promise(resolve => setTimeout(resolve, 30))
    const unchanged = editor.document === active
    window.approve = () => true
    const ready = new Promise(resolve => editor.on('documentchange', () => resolve()))
    pick()
    await ready
    return { kept, unchanged, cancelled: requests[1].signal.aborted, count: editor.document.listEntities().length,
      requests: requests.map(r => [r.reason, r.fileName, r.bytes > 20 * 1024 * 1024]) }
  })
  expect(state).toEqual({ kept: true, unchanged: true, cancelled: true, count: 3,
    requests: Array(3).fill(['size', 'project.dxf', true]) })
})

test('large imports are released after the last viewer while host-owned drawings remain registered', async ({ page }) => {
  await mount(page)
  const result = await page.evaluate(async () => {
    const { createKJDrawEditor } = await import('/packages/kjdraw-sdk/src/index.js')
    const sdk = editor.sdk
    const hostDocument = sdk.createDocument({ documentId: 'host-document' })
    await editor.setDocument(hostDocument)
    const doc = await editor.open(makeDxf(3), { largeDxf: true })
    const host = document.createElement('div')
    host.style.cssText = 'width:760px;height:620px'
    document.body.append(host)
    const other = createKJDrawEditor(host, { sdk, document: doc })
    await other.ready
    const next = await editor.open(makeDxf(4), { largeDxf: true })
    const shared = sdk.documents.get(doc.id) === doc && other.document === doc && doc.listEntities().length === 3
    other.dispose()
    const released = !sdk.documents.has(doc.id) && sdk.documents.get(next.id) === next
    editor.dispose()
    return { shared, released, remaining: [...sdk.documents.keys()] }
  })
  expect(result).toEqual({ shared: true, released: true, remaining: ['host-document'] })
})

test('compact DXF above 250k objects retries once with consent and a one-million DXF can open directly', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium' || process.env.KJDRAW_EMBEDDED_MILLION !== '1', 'Opt-in memory test')
  test.setTimeout(240000)
  await mount(page)
  const result = await page.evaluate(async () => {
    function lines(count) {
      const parts = ['0\nSECTION\n2\nENTITIES\n']
      let batch = ''
      for (let i = 0; i < count; i++) {
        const x = (i % 1000) * 10, y = Math.floor(i / 1000) * 10
        batch += `0\nLINE\n8\n0\n10\n${x}\n20\n${y}\n11\n${x + 6}\n21\n${y + 3}\n`
        if (i % 10000 === 9999) { parts.push(batch); batch = '' }
      }
      return new File([...parts, batch, '0\nENDSEC\n0\nEOF\n'], 'grid.dxf')
    }
    window.approve = () => true
    const input = editor.element.querySelector('[data-file]')
    const transfer = new DataTransfer()
    transfer.items.add(lines(250001))
    input.files = transfer.files
    const ready = new Promise((resolve, reject) => {
      editor.on('documentchange', () => resolve())
      editor.on('error', reject)
    })
    input.dispatchEvent(new Event('change'))
    await ready
    const compact = editor.document.listEntities().length
    const million = lines(1000000)
    let previewMs
    const start = performance.now()
    const doc = await editor.open(million, { largeDxf: true, onDxfPreview() { previewMs ??= performance.now() - start } })
    const openMs = performance.now() - start
    const all = doc.listEntities()
    const last = all.at(-1)
    await doc.transact('Move one endpoint', tx => tx.updateObject(last.id, { payload: { end: [9998, 9999, 0] } }))
    const updated = doc.getObject(last.id).payload.end
    await doc.undo()
    return { compact, count: all.length, reason: requests.map(r => r.reason), updated,
      end: doc.getObject(last.id).payload.end, onlyCurrent: editor.sdk.documents.size === 1, previewMs, openMs }
  })
  console.log(JSON.stringify(result))
  expect(result).toMatchObject({ compact: 250001, count: 1000000, reason: ['entity'],
    updated: [9998, 9999, 0], end: [9996, 9993, 0], onlyCurrent: true })
  expect(result.previewMs).toBeLessThan(result.openMs)
})
