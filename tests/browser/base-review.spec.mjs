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

test('control points, selective cloud preview and atomic undo', async ({ page }) => {
  await setup(page)
  await page.evaluate(async () => {
    await window.incoming.transact('One more change', (tx) =>
      tx.createEntity('CIRCLE', { center: [220, 680, 0], radius: 4 }),
    )
    window.ed.workbench.openBaseReview(window.previous)
  })
  const panel = dialog(page)
  await panel.locator('details:not(.changes)>summary').click()
  const field = panel.getByLabel('控制点对')
  await field.fill('0,0,100,500\n10,0,100,510\n0,10,90,500')
  const mark = panel.getByRole('button', { name: /圈出差异/ })
  await expect(mark).toBeDisabled()
  await panel.getByRole('button', { name: '重新配准' }).click()
  await expect(panel.locator('output').first()).toContainText('RMS')
  await panel.locator('.changes summary').click()
  const groups = panel.locator('[data-cloud-group]')
  await expect(groups).toHaveCount(2)
  await panel.getByRole('button', { name: '全部取消' }).click()
  await expect(mark).toBeDisabled()
  await groups.nth(1).click()
  await expect(mark).toBeEnabled()
  await panel.getByRole('button', { name: /变更 2/ }).click()
  await expect(groups.nth(1)).toHaveAttribute('aria-pressed', 'true')
  const count = () =>
    page.evaluate(() => window.incoming.listEntities({ type: 'LWPOLYLINE' }).length)
  expect(await count()).toBe(0)
  page.once('dialog', (d) => d.accept())
  await mark.click()
  await expect(panel).toHaveCount(0)
  expect(await count()).toBe(1)
  await page.evaluate(() => window.ed.workbench.execute('UNDO'))
  expect(await count()).toBe(0)
})
test('frame and tile previews, CSV residuals and local GeoPackage download', async ({
  page,
}, testInfo) => {
  await setup(page)
  await page.evaluate(async () => {
    await window.incoming.transact('Frames', (tx) => {
      const layer = tx.upsertTableRecord('layers', {
        name: 'SHEETS',
        type: 'LAYER',
        payload: {
          visible: true,
          plottable: true,
          color: 7,
          linetypeId: window.incoming
            .getTable('linetypes')
            .records.find((r) => r.name.toUpperCase() === 'CONTINUOUS').id,
        },
      })
      for (const x of [0, 50])
        tx.createEntity('LWPOLYLINE', {
          layerId: layer.id,
          closed: true,
          vertices: [
            [x, 0],
            [x + 40, 0],
            [x + 40, 30],
            [x, 30],
          ].map(([a, b]) => ({ point: [a, b, 0] })),
        })
    })
  })
  const dock = page.locator('dialog.kj-pro[open]')
  const open = async (n) => {
    await page.evaluate((id) => {
      window.ed.workbench.openProfessionalTool(id)
    }, n)
    await expect(dock).toBeVisible()
  }
  const dismiss = async () => {
    await dock.getByRole('button', { name: '关闭' }).click()
    await expect(dock).toHaveCount(0)
  }
  const download = async (button, file) => {
    const [d] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      button.click(),
    ])
    const path = testInfo.outputPath(file)
    await d.saveAs(path)
    return path
  }
  const { readFile } = await import('node:fs/promises')
  await open(45)
  await dock.getByLabel('纸张').selectOption('A3')
  await dock.getByLabel('方向').selectOption('tall')
  await expect(dock.locator('output').first()).toContainText('297 × 420')
  const tiles = await download(dock.locator('button.primary'), 'tiles.html')
  expect(await readFile(tiles, 'utf8')).toContain('size:297mm 420mm')
  await dismiss()
  await open(46)
  await dock.getByLabel('图框图层').selectOption('SHEETS')
  await expect(dock.locator('output').first()).toContainText('2 页')
  const sheets = await download(dock.locator('button.primary'), 'atlas.html')
  expect((await readFile(sheets, 'utf8')).match(/<section aria-label=/g)).toHaveLength(2)
  await dismiss()
  await open(47)
  await dock.getByLabel('导入控制点').setInputFiles({
    name: 'pts.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('0,0,5,10\n3,4,8,14\n#1,2,20,20'),
  })
  await expect(dock.locator('textarea')).toHaveValue(/#1,2,20,20/)
  await dock.locator('button.primary').click()
  await expect(dock.locator('output')).toContainText('RMS 0')
  const csv = await download(dock.getByRole('button', { name: '下载残差 CSV' }), 'errors.csv')
  expect(await readFile(csv, 'utf8')).toContain('1,2,20,20,0,')
  await dismiss()
  await open(48)
  await dock.getByLabel('源图层').selectOption('SHEETS')
  await dock.locator('button.primary').click()
  await expect(dock.locator('output')).toContainText('坐标系')
  await dock.getByLabel('坐标系').selectOption('3857')
  const file = await download(dock.locator('button.primary'), 'plan.gpkg')
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    expect(db.prepare('PRAGMA integrity_check').get().integrity_check).toBe('ok')
    expect(db.prepare('SELECT count(*) AS n FROM features').get().n).toBe(2)
    expect(db.prepare('SELECT srs_id FROM gpkg_contents').get().srs_id).toBe(3857)
  } finally {
    db.close()
  }
})
