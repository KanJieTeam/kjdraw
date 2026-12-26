import { expect, test } from '@playwright/test'

test.describe('Published examples', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true })

  for (const framework of ['vanilla', 'react', 'vue']) {
    test(`${framework} starter loads from its own URL under the site CSP`, async ({ page }) => {
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      page.on('response', response => {
        if (response.status() >= 400) errors.push(response.url())
      })
      const response = await page.goto(`/examples/starters/${framework}-browser/`)
      expect(response.headers()['content-security-policy']).toContain("script-src 'self'")
      await expect(page.locator('[data-canvas]')).toBeInViewport({ ratio: 0.95 })
      if (framework !== 'vanilla') {
        await page.getByRole('button', { name: 'Create 5 mm circle' }).tap()
      }
      await expect(page.locator('[data-count]')).toHaveText(/^1\s/)
      await page.locator('[data-action="theme"]').tap()
      await expect(page.locator('.kjwb')).toHaveClass(/\blight\b/)
      await expect(page.locator('.statusbar')).toBeInViewport({ ratio: 0.95 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
      expect(errors).toEqual([])
    })
  }

  test('a coordinate change keeps both the overlay and the decision visible', async ({ page }) => {
    await page.goto('/examples/engineering/?lang=en')
    await page.getByLabel('X 1', { exact: true }).fill('125')
    await page.locator('tbody button').first().tap()
    await expect(page.locator('#diff')).toBeInViewport({ ratio: 0.95 })
    await expect(page.locator('#approve')).toBeInViewport({ ratio: 0.95 })
    await page.locator('#reject').tap()
    await expect(page.getByLabel('X 1', { exact: true })).toHaveValue('90')
    await page.locator('#language').tap()
    await expect(page.locator('h1')).toHaveText('安装板 P1')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  })
})
