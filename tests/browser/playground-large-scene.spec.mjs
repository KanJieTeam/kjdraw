import { test, expect } from '@playwright/test'

test('desktop DXF keeps snap and draft feedback off the scene and coalesces pan', async ({ page }) => {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.workbench')).toHaveAttribute('data-demo-state', 'ready')
  const rows = ['0\nSECTION\n2\nENTITIES\n']
  for (let j = -40; j <= 40; ++j) for (let i = -40; i <= 40; ++i) {
    const x = i * 10, y = j * 10
    rows.push(`0\nLINE\n8\n0\n10\n${x}\n20\n${y}\n11\n${x + (i > 0 ? -4 : 4)}\n21\n${y + (j > 0 ? -2 : 2)}\n`)
  }
  rows.push('0\nENDSEC\n0\nEOF\n')
  await page.locator('#file-input').setInputFiles({ name: 'desktop.dxf', mimeType: 'application/dxf', buffer: Buffer.from(rows.join('')) })
  await expect(page.locator('#entity-count')).toHaveText(/6,?561 entities/)
  const canvas = page.locator('#canvas')
  await page.locator('.ribbon-group [data-tool="line"]').first().click()
  const box = await canvas.boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  const reset = async () => canvas.evaluate(async canvas => {
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    if (!window.sceneReads) {
      const ctx = canvas.getContext('2d')
      const clear = ctx.clearRect.bind(ctx)
      ctx.clearRect = (...args) => { window.sceneReads.paints++; return clear(...args) }
    }
    window.sceneReads = { paints: 0 }
  })
  await reset()
  await page.mouse.move(x, y)
  await expect(page.locator('.workbench')).toHaveAttribute('data-snap-mode', 'endpoint')
  const overlay = page.locator('canvas.pointer-overlay')
  await expect(overlay).toBeVisible()
  expect(await page.evaluate(() => window.sceneReads.paints)).toBe(0)
  await page.mouse.click(x, y)
  await reset()
  await page.mouse.move(x + 95, y - 48, { steps: 8 })
  await expect(overlay).toBeVisible()
  expect(await overlay.evaluate(layer => {
    const base = document.querySelector('#canvas')
    return layer.width === base.width && layer.height === base.height &&
      getComputedStyle(layer).pointerEvents === 'none' &&
      layer.getContext('2d').getImageData(0, 0, layer.width, layer.height).data.some(v => v)
  })).toBe(true)
  expect(await page.evaluate(() => window.sceneReads.paints)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(overlay).toBeHidden()
  await page.mouse.move(x, y)
  await canvas.evaluate(el => el.addEventListener('pointerdown', e => { window.panPointer = e.pointerId }, { once: true }))
  await page.mouse.down({ button: 'middle' })
  await reset()
  const count = await canvas.evaluate(async (canvas, { x, y }) => {
    for (let i = 1; i <= 18; i++) canvas.dispatchEvent(new PointerEvent('pointermove', {
      pointerId: window.panPointer, pointerType: 'mouse', isPrimary: true, buttons: 4, clientX: x + i, clientY: y,
    }))
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    return window.sceneReads.paints
  }, { x, y })
  await page.mouse.up({ button: 'middle' })
  expect(count).toBe(1)
  await expect(page.locator('#entity-count')).toHaveText(/6,?561 entities/)
  expect(errors).toEqual([])
})
