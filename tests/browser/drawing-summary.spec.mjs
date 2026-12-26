import { expect, test } from '@playwright/test'

const panel = page => page.locator('[data-kjdraw-summary] section')
const totals = page => panel(page).locator('dl').first().locator('dd')

async function mount(page, options = {}) {
  await page.route('**/summary-fixture', route => route.fulfill({
    contentType: 'text/html',
    headers: { 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:" },
    body: '<!doctype html><html lang="en"><title>Drawing summary</title><main></main><aside><p>Host content</p></aside></html>',
  }))
  await page.goto('/summary-fixture')
  return page.evaluate(async ({ initial, readonly, width, overrides }) => {
    window.violations = []
    document.addEventListener('securitypolicyviolation', e => window.violations.push(e.violatedDirective))
    const css = new CSSStyleSheet()
    css.replaceSync(`main{width:740px;height:480px}aside{width:${width ?? 275}px}aside h2{display:none}aside p{color:rgb(9 8 7)}`)
    document.adoptedStyleSheets = [css]
    const { createDrawingSummary, createKJDrawEditor } = await import('/packages/kjdraw-sdk/src/index.js')
    const host = document.querySelector('aside')
    const editor = window.editor = createKJDrawEditor(document.querySelector('main'), {
      document: initial ?? 'blank', locale: 'en', theme: 'light', readonly,
      layers: false, properties: false, toolbar: false,
    })
    window.summary = createDrawingSummary(host, editor, overrides)
    const loading = host.lastElementChild.shadowRoot.textContent
    await editor.ready
    return loading
  }, options)
}

test('summary follows real edits, selection, undo, redo and a reopened drawing', async ({ page }) => {
  await mount(page)
  await expect(totals(page)).toHaveText(['0', '0', 'mm', '0'])
  await expect(panel(page)).toContainText('No entities')
  await page.evaluate(async () => {
    const drawing = window.editor.document
    await drawing.transact('Synthetic parts', tx => {
      const layerId = tx.upsertTableRecord('layers', { id: 'drill', name: 'Holes' }).id
      tx.createEntity('LINE', { start: [0, 0], end: [15, 12] }, { id: 'outline' })
      for (const x of [5, 10]) tx.createEntity('CIRCLE', { center: [x, 5], radius: 2, layerId })
    })
  })
  await expect(totals(page)).toHaveText(['3', '0', 'mm', '1'])
  const layers = panel(page).locator('dl').last()
  await expect(layers.locator('dt')).toHaveText(['Holes', '0'])
  await expect(layers.locator('dd')).toHaveText(['2', '1'])
  await expect(panel(page).locator('dl').nth(1).locator('dt')).toHaveText(['CIRCLE', 'LINE'])
  await page.evaluate(() => window.editor.setSelection(['outline']))
  await expect(totals(page)).toHaveText(['3', '1', 'mm', '1'])
  await page.evaluate(() => window.editor.document.transact('Change layer', tx =>
    tx.updateObject('outline', { payload: { layerId: 'drill' } })))
  await expect(layers.locator('dd')).toHaveText(['3'])
  await page.evaluate(() => window.editor.undo())
  await expect(layers.locator('dd')).toHaveText(['2', '1'])
  await page.evaluate(() => window.editor.redo())
  await expect(layers.locator('dd')).toHaveText(['3'])
  await expect(totals(page).last()).toHaveText('4')
  await page.evaluate(async () => {
    const { createKJDrawSDK } = await import('/packages/kjdraw-sdk/src/index.js')
    const sdk = createKJDrawSDK()
    const next = sdk.createDocument({ documentId: 'another', units: 'meter' })
    await next.transact('Independent document', tx => tx.createEntity('POINT', { position: [1, 2] }))
    await window.editor.open(await sdk.writeDocument(next, { format: 'KJD' }), { format: 'KJD' })
  })
  await expect(totals(page)).toHaveText(['1', '0', 'm', '1'])
  await expect(panel(page).locator('dl').nth(1).locator('dt')).toHaveText('POINT')
  await expect(panel(page)).not.toContainText('Holes')
  expect(await page.evaluate(() => window.violations)).toEqual([])
})

test('narrow read-only host isolates styles and safely paginates long layer names', async ({ page }) => {
  await mount(page, { readonly: true, width: 148, overrides: { locale: 'zh-CN', theme: 'dark' } })
  const name = '一般构件 & 工程详图 ' + 'A'.repeat(90)
  await page.evaluate(async name => {
    const doc = window.editor.sdk.createDocument({ documentId: 'layers', units: 'meter' })
    await doc.transact('Layer set', tx => {
      for (let i = 0; i < 11; i++) {
        const layerId = tx.upsertTableRecord('layers', { name: i ? 'Layer-' + i : name }).id
        for (let j = 0; j <= Number(!i); j++) tx.createEntity('LINE', { layerId, start: [i, j], end: [i + 1, j] })
      }
    })
    await window.editor.setDocument(doc)
    await window.editor.setSelection([doc.listEntities()[0].id])
  }, name)
  await expect(panel(page)).toHaveAccessibleName('图纸统计')
  await expect(panel(page).getByRole('heading', { name: '图纸统计' })).toBeVisible()
  await expect(panel(page)).toHaveCSS('background-color', 'rgb(22, 33, 51)')
  await expect(page.locator('aside > p')).toHaveCSS('color', 'rgb(9, 8, 7)')
  await expect(totals(page)).toHaveText(['12', '1', 'm', '1'])
  const rows = panel(page).locator('dl').last().locator('dt')
  await expect(rows).toHaveCount(8)
  await expect(rows.first()).toHaveAttribute('title', name)
  await panel(page).getByRole('button', { name: /显示更多/ }).click()
  await expect(rows).toHaveCount(11)
  await expect(panel(page).locator('button')).toHaveCount(0)
  expect(await panel(page).evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await expect(panel(page).locator('style, [style]')).toHaveCount(0)
  expect(await page.evaluate(() => window.violations)).toEqual([])
  await page.evaluate(() => window.editor.dispose())
  await expect(panel(page)).toHaveCount(0)
  await expect(page.locator('aside > p')).toHaveText('Host content')
})

test('mount before ready, follow theme, avoid recounting and dispose idempotently', async ({ page }) => {
  const loading = await mount(page, { initial: 'sample' })
  expect(loading).toContain('No drawing open')
  await expect(panel(page)).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  const list = panel(page).locator('dl').nth(1)
  await expect(list).toBeVisible()
  await page.evaluate(async () => {
    const editor = window.editor
    const root = document.querySelector('[data-kjdraw-summary]').shadowRoot
    window.distribution = root.querySelectorAll('dl')[1]
    await editor.setSelection([editor.document.listEntities()[0].id])
    editor.setTheme('dark')
  })
  const scans = await page.evaluate(() => {
    const doc = window.editor.document, list = doc.listEntities
    let scans = 0
    doc.listEntities = function (...args) { scans++; return list.apply(this, args) }
    try {
      for (let i = 0; i < 100; i++) window.summary.refresh()
      const selection = window.editor.sdk.getSelectionManager(doc.id).active
      const ids = selection.ids
      selection.clear()
      selection.replace(ids)
      return scans
    } finally { delete doc.listEntities }
  })
  expect(scans).toBe(0)
  await expect(totals(page).nth(1)).toHaveText('1')
  expect(await list.evaluate(el => el === window.distribution)).toBe(true)
  await expect(panel(page)).toHaveCSS('background-color', 'rgb(22, 33, 51)')
  await page.evaluate(async () => {
    window.summary.dispose()
    window.summary.dispose()
    window.summary.refresh()
    await window.editor.setSelection([])
    await window.editor.document.transact('After disposal', tx => tx.createEntity('POINT', { position: [3, 5] }))
  })
  await expect(panel(page)).toHaveCount(0)
  await expect(page.locator('aside > p')).toHaveText('Host content')
})

test('total cards use one, two or four columns based on host width', async ({ page }) => {
  await mount(page)
  const samples = await page.evaluate(() => {
    const css = new CSSStyleSheet()
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, css]
    const panel = document.querySelector('[data-kjdraw-summary]').shadowRoot.querySelector('section')
    const cards = Array.from(panel.querySelectorAll('dl:first-of-type > div'))
    return [96, 148, 219, 220, 320, 360, 439, 440, 590].map(width => {
      css.replaceSync('aside { width: ' + width + 'px }')
      const top = cards[0].getBoundingClientRect().top
      return {
        width,
        columns: cards.filter(card => card.getBoundingClientRect().top === top).length,
        fits: [panel, ...panel.querySelectorAll('dt, dd')].every(el => el.scrollWidth <= el.clientWidth + 1),
      }
    })
  })
  expect(samples.map(row => row.columns)).toEqual([1, 1, 1, 2, 2, 2, 2, 4, 4])
  expect(samples.filter(row => !row.fits)).toEqual([])
})
