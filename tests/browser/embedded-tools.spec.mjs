import { test, expect } from '@playwright/test'

test('modal keyboard isolation and shared shortcuts survive a document switch', async ({ page }) => {
  await page.goto('/examples/base-review/index.html')
  await page.evaluate(async () => {
    const { createKJDrawSDK, createKJDrawEditor } = await import('/packages/kjdraw-sdk/src/index.js')
    document.body.replaceChildren()
    const sdk = createKJDrawSDK()
    const editors = []
    for (const id of ['first', 'second']) {
      const host = document.createElement('div')
      host.id = id
      host.style.height = '390px'
      document.body.append(host)
      const doc = sdk.createDocument({ units: 'millimeter' })
      await doc.transact('circle', (tx) => {
        tx.createEntity('CIRCLE', { center: [0, 0], radius: 5 }, { id: 'circle' })
      })
      const editor = createKJDrawEditor(id === 'first' ? host : host.attachShadow({ mode: 'open' }), {
        sdk, document: doc, locale: 'en',
      })
      await editor.ready
      await editor.setSelection(['circle'])
      editors.push(editor)
    }
    window.editors = editors
  })
  for (const [host, id] of [['first', 44], ['second', 35]]) {
    const root = page.locator('#' + host)
    await root.locator('[data-action=professional]').first().click()
    const modal = root.locator('dialog.kj-pro')
    await modal.getByText('Pin toolbar shortcuts').click()
    await modal.locator('[data-operation="' + id + '"]').click()
    await modal.getByText('Close', { exact: true }).click()
  }
  for (const id of ['first', 'second']) {
    await expect(page.locator('#' + id + ' .kj-pins button')).toHaveCount(2)
  }
  await page.locator('#first .kj-pins button').first().click()
  const preview = page.locator('#first dialog.kj-plan [data-plan=preview]')
  await preview.click()
  await preview.press('Delete')
  await preview.press('Control+z')
  await page.evaluate(async () => {
    const [a, b] = window.editors
    if (a.document.revision !== 1) throw Error('Modal keystrokes changed original drawing')
    await a.setDocument(b.document)
    await a.setSelection(['circle'])
  })
  await preview.press('Backspace')
  await preview.press('Delete')
  await preview.press('Control+z')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  expect(await page.evaluate(() => window.editors.map((e) => e.document.revision))).toEqual([1, 1])
})
