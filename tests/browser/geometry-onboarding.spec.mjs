import { test, expect } from '@playwright/test'

for (const [width, height, locale] of [[1180, 790, 'en'], [375, 812, 'zh'], [320, 640, 'en']]) {
  test('measure and fill the ring from the geometry example at ' + width, async ({ page }) => {
    const zh = locale === 'zh'
    await page.setViewportSize({ width, height })
    await page.goto('/examples/geometry/?lang=' + locale)
    const fill = page.locator('#fill')
    const area = page.locator('#area')
    const status = page.locator('#status')
    const initial = zh ? '图元 3 · REV 1' : 'Entities 3 · REV 1'
    const expected = '1,055.5751 mm²'
    await expect(status).toHaveText(initial)
    await expect(area).toHaveText(expected)
    await expect(page.locator('#holes')).toHaveText(zh ? '1 孔' : '1 hole')
    await expect(fill).toHaveAccessibleName(zh ? '填充圆环' : 'Fill ring')
    await expect(fill).toBeEnabled()
    await expect(fill).toBeInViewport({ ratio: 1 })
    await expect(page.locator('#editor')).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (width <= 375) {
      expect(await page.locator('body > main > nav > button').evaluateAll(buttons =>
        buttons.every(button => button.clientWidth >= button.scrollWidth && button.offsetHeight >= 44)
      )).toBe(true)
    }

    // Observe the real drawing event. No editor instance or test-only API on the example.
    await page.evaluate(() => {
      window.changes = []
      document.querySelector('#editor').addEventListener('kjdraw:change', ({ detail }) => {
        window.changes.push(detail.document.listEntities().map(e =>
          e.type === 'HATCH' ? e.payload.boundaryLoops.map(loop => loop.external) : e.type))
      })
    })
    await fill.click()
    await expect(fill).toHaveText(zh ? '已填充' : 'Filled')
    await expect(fill).toBeDisabled()
    await expect(status).toHaveText(/4 +· +REV 2/)
    await page.locator('#undo').click()
    await expect(status).toHaveText(/3 +· +REV 3/)
    await expect(fill).toBeEnabled()
    await page.locator('#redo').click()
    await expect(status).toHaveText(/4 +· +REV 4/)
    await expect(fill).toBeDisabled()
    await expect(area).toHaveText(expected)
    const sources = ['CIRCLE', 'CIRCLE', 'LINE']
    const hatched = [...sources, [true, false]]
    expect(await page.evaluate(() => window.changes)).toEqual([hatched, sources, hatched])

    await page.locator('#check').click()
    await expect(page.locator('.kj-inspect .ki-stat b')).toHaveText(['4', '4', zh ? '通过' : 'Passed'])
    await page.locator('[data-inspection="close"]').click()
    const reset = page.locator('#reset')
    const workbench = await page.locator('#editor .kjwb').boundingBox()
    expect((await reset.boundingBox()).y).toBeGreaterThanOrEqual(workbench.y + workbench.height)
    await reset.click()
    await expect(status).toHaveText(initial)
    await expect(fill).toBeEnabled()
    await expect(page.locator('#redo')).toBeDisabled()
  })
}

test('discard the measurements with the source circles and recover on redo', async ({ page }) => {
  await page.goto('/examples/geometry/')
  await expect(page.locator('#fill')).toBeEnabled()
  await page.locator('#undo').click()
  await expect(page.locator('#status')).toHaveText('Entities 0 · REV 2')
  await expect(page.locator('#area')).toHaveText('—')
  await expect(page.locator('#holes')).toBeEmpty()
  for (const id of ['fill', 'washer', 'network']) await expect(page.locator('#' + id)).toBeDisabled()
  await page.locator('#redo').click()
  await expect(page.locator('#area')).toHaveText('1,055.5751 mm²')
  await page.locator('#fill').click()
  await expect(page.locator('#status')).toHaveText('Entities 4 · REV 4')
})
