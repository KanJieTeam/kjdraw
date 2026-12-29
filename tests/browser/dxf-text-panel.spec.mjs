import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const sample = value => Buffer.from([
  '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1032', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES', '0', 'TEXT', '5', 'AF', '8', '0', '10', '1',
  '20', '2', '40', '3', '1', value, '0', 'CUSTOM', '5', 'F0', '1', 'COLUMN 1',
  '0', 'ENDSEC', '0', 'EOF', '',
].join('\r\n'))
const input = { name: 'plan.dxf', mimeType: 'application/dxf', buffer: sample('COLUMN 1') }

async function mount(page, options = {}) {
  await page.route('**/text-panel-fixture', route => route.fulfill({
    contentType: 'text/html',
    headers: { 'Content-Security-Policy': "default-src 'self'; style-src 'self'; connect-src 'none'; form-action 'none'" },
    body: '<!doctype html><html lang="en"><title>DXF</title><aside>Host content</aside></html>',
  }))
  await page.goto('/text-panel-fixture')
  await page.evaluate(async options => {
    window.violations = []
    document.addEventListener('securitypolicyviolation', event => window.violations.push(event.violatedDirective))
    const { createDXFTextPanel } = await import('/packages/kjdraw-sdk/src/dxf-text-panel.js')
    window.textPanel = createDXFTextPanel(document.querySelector('aside'), options)
  }, options)
  return page.locator('[data-kjdraw-dxf-text]')
}

test('a local preview makes a separate byte-preserving copy and discards stale downloads', async ({ page }) => {
  const panel = await mount(page)
  const requests = []
  page.on('request', request => requests.push(request.url()))
  const link = panel.getByRole('link', { name: 'Download copy' })
  await panel.getByLabel('Original DXF').setInputFiles(input)
  await panel.getByLabel('TEXT handle').fill('af')
  await panel.getByLabel('Exact original text').fill('COLUMN 1')
  await panel.getByLabel('Replacement').fill('<b>改字</b>')
  await panel.getByRole('button', { name: 'Preview' }).click()
  await expect(panel.locator('del')).toHaveText('COLUMN 1')
  await expect(panel.locator('ins')).toHaveText('<b>改字</b>')
  await expect(panel.locator('b')).toHaveCount(0)
  await expect(link).toBeVisible()
  const pending = page.waitForEvent('download')
  await link.click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('plan-edited.dxf')
  expect(await readFile(await download.path())).toEqual(sample('<b>改字</b>'))
  await panel.getByLabel('Replacement').fill('COLUMN 2')
  await expect(link).toHaveCount(0)
  await panel.getByLabel('Exact original text').fill('COLUMN 1 ')
  await panel.getByRole('button', { name: 'Preview' }).click()
  await expect(panel.getByRole('status')).toContainText('including spaces')
  await expect(link).toHaveCount(0)
  await panel.getByRole('button', { name: 'Reset' }).click()
  await expect(panel.getByLabel('Original DXF')).toHaveValue('')
  await expect(panel.getByLabel('TEXT handle')).toHaveValue('')
  expect(requests.filter(url => !url.startsWith('blob:'))).toEqual([])
  expect(await page.evaluate(() => window.violations)).toEqual([])
})

test('Chinese dark panel rejects unsupported targets, cancels pending reads and releases only its own view', async ({ page }) => {
  await page.setViewportSize({ width: 290, height: 720 })
  const panel = await mount(page, { locale: 'zh-CN', theme: 'dark' })
  await expect(panel.locator('section')).toHaveAttribute('lang', 'zh-CN')
  await expect(panel.locator('section')).toHaveCSS('background-color', 'rgb(22, 33, 51)')
  await panel.getByLabel('原始 DXF 文件').setInputFiles(input)
  await panel.getByLabel('TEXT 图元句柄').fill('F0')
  await panel.getByLabel('原文字（含空格）').fill('COLUMN 1')
  await panel.getByLabel('新文字').fill('柱 1')
  await panel.getByRole('button', { name: '预览修改' }).click()
  await expect(panel.getByRole('status')).toContainText('无法核验')
  await expect(panel.getByRole('link')).toHaveCount(0)
  await panel.getByLabel('TEXT 图元句柄').fill('AF')
  await panel.locator('form').evaluate(form => {
    form.requestSubmit()
    window.textPanel.reset()
  })
  await expect(panel.getByRole('button', { name: '预览修改' })).toBeEnabled()
  await expect(panel.getByRole('status')).toBeEmpty()
  await expect(panel.getByRole('link')).toHaveCount(0)
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.evaluate(() => { window.textPanel.dispose(); window.textPanel.dispose() })
  await expect(panel).toHaveCount(0)
  await expect(page.locator('aside')).toHaveText('Host content')
})
