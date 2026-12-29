import { expect, test } from '@playwright/test'

const net = (r, first = r) => Math.PI * (61 ** 2 - 17 ** 2 - first ** 2 - 5 * r ** 2)
const formatted = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

test('embedded net area uses current source geometry, clears invalid results and supports read-only inspection', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/examples/components/?lang=en')
  await expect(page.locator('#pitch')).toBeEnabled()
  await page.locator('#area').click()
  await expect(page.locator('#net')).toHaveText(formatted(net(6)))
  await page.locator('#recess').click()
  await expect(page.locator('#net')).toHaveText(formatted(net(8)))
  await page.evaluate(() => {
    document.addEventListener('kjdraw:selection', event => { window.drawing = event.detail.document }, { once: true })
  })
  await page.locator('#select-rings').click()
  await expect(page.locator('[data-selection]')).toHaveText('8 selected')
  await page.evaluate(() => window.drawing.transact('Widen one recess', tx => {
    tx.updateObject('seat-1', { payload: { radius: 9 } })
  }))
  await expect(page.locator('#net')).toHaveText(formatted(net(8, 9)))
  await page.evaluate(() => window.drawing.transact('Open the rim', tx => {
    tx.updateObject('seat-1', { payload: { radius: 20 } })
  }))
  await expect(page.locator('#area-values')).toBeHidden()
  await expect(page.locator('#net')).toBeEmpty()
  await expect(page.locator('#area-state')).toContainText('seven separate holes')
  await expect(page.locator('#inspect-rings')).toBeDisabled()
  await page.evaluate(() => window.drawing.undo())
  await expect(page.locator('#net')).toHaveText(formatted(net(8, 9)))
  await page.locator('#readonly').check()
  await page.evaluate(() => {
    for (const id of ['through', 'recess', 'through']) document.getElementById(id).click()
  })
  await expect(page.locator('#net')).toHaveText(formatted(net(6)))
  await page.locator('#inspect-rings').click()
  await expect(page.locator('dialog.kj-inspect[open]')).toBeVisible()
  await page.locator('[data-inspection="close"]').click()
  await page.locator('#summary').click()
  await expect(page.locator('#widget dd').first()).toHaveText('46')
  await expect(page.locator('#pitch')).toBeDisabled()
  expect(errors).toEqual([])
})

test('compact Chinese area view and its standalone ESM example work with both themes', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/examples/components/?lang=zh')
  await expect(page.locator('#pitch')).toBeEnabled()
  await page.getByRole('button', { name: '净面积', exact: true }).click()
  await page.getByRole('button', { name: '沉孔面投影' }).click()
  await expect(page.locator('#net')).toHaveText(formatted(net(8)))
  await page.locator('#theme').click()
  await expect(page.locator('#cad .kjwb')).toHaveClass(/\bdark\b/)
  await page.locator('#code').click()
  await expect(page.locator('#snippet')).toContainText('本分支导出 extractRegions')
  await expect(page.locator('#snippet')).toContainText('const counterbores = true')
  await expect(page.locator('#snippet')).toContainText("locale: 'zh-CN'")
  await page.locator('#language').click()
  await expect(page.locator('#area')).toHaveText('Net area')
  await expect(page.locator('#snippet')).toContainText("locale: 'en'")
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  const snippet = await page.locator('#snippet').textContent()
  // Serve the copied ESM in a fresh host. Resolve only the package import
  // locally, as a bundler would do. No demo globals or flange factory exist.
  await page.route('**/component-host.html', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><body><script type="module" src="/embedded.js"></script></body>',
  }))
  await page.route('**/embedded.js', route => route.fulfill({
    contentType: 'text/javascript', body: snippet.replace('@kanjieteam/kjdraw', '/packages/kjdraw-sdk/src/index.js'),
  }))
  await page.goto('/component-host.html')
  await expect(page.locator('[data-canvas]')).toBeVisible()
  await expect(page.locator('body > output')).toHaveText(net(8).toFixed(2) + ' mm²')
  expect(errors).toEqual([])
})
