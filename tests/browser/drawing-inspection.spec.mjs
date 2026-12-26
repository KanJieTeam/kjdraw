import { test, expect } from '@playwright/test'

const button = (page, key) => page.locator('[data-inspection="' + key + '"]')
const numbers = page => page.locator('.kj-inspect .ki-stat b')
const panel = page => page.locator('dialog.kj-inspect[open]')

for (const [width, height, locale] of [[1180, 790, 'zh'], [375, 812, 'en']]) {
  test('washer preview, single undo and local readback at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.addInitScript(() => {
      window.violations = []
      document.addEventListener('securitypolicyviolation', e => window.violations.push(e.violatedDirective))
    })
    await page.goto('/examples/geometry/?lang=' + locale)
    const status = page.locator('#status')
    await expect(status).toContainText('3')
    await expect(page.locator('main > header')).toHaveCSS('display', 'flex')
    const bar = page.locator('.appbar')
    expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.locator('#washer').click()
    await expect(panel(page)).toHaveCSS('border-radius', '12px')
    await expect(numbers(page)).toHaveText(['1', '1', '1055.5751 mm²'])
    await expect(panel(page).locator('svg path')).toHaveAttribute('fill-rule', 'evenodd')
    await expect(button(page, 'apply')).toBeInViewport()
    expect(await panel(page).evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await button(page, 'reverse').click()
    await expect(button(page, 'apply')).toHaveCount(0)
    await button(page, 'run').click()
    await expect(panel(page).locator('.ki-result')).toContainText(locale === 'zh' ? '结果为空' : 'Empty result')
    await button(page, 'close').click()
    await page.locator('#network').click()
    await expect(numbers(page)).toHaveText(['4', '2', '6', '9'])
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await page.locator('#washer').click()
    await button(page, 'apply').click()
    await expect(status).toContainText('5')
    await page.locator('#undo').click()
    await expect(status).toHaveText(/(?:Entities|图元) 3 /)
    await page.locator('#redo').click()
    await expect(status).toHaveText(/(?:Entities|图元) 5 /)
    await page.locator('#check').click()
    await expect(numbers(page)).toHaveText(['5', '5', locale === 'zh' ? '通过' : 'Passed'])
    expect(await page.evaluate(() => window.violations)).toEqual([])
  })
}

async function embedded(page, readonly) {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async readonly => {
    const { createKJDrawSDK, createKJDrawEditor } = await import('/packages/kjdraw-sdk/src/index.js')
    const sdk = createKJDrawSDK()
    const doc = sdk.createDocument({ units: 'millimeter' })
    await doc.transact('Circles', tx => {
      for (const radius of [20, 8]) tx.createEntity('CIRCLE', { center: [0, 0, 0], radius })
    })
    const wrapper = document.createElement('div')
    document.body.replaceChildren(wrapper)
    document.querySelectorAll('link[rel=stylesheet]').forEach(link => link.remove())
    const host = document.createElement('div')
    wrapper.attachShadow({ mode: 'open' }).append(host)
    host.style.width = '375px'
    host.style.height = '550px'
    const editor = window.embeddedEditor = createKJDrawEditor(host, {
      sdk, document: doc, theme: 'dark', readonly,
    })
    await editor.ready
    await editor.setSelection(doc.listEntities().map(entity => entity.id))
  }, readonly)
}

test('embedded host width, stale selection and disposal', async ({ page }) => {
  await embedded(page, false)
  const bar = page.locator('.kjwb .appbar')
  await expect(page.locator('.kjwb')).toHaveCSS('display', 'grid')
  await expect(bar).toHaveCSS('display', 'flex')
  await expect(bar).toBeVisible()
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await page.locator('[data-action="inspect-drawing"]').click()
  await expect(panel(page)).toHaveAttribute('data-mode', 'dark')
  await button(page, 'contours').click()
  await panel(page).locator('select').selectOption('difference')
  await button(page, 'run').click()
  await expect(button(page, 'apply')).toBeEnabled()
  await page.evaluate(() => window.embeddedEditor.setSelection([]))
  await button(page, 'apply').click()
  await expect(panel(page).locator('.ki-result')).toContainText('selection changed')
  expect(await page.evaluate(() => window.embeddedEditor.document.listEntities().length)).toBe(2)
  await page.evaluate(() => window.embeddedEditor.dispose())
  await expect(panel(page)).toHaveCount(0)
})

test('read-only host can inspect without any write action', async ({ page }) => {
  await embedded(page, true)
  await page.evaluate(() => {
    window.embeddedEditor.workbench.openInspection({ view: 'contours', operation: 'difference', preview: true })
  })
  await expect(numbers(page)).toHaveText(['1', '1', '1055.5751 mm²'])
  await expect(button(page, 'apply')).toHaveCount(0)
  await button(page, 'audit').click()
  await button(page, 'run').click()
  await expect(numbers(page)).toHaveCount(2)
  expect(await page.evaluate(() => window.embeddedEditor.document.revision)).toBe(1)
})

test('live editor opens localized inspection from Inspect', async ({ page }) => {
  await page.goto('/?lang=zh')
  await expect(page.locator('.workbench[data-demo-state="ready"]')).toBeVisible({ timeout: 30000 })
  await page.locator('.ribbon-tabs button[data-i18n=inspect]').click()
  await page.locator('#inspect-drawing').click()
  await expect(panel(page)).toHaveAccessibleName('图纸分析')
  await button(page, 'audit').click()
  await button(page, 'run').click()
  await expect(numbers(page)).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
})

test('Chinese guide and example stay on the same deployment', async ({ page }) => {
  await page.goto('/examples/geometry/?lang=zh')
  await expect(page.locator('#washer')).toBeEnabled()
  const origin = new URL(page.url()).origin
  await page.locator('#docs').click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  const demo = page.getByRole('link', { name: '打开示例', exact: true })
  await expect(demo).toBeVisible()
  expect(await demo.evaluate(link => new URL(link.href).origin)).toBe(origin)
  await demo.click()
  await expect(page.locator('#washer')).toHaveText('预览开孔')
  await expect(page.locator('#washer')).toBeEnabled()
})
