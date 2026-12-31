import { test, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
test('public map comparison, split view and DXF round trip', async ({ page }) => {
  await page.goto('/examples/base-review/index.html?lang=zh-CN')
  await page.locator('#compare').click()
  const pane = page.locator('dialog.kj-base')
  await expect(pane.locator('output').first()).toContainText('重合 920')
  await pane.getByRole('button', { name: '左右并排' }).click()
  await expect(pane.locator('canvas:visible')).toHaveCount(2)
  await pane.getByRole('button', { name: '叠加对比' }).click()
  await expect(pane.locator('canvas:visible')).toHaveCount(1)
  await pane.locator('input[type=checkbox]').nth(1).check()
  await pane.locator('[data-write]').click()
  await expect(page.locator('#count')).toContainText('1 / 3')
  await page.locator('#undo').click()
  await expect(page.locator('#count')).toContainText('0 / 3')
  await page.locator('#redo').click()
  await expect(page.locator('#count')).toContainText('1 / 3')
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()])
  const fs = await import('node:fs/promises')
  const bytes = await fs.readFile(await dl.path())
  expect(
    await page.evaluate(async (content) => {
      const { createDXFFileAdapter } = await import('/packages/kjdraw-sdk/src/index.js')
      const d = await createDXFFileAdapter().read(new Uint8Array(content))
      return d.listEntities({ type: 'TEXT' }).map((e) => e.payload.text)
    }, Array.from(bytes)),
  ).toEqual(['核对拐角'])
})
test('cloud approval and undo, custom toolbar and offline distance', async ({
  page,
  context,
}, testInfo) => {
  await page.goto('/examples/base-review/index.html')
  await page.locator('#compare').click()
  const pane = page.locator('dialog.kj-base')
  page.once('dialog', (d) => d.accept())
  await pane.getByRole('button', { name: /Mark changes/ }).click()
  await expect(pane).toHaveCount(0)
  await page.locator('[data-action=professional]').first().click()
  const dock = page.locator('dialog.kj-pro')
  await dock.getByText('Pin toolbar shortcuts').click()
  await dock.locator('[data-operation="1"]').click()
  await dock.getByText('Close', { exact: true }).click()
  await expect(page.locator('.kj-pins button').first()).toBeVisible()
  await page.locator('[data-action=professional]').first().click({ button: 'right' })
  await page
    .getByRole('dialog', { name: 'Pinned tools' })
    .getByRole('button', { name: 'Offline HTML' })
    .click()
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    dock.locator('button.primary').click(),
  ])
  const offline = await context.newPage()
  let network = 0
  offline.on('request', (req) => {
    if (req.url().startsWith('http')) network++
  })
  const dest = testInfo.outputPath('drawing.html')
  await dl.saveAs(dest)
  await offline.goto(pathToFileURL(dest).href)
  await offline.locator('#measure').click()
  await offline
    .locator('svg')
    .first()
    .click({ position: { x: 130, y: 200 } })
  await offline
    .locator('svg')
    .first()
    .click({ position: { x: 230, y: 200 } })
  await expect(offline.locator('output')).toContainText(/\d+\.\d{4}/)
  await offline.locator('aside input').first().uncheck()
  expect(network).toBe(0)
})
