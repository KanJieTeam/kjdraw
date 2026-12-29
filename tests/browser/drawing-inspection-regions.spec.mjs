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
