import { test, expect } from '@playwright/test'

// Keep the large allocation opt-in. The default browser test still exercises
// the actual file picker and both responses to the one-file consent dialog.
test('large DXF opens only after confirmation and leaves ordinary file limits intact', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'Desktop DXF load and memory test')
  test.setTimeout(240000)
  const million = process.env.KJDRAW_DESKTOP_MILLION === '1'
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await expect(page.locator('.workbench')).toHaveAttribute('data-demo-state', 'ready')
  const countLabel = page.locator('#entity-count')
  const before = await countLabel.textContent()
  const choose = (million, name = 'large.dxf') => page.locator('#file-input').evaluate((input, {million, name}) => {
    const count = 1000000
    function fixture() {
      const chunks = ['0\nSECTION\n2\nENTITIES\n']
      const cols = Math.ceil(Math.sqrt(count))
      let batch = ''
      for (let i = 0; i < count; ++i) {
        const x = i % cols * 10, y = Math.floor(i / cols) * 10
        batch += '0\nLINE\n8\n0\n10\n' + x + '\n20\n' + y + '\n11\n' + (x + 6) + '\n21\n' + (y + 3) + '\n'
        if (i % 8192 === 8191) { chunks.push(batch); batch = '' }
      }
      return new Blob([...chunks, batch, '0\nENDSEC\n0\nEOF\n'])
    }

    const small = new Blob(['0\nSECTION\n2\nENTITIES\n', ('999\n' + 'a'.repeat(4096) + '\n').repeat(5120),
      '0\nLINE\n8\n0\n10\n1\n20\n2\n11\n12\n21\n15\n0\nENDSEC\n0\nEOF\n'])
    const transfer = new DataTransfer()
    transfer.items.add(new File([million ? fixture() : small], name, { type: 'application/dxf' }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, {million, name})
  const dialog = page.locator('#app-dialog')
  await choose(false)
  await expect(dialog).toBeVisible()
  await expect(page.locator('#dialog-description')).toContainText('64 MiB')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(countLabel).toHaveText(before)
  await choose(million)
  await expect(dialog).toBeVisible()
  const started = Date.now()
  await page.locator('#dialog-submit').click()
  await expect(page.locator('#top-file-name')).toHaveText('large.dxf', { timeout: 180000 })
  await expect(countLabel).toHaveText(million ? '1,000,000 entities' : '1 entities')
  await expect(page.locator('#file-open-error')).toBeHidden()
  console.log(JSON.stringify({ million, desktopOpenMs: Date.now() - started }))
  if (million) {
    const result = await page.locator('#canvas').evaluate(async canvas => {
      const frame = () => new Promise(r => requestAnimationFrame(r))
      const rect = canvas.getBoundingClientRect()
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
      canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaY: -Math.log(8) * 1000 }))
      await frame()
      await frame()
      const ctx = canvas.getContext('2d'), clear = ctx.clearRect
      let scenePaints = 0, hits = 0
      ctx.clearRect = function (...args) { scenePaints++; return clear.apply(this, args) }
      const events = []
      const t = await frame()
      for (let i = 0; i <= 120; i++) {
        const start = performance.now()
        canvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'mouse',
          clientX: x + Math.sin(i / 18) * 130, clientY: y + Math.cos(i / 22) * 65 }))
        events.push(performance.now() - start)
        if (document.querySelector('.workbench').dataset.snapMode) hits++
        await frame()
      }
      ctx.clearRect = clear
      return { hits, scenePaints, firstMs: events[0], warmP95: events.slice(1).sort((a,b) => a - b)[113],
        callbacksPerSecond: 121000 / (performance.now() - t) }
    })
    console.log(JSON.stringify(result))
    expect(result.scenePaints).toBe(0)
    expect(result.hits).toBe(121)
    await page.locator('.ribbon-group [data-tool="line"]').first().click()
    for (const value of ['11,15','33,35']) {
      await page.locator('#command-input').fill(value)
      await page.locator('#command-input').press('Enter')
    }
    await expect(countLabel).toHaveText('1,000,001 entities', { timeout: 30000 })
    await page.keyboard.press('Escape')
    await page.locator('#undo').click()
    await expect(countLabel).toHaveText('1,000,000 entities', { timeout: 30000 })
  }
  await choose(false, 'large.kjd')
  await expect(page.locator('#file-open-error')).toBeVisible()
  await expect(page.locator('#file-open-error')).toContainText('20 MiB')
  await expect(dialog).toBeHidden()
  await expect(countLabel).toHaveText(million ? '1,000,000 entities' : '1 entities')
  expect(errors).toEqual([])
})
