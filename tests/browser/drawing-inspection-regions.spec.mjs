import { test, expect } from '@playwright/test'

const panel = page => page.locator('dialog.kj-inspect[open]')
const map = page => panel(page).locator('svg.ki-map')
const list = page => panel(page).locator('[data-inspection="region"]')
const fill = page => panel(page).locator('[data-inspection="fill"]')
const selected = page => list(page).locator('option:checked')

async function open(page, { readonly = false, locale = 'en', openLine = false, tiny = false } = {}) {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async ({ readonly, locale, openLine, tiny }) => {
    const { createKJDrawSDK, createKJDrawEditor } = await import('/packages/kjdraw-sdk/src/index.js')
    const sdk = createKJDrawSDK()
    const doc = sdk.createDocument({ units: 'millimeter' })
    await doc.transact('Translated washer', tx => {
      if (openLine) tx.createEntity('LINE', { start: [0, 0, 0], end: [50, 0, 0] })
      else if (tiny) tx.createEntity('CIRCLE', { center: [1e8, 1e8, 0], radius: 1e-10 })
      else for (const radius of [20, 8]) tx.createEntity('CIRCLE', { center: [15400, -8800, 0], radius })
    })
    const wrapper = document.createElement('div')
    document.body.replaceChildren(wrapper)
    const host = document.createElement('div')
    wrapper.attachShadow({ mode: 'open' }).append(host)
    host.style.height = '540px'
    const editor = window.regionEditor = createKJDrawEditor(host, {
      sdk, document: doc, theme: locale === 'en' ? 'dark' : 'light', locale, readonly,
    })
    await editor.ready
    await editor.setSelection(doc.listEntities().map(e => e.id))
    editor.workbench.openInspection({ view: 'network', preview: true })
  }, { readonly, locale, openLine, tiny })
}

// The two concentric circles are centered in the preview. Use client-space
// offsets to exercise letterboxing, the viewport transform and drawing origin.
async function pick(page, dx) {
  const box = await map(page).boundingBox()
  const x = box.x + box.width / 2 + dx
  await page.mouse.click(x, box.y + box.height / 2)
}

for (const [width, locale] of [[375, 'en'], [1180, 'zh-CN']]) {
  test('select nested regions and fill only the washer at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 })
    await open(page, { locale })
    await expect(list(page).locator('option')).toHaveCount(2)
    await expect(map(page).locator('path[fill-rule="evenodd"]')).toHaveCount(2)
    expect(await panel(page).evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await pick(page, 0)
    await expect(selected(page)).toContainText('201.06193 mm²')
    await expect(selected(page)).toContainText(locale === 'en' ? '0 holes' : '0 孔')
    const current = await list(page).evaluate(el => el.selectedIndex)
    await list(page).selectOption({ index: 1 - current })
    await expect(selected(page)).toContainText('1055.5751 mm²')
    await expect(map(page).locator('[data-selected=true]')).toHaveCount(1)
    await pick(page, 105)
    await expect(fill(page)).toHaveCount(0)
    await pick(page, 47)
    await expect(selected(page)).toContainText(locale === 'en' ? '1 hole' : '1 孔')
    await expect(fill(page)).toBeEnabled()
    await fill(page).click()
    await expect(panel(page)).toHaveCount(0)
    expect(await page.evaluate(() => {
      const doc = window.regionEditor.document
      const hatched = doc.listEntities({ type: 'HATCH' })
      return [doc.revision, doc.listEntities().length, hatched.length, hatched[0]?.payload.boundaryLoops.length]
    })).toEqual([2, 3, 1, 2])
    await page.evaluate(() => window.regionEditor.undo())
    expect(await page.evaluate(() => window.regionEditor.document.listEntities().map(e => e.type))).toEqual(['CIRCLE', 'CIRCLE'])
  })
}

test('read-only hosts allow point picking without fill', async ({ page }) => {
  await open(page, { readonly: true })
  await expect(map(page)).toBeVisible()
  await pick(page, 47)
  await expect(selected(page)).toContainText('1 hole')
  await expect(fill(page)).toHaveCount(0)
})

for (const reason of ['revision', 'selection']) {
  test('region fill refuses a stale ' + reason, async ({ page }) => {
    await open(page)
    await expect(fill(page)).toBeEnabled()
    await page.evaluate(async reason => {
      const editor = window.regionEditor
      if (reason === 'selection') await editor.setSelection([])
      else await editor.document.transact('Add line', tx => tx.createEntity('LINE', { start: [0, 0, 0], end: [1, 0, 0] }))
    }, reason)
    await fill(page).click()
    await expect(panel(page).locator('.ki-result')).toContainText('selection changed')
    await expect(fill(page)).toHaveCount(0)
    expect(await page.evaluate(() => window.regionEditor.document.listEntities({ type: 'HATCH' }).length)).toBe(0)
  })
}

test('open geometry keeps network counts without offering fill', async ({ page }) => {
  await open(page, { openLine: true })
  await expect(panel(page).locator('.ki-stat b')).toHaveText(['0', '2', '2', '1'])
  await expect(list(page)).toHaveCount(0)
  await expect(fill(page)).toHaveCount(0)
})

test('projection loss preserves topology counts and offers no edit', async ({ page }) => {
  await open(page, { tiny: true })
  await expect(panel(page).locator('.ki-stat b')).toHaveText(['1', '0', '2', '2'])
  await expect(panel(page).locator('.ki-result')).toContainText('Region preview unavailable')
  await expect(fill(page)).toHaveCount(0)
  await expect(map(page)).toHaveCount(0)
})

// Standalone SDK host. Exercise a real module worker with several batches,
// two native semicircles and a circular hole. The unselected text is not a curve.
async function standalone(page, { writable = false, regionWorker, count = 260 } = {}) {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async ({ writable, regionWorker, count }) => {
    const { createKJDrawSDK, openDrawingInspection } = await import('/packages/kjdraw-sdk/src/index.js')
    const sdk = createKJDrawSDK()
    const doc = sdk.createDocument({ units: 'millimeter' })
    const ids = []
    await doc.transact('Native arcs', tx => {
      const center = [2400, -1200, 0]
      for (const startAngle of [0, Math.PI]) {
        ids.push(tx.createEntity('ARC', { center, radius: 20, startAngle, endAngle: startAngle + Math.PI }).id)
      }
      ids.push(tx.createEntity('CIRCLE', { center, radius: 8 }).id)
      for (let i = 0; i < count; i++) {
        ids.push(tx.createEntity('LINE', { start: [i, 10, 0], end: [i, 11, 0] }).id)
      }
      tx.createEntity('TEXT', { position: [0, 0, 0], height: 2, text: 'not selected' })
    })
    const root = document.createElement('div')
    document.body.replaceChildren(root)
    const controller = new AbortController()
    window.regionHost = { doc, ids, controller }
    openDrawingInspection({
      root, view: 'network', preview: true, getDocument: () => window.regionHost.doc,
      getSelection: () => window.regionHost.ids, signal: controller.signal, regionWorker,
      ...(writable ? { apply: async () => { throw new Error('Unexpected contour edit') } } : {}),
    })
  }, { writable, regionWorker, count })
}

test('automatic worker batches selected curves and preserves the hole on fill', async ({ page }) => {
  const urls = []
  page.on('worker', worker => urls.push(worker.url()))
  await standalone(page, { writable: true })
  await expect(list(page).locator('option')).toHaveCount(2)
  expect(urls.some(url => url.endsWith('/drawing-region.worker.js'))).toBe(true)
  await expect(panel(page).locator('.ki-stat b')).toHaveText(['2', '520', '524', '264'])
  const annulus = list(page).locator('option').filter({ hasText: '1055.5751 mm²' })
  await list(page).selectOption(await annulus.getAttribute('value'))
  await expect(selected(page)).toContainText('1 hole')
  await fill(page).click()
  await expect(panel(page)).toHaveCount(0)
  expect(await page.evaluate(() => window.regionHost.doc.listEntities({type:'HATCH'})[0].payload.boundaryLoops.length)).toBe(2)
})

test('explicit background inspection stays read-only', async ({ page }) => {
  const worker = page.waitForEvent('worker', w => w.url().endsWith('drawing-region.worker.js'))
  await standalone(page, { count: 0, regionWorker: true })
  await worker
  await expect(list(page).locator('option')).toHaveCount(2)
  await expect(fill(page)).toHaveCount(0)
  await pick(page, 47)
  await expect(selected(page)).toContainText('1 hole')
})

for (const reason of ['cancel', 'selection', 'revision', 'abort']) {
  test('in-flight region job stops on ' + reason, async ({ page }) => {
    // Hold only the real module fetch so the action occurs while work is pending.
    let release
    const gate = new Promise(resolve => { release = resolve })
    await page.route('**/drawing-region.worker.js', async route => {
      await gate
      await route.continue().catch(() => {})
    }, { times: 1 })
    try {
      await standalone(page, { writable: true, regionWorker: true, count: 0 })
      const cancel = panel(page).locator('[data-inspection="cancel"]')
      await expect(cancel).toBeEnabled()
      if (reason === 'cancel') await cancel.click()
      else await page.evaluate(async reason => {
        const { ids, doc, controller } = window.regionHost
        if (reason === 'abort') controller.abort()
        if (reason === 'selection') ids.pop()
        if (reason === 'revision') await doc.transact('Change', tx =>
          tx.createEntity('LINE', { start: [0, 0, 0], end: [1, 0, 0] }))
      }, reason)
      if (reason === 'abort') await expect(panel(page)).toHaveCount(0)
      else await expect(panel(page).locator('.ki-result')).toContainText(reason === 'cancel' ? 'cancelled' : 'selection changed')
      await expect(fill(page)).toHaveCount(0)
      await expect(map(page)).toHaveCount(0)
    } finally { release() }
    if (reason === 'cancel') {
      await panel(page).locator('[data-inspection="run"]').click()
      await expect(list(page).locator('option')).toHaveCount(2)
    }
  })
}
