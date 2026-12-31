import { test, expect } from '@playwright/test'
async function setup(page, readonly = false) {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async (readonly) => {
    const { createKJDrawSDK, createKJDrawEditor, createDXFFileAdapter, KJDocument } =
      await import('/packages/kjdraw-sdk/src/index.js')
    const sdk = createKJDrawSDK()
    const newDoc = (window.incoming = sdk.createDocument({ units: 'millimeter' }))
    const prev = (window.previous = KJDocument.create({ units: 'millimeter' }))
    window.cspIssues = []
    document.addEventListener('securitypolicyviolation', (e) =>
      window.cspIssues.push(e.violatedDirective),
    )
    for (const d of [prev, newDoc]) {
      const old = d === prev,
        pt = ([x, y]) => (old ? [x, y, 0] : [100 - y, 500 + x, 0])
      await d.transact('Plan', (tx) => {
        for (const [a, b] of [
          [
            [0, 0],
            [40, 0],
          ],
          [
            [40, 0],
            [40, 27],
          ],
          [
            [40, 27],
            [3, 27],
          ],
          [
            [3, 27],
            [3, 19],
          ],
          [
            [0, 7],
            [0, 0],
          ],
        ])
          tx.createEntity('LINE', { start: pt(a), end: pt(b) })
        tx.createEntity('CIRCLE', { center: pt(old ? [12, 12] : [18, 12]), radius: 5 })
        if (old)
          for (const [s, p] of [
            ['Check door', [20, 4]],
            ['Check opening', [14, 21]],
          ])
            tx.createEntity('TEXT', { text: s, position: pt(p), rotation: 0, height: 1 })
      })
    }
    const adapter = createDXFFileAdapter()
    window.prevDXF = Array.from(
      new TextEncoder().encode(await adapter.write(prev, { version: '2018' })),
    )
    const wrap = document.createElement('div')
    document.body.replaceChildren(wrap)
    const host = document.createElement('div')
    wrap.attachShadow({ mode: 'open' }).append(host)
    host.style.height = '620px'
    const ed = (window.ed = createKJDrawEditor(host, {
      sdk,
      document: newDoc,
      readonly,
      locale: readonly ? 'en' : 'zh-CN',
      theme: readonly ? 'dark' : 'light',
    }))
    await ed.ready
  }, readonly)
}
const dialog = (page) => page.locator('.kj-base[open]')
test('embedded editor opens previous DXF, filters and migrates only checked text and undoes', async ({
  page,
}) => {
  await setup(page)
  await page.locator('[data-action=base-review]').click()
  const panel = dialog(page)
  const bytes = Buffer.from(await page.evaluate(() => window.prevDXF))
  await panel
    .locator('input[type=file]')
    .setInputFiles({ name: 'previous.dxf', mimeType: 'application/dxf', buffer: bytes })
  await expect(panel.locator('output').first()).toContainText('重合 5')
  const apply = panel.locator('[data-write]')
  await expect(apply).toBeDisabled()
  await panel.locator('input[type=checkbox]').first().check()
  await expect(apply).toBeEnabled()
  await panel.locator('input[type=search]').fill('door')
  await expect(panel.locator('input[type=checkbox]')).toHaveCount(1)
  await expect(apply).toBeDisabled()
  await panel.getByRole('button', { name: 'Check door' }).click()
  await panel.locator('input[type=checkbox]').check()
  await apply.click()
  await expect(panel).toHaveCount(0)
  expect(
    await page.evaluate(() =>
      window.incoming.listEntities({ type: 'TEXT' }).map((e) => e.payload.text),
    ),
  ).toEqual(['Check door'])
  await page.evaluate(() => window.ed.workbench.execute('UNDO'))
  expect(await page.evaluate(() => window.incoming.listEntities({ type: 'TEXT' }).length)).toBe(0)
  expect(await page.evaluate(() => window.cspIssues)).toEqual([])
})
test('read-only preview cannot write', async ({ page }) => {
  await setup(page, true)
  await page.evaluate(() => {
    window.ed.workbench.openBaseReview(window.previous)
  })
  const panel = dialog(page)
  await expect(panel.locator('input[type=checkbox]').first()).toBeDisabled()
  await expect(panel.locator('[data-write]')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
})
test('cannot commit a preview after an edit in the background', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => {
    window.ed.workbench.openBaseReview(window.previous)
  })
  const panel = dialog(page)
  await panel.locator('input[type=checkbox]').first().check()
  await page.evaluate(async () => {
    await window.incoming.transact('Edit', (tx) =>
      tx.createEntity('CIRCLE', { center: [25, 30, 0], radius: 1 }),
    )
  })
  await panel.locator('[data-write]').click()
  await expect(panel.locator('output').last()).toContainText('changed')
  expect(await page.evaluate(() => window.incoming.listEntities({ type: 'TEXT' }).length)).toBe(0)
})
