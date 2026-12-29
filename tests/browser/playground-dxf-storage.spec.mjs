import { test, expect } from '@playwright/test'

test('desktop DXF storage changes at the Worker threshold without changing the drawing or raising limits', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.workbench')).toHaveAttribute('data-demo-state', 'ready')
  const header = '0\nSECTION\n2\nENTITIES\n'
  const content = '0\nLINE\n8\n0\n10\n1\n20\n2\n11\n12\n21\n15\n' +
    '0\nCIRCLE\n8\n0\n10\n4\n20\n5\n40\n3\n0\nENDSEC\n0\nEOF\n'
  const counts = page.locator('#entity-count')
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  for (const [name, size, backend] of [
    ['worker.dxf', 1024 * 1024, 'JS reference'],
    ['small.dxf', 1024 * 1024 - 1, 'Rust / WASM'],
  ]) {
    const length = size - header.length - content.length
    const comments = ('999\n' + 'p'.repeat(123) + '\n').repeat(Math.floor(length / 128) - 1)
    const padding = comments + '999\n' + 'p'.repeat(length - comments.length - 5) + '\n'
    const buffer = Buffer.from(header + padding + content)
    expect(buffer.length).toBe(size)
    await page.locator('#file-input').setInputFiles({ name, buffer, mimeType: 'application/dxf' })
    await expect(page.locator('#top-file-name')).toHaveText(name)
    await expect(page.locator('#app-dialog')).toBeHidden()
    await expect(page.locator('#file-open-error')).toBeHidden()
    await expect(page.locator('#inspector')).toContainText(backend)
    await expect(counts).toHaveText('2 entities')
    await page.locator('.ribbon-group [data-tool="line"]').first().click()
    for (const point of ['22,12', '36,48']) {
      await page.locator('#command-input').fill(point)
      await page.locator('#command-input').press('Enter')
    }
    await expect(counts).toHaveText('3 entities')
    await page.keyboard.press('Escape')
    await page.locator('#undo').click()
    await expect(counts).toHaveText('2 entities')
  }
  expect(errors).toEqual([])
})
