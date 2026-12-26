import { expect, test } from '@playwright/test'

test('entity browser pages, literal text, filtering, selection and disposal without editing the drawing', async ({ page }) => {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async () => {
    const { createKJDrawEditor, createEntityBrowser, createKJDrawSDK } = await import('/packages/kjdraw-sdk/src/index.js')
    const canvas = document.createElement('div'), side = document.createElement('div')
    canvas.style.height = '400px'
    side.style.width = '235px'
    document.body.replaceChildren(side, canvas)
    const sdk = createKJDrawSDK()
    const doc = sdk.createDocument({ units: 'millimeter' })
    await doc.transact('Sample', tx => {
      for (let i = 0; i < 21; i++) tx.createEntity('CIRCLE', { center: [i * 30, 0, 0], radius: 5 })
      tx.createEntity('TEXT', { position: [0, 0, 0], text: '<i>North</i>', height: 3 })
    })
    const editor = window.qaEditor = createKJDrawEditor(canvas, { sdk, document: doc, readonly: true })
    await editor.ready
    window.qaBrowser = createEntityBrowser(side, editor)
  })
  const browser = page.locator('[data-kjdraw-component="entity-browser"]')
  await expect(browser.locator('li')).toHaveCount(20)
  await browser.getByRole('button', { name: 'Next' }).click()
  await expect(browser.locator('li')).toHaveCount(2)
  await browser.getByRole('searchbox').fill('north')
  await expect(browser.locator('li')).toHaveCount(1)
  await expect(browser.locator('li')).toContainText('<i>North</i>')
  await expect(browser.locator('i')).toHaveCount(0)
  await browser.getByRole('searchbox').fill('')
  await browser.getByLabel('All types').selectOption('CIRCLE')
  const first = browser.locator('li button').first()
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(browser).toContainText('Located #')
  expect(await page.evaluate(() => {
    const e = window.qaEditor
    return [e.getSelection().length, e.document.revision, e.workbench.renderer.camera.centerX]
  })).toEqual([1, 1, 0])
  await page.evaluate(async () => {
    const editor = window.qaEditor
    await editor.setDocument(editor.sdk.createDocument({ units: 'meter' }))
    editor.setLocale('zh-CN')
    editor.setTheme('light')
  })
  await expect(browser).toContainText('没有匹配的可见图元')
  await expect(browser.locator('li')).toHaveCount(0)
  await page.evaluate(() => window.qaEditor.dispose())
  await expect(browser).toHaveCount(0)
})
