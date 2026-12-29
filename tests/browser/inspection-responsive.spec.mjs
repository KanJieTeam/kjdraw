import { test, expect } from '@playwright/test'

const panel = page => page.locator('dialog.kj-inspect[open]')
const control = (page, key) => panel(page).locator('[data-inspection="' + key + '"]')

async function open(page, { locale = 'en', readonly = false, shadow = false, worker = false } = {}) {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async ({ locale, readonly, shadow, worker }) => {
    const { createKJDrawSDK, openDrawingInspection } = await import('/packages/kjdraw-sdk/src/index.js')
    const doc = window.inspectionDoc = createKJDrawSDK().createDocument({ units: 'millimeter' })
    await doc.transact('Two nested circles', tx => {
      for (const radius of [20, 8]) tx.createEntity('CIRCLE', { center: [0, 0, 0], radius })
    })
    const wrapper = document.createElement('section')
    document.body.replaceChildren(wrapper)
    const target = shadow ? wrapper.attachShadow({ mode: 'open' }) : document
    const css = new CSSStyleSheet()
    css.replaceSync(`
      button,select { min-width: 320px; margin: 12px; text-transform: uppercase; letter-spacing: 5px }
      svg { max-width: 16px; max-height: 16px }
      svg path { fill:none; fill-rule:nonzero; stroke:none }
    `)
    target.adoptedStyleSheets = [...target.adoptedStyleSheets, css]
    const root = document.createElement('div')
    const host = shadow ? target : wrapper
    host.append(root)
    openDrawingInspection({
      root, locale, theme: shadow ? 'dark' : 'light', view: 'network',
      getDocument: () => doc, getSelection: () => doc.listEntities().map(e => e.id),
      regionWorker: worker,
      ...(readonly ? {} : { apply: async () => { throw new Error('Unexpected contour edit') } }),
    })
  }, { locale, readonly, shadow, worker })
}

for (const [width, height, locale, shadow] of [[320, 480, 'en', false], [568, 320, 'zh-CN', true]]) {
  test('inspection keeps all actions in reach at ' + width + 'x' + height, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, { locale, shadow })
    await control(page, 'run').focus()
    await page.keyboard.press('Enter')
    const list = control(page, 'region')
    await expect(list).toBeFocused()
    const annulus = list.locator('option').filter({ hasText: '1055.5751 mm²' })
    await list.selectOption(await annulus.getAttribute('value'))
    if (width <= 400) {
      const summary = panel(page).locator('.ki-selection')
      await expect(summary).toBeVisible()
      await expect(summary).toHaveText(await annulus.textContent())
    }
    const svg = panel(page).locator('svg')
    await expect(svg.locator('path').first()).toHaveCSS('fill-rule', 'evenodd')
    expect((await svg.boundingBox()).width).toBeGreaterThan(200)
    const body = panel(page).locator('.ki-body')
    expect(await body.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
    for (const bottom of [true, false]) {
      await body.evaluate((el, bottom) => { el.scrollTop = bottom ? el.scrollHeight : 0 }, bottom)
      expect(await panel(page).evaluate(el => {
        const sections = [el, ...el.querySelectorAll('.ki-tabs,.ki-body,.ki-bottom')]
        return sections.every(section => section.scrollWidth <= section.clientWidth + 1)
          && el.scrollHeight <= el.clientHeight + 1
      })).toBe(true)
      for (const key of ['network', 'contours', 'audit', 'dxf', 'close', 'run', 'fill']) {
        await expect(control(page, key)).toBeInViewport({ ratio: 1 })
      }
    }
    await control(page, 'fill').focus()
    await page.keyboard.press('Enter')
    await expect(panel(page)).toHaveCount(0)
    expect(await page.evaluate(() => window.inspectionDoc.listEntities({ type: 'HATCH' })[0].payload.boundaryLoops.length)).toBe(2)
  })
}

test('keyboard cancellation restores Analyze and retry focuses the read-only list', async ({ page }) => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  let started
  const pending = new Promise(resolve => { started = resolve })
  await page.route('**/drawing-region.worker.js', async route => {
    started()
    await gate
    await route.continue().catch(() => {})
  }, { times: 1 })
  try {
    await open(page, { readonly: true, worker: true })
    const run = control(page, 'run')
    await run.focus()
    await page.keyboard.press('Enter')
    await pending
    await expect(control(page, 'cancel')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(run).toBeFocused()
    await expect(panel(page).locator('.ki-result')).toContainText('cancelled')
  } finally { release() }
  await page.keyboard.press('Enter')
  await expect(control(page, 'region')).toBeFocused()
  await expect(control(page, 'fill')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  expect(await page.evaluate(() => window.inspectionDoc.revision)).toBe(1)
})

test('switching views resets the scroll position and preserves the active contour control', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await open(page, { shadow: true })
  await control(page, 'run').focus()
  await page.keyboard.press('Enter')
  await expect(control(page, 'region')).toBeFocused()
  await control(page, 'contours').click()
  expect(await panel(page).locator('.ki-body').evaluate(el => el.scrollTop)).toBe(0)
  const operation = panel(page).getByRole('combobox', { name: 'Contour operation' })
  await operation.focus()
  await operation.selectOption('difference')
  await expect(operation).toBeFocused()
  const reverse = control(page, 'reverse')
  await reverse.focus()
  await page.keyboard.press('Enter')
  await expect(reverse).toBeFocused()
  expect(await page.evaluate(() => window.inspectionDoc.revision)).toBe(1)
})
