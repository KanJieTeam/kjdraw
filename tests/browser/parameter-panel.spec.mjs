import { test, expect } from '@playwright/test'

async function launch(page, { readonly = false, bound = true, locale = 'zh-CN' } = {}) {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(
    async ({ readonly, bound, locale }) => {
      const { createKJDrawSDK, createKJDrawEditor, createDesignRelations, dimensionDriveDefinition } =
        await import('/packages/kjdraw-sdk/src/index.js')
      window.violations = []
      document.addEventListener('securitypolicyviolation', (e) => window.violations.push(e.violatedDirective))
      const sdk = createKJDrawSDK(),
        doc = sdk.createDocument({ units: 'millimeter' })
      await doc.transact('Concentric rings', (tx) => {
        for (const [id, radius] of [
          ['a', 20],
          ['b', 14],
        ])
          tx.createEntity('CIRCLE', { center: [90, 55, 0], radius }, { id })
      })
      if (bound)
        await doc.transact('Bind', (tx) =>
          createDesignRelations(
            doc,
            tx,
            'Rings',
            dimensionDriveDefinition(doc, { driverId: 'a', dependents: [{ id: 'b', relationship: 'concentric' }] }),
          ),
        )
      const outer = document.createElement('div')
      document.body.replaceChildren(outer)
      const host = document.createElement('div')
      outer.attachShadow({ mode: 'open' }).append(host)
      host.style.height = '560px'
      const editor = (window.ed = createKJDrawEditor(host, {
        sdk,
        document: doc,
        locale,
        theme: locale === 'en' ? 'dark' : 'light',
        readonly,
      }))
      await editor.ready
      await editor.setSelection(['a', 'b'])
      editor.workbench.openParameters()
    },
    { readonly, bound, locale },
  )
}
const panel = (page) => page.locator('.kj-params[open]')
const action = (page, key) => panel(page).locator('[data-param="' + key + '"]')
const radii = (page) => page.evaluate(() => ['a', 'b'].map((id) => window.ed.document.getObject(id).payload.radius))

test('preview stays isolated, edits invalidate it, approve once then undo', async ({ page }) => {
  await launch(page)
  const input = panel(page).locator('input')
  await input.fill('27')
  await action(page, 'preview').click()
  await expect(panel(page).locator('svg path')).toHaveCount(4)
  expect(await page.evaluate(() => window.violations)).toEqual([])
  await expect(panel(page)).toHaveCSS('padding-top', '22px')
  expect(await radii(page)).toEqual([20, 14])
  await input.fill('30')
  await expect(action(page, 'apply')).toBeDisabled()
  await action(page, 'preview').click()
  await action(page, 'apply').click()
  await expect(panel(page)).toHaveCount(0)
  expect(await radii(page)).toEqual([30, 24])
  await page.evaluate(() => window.ed.document.undo())
  expect(await radii(page)).toEqual([20, 14])
  await page.evaluate(() => window.ed.document.redo())
  expect(await radii(page)).toEqual([30, 24])
})

test('prevent stale approvals and invalid previews', async ({ page }) => {
  await launch(page)
  const input = panel(page).locator('input')
  await input.fill('2')
  await action(page, 'preview').click()
  await expect(action(page, 'apply')).toBeDisabled()
  await input.fill('26')
  await action(page, 'preview').click()
  await page.evaluate(async () => {
    await window.ed.document.transact('Other edit', (tx) => {
      tx.createEntity('POINT', { position: [1, 2, 0] })
    })
  })
  await action(page, 'apply').click()
  await expect(panel(page).locator('output')).toContainText('图纸已变化')
  expect(await radii(page)).toEqual([20, 14])
})
test('bind selected circles in narrow dark host', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 720 })
  await launch(page, { bound: false, locale: 'en' })
  await panel(page).locator('.kp-fields select').last().selectOption('concentric')
  expect(await panel(page).evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true)
  await action(page, 'apply').click()
  await expect(panel(page)).toHaveCount(0)
  await page.locator('[data-action=parameters]').click()
  await expect(panel(page).locator('input[name=radius]')).toHaveValue('20')
})
test('read only workbench keeps parameter editing disabled', async ({ page }) => {
  await launch(page, { readonly: true })
  await expect(panel(page).locator('input')).not.toBeEditable()
  await expect(action(page, 'unlink')).toBeHidden()
  await expect(action(page, 'preview')).toBeHidden()
  await expect(action(page, 'apply')).toBeHidden()
})

test('pavilion drives the roof, section and dimensions in one undoable edit', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/examples/parameter-drive/index.html?lang=zh-CN')
  const readout = page.locator('#readout')
  await expect(readout).toHaveText('天窗直径 12 m · 单侧水平投影 26 m')
  await expect(page.locator('#undo')).toBeDisabled()
  await page.locator('#edit').click()
  await panel(page).locator('input[name=diameter]').fill('40')
  await action(page, 'preview').click()
  await expect(action(page, 'apply')).toBeEnabled()
  await expect(panel(page).locator('svg path')).toHaveCount(118)
  await expect(readout).toContainText('直径 12 m')
  await action(page, 'apply').click()
  await expect(readout).toHaveText('天窗直径 40 m · 单侧水平投影 12 m')
  await page.locator('#undo').click()
  await expect(readout).toHaveText('天窗直径 12 m · 单侧水平投影 26 m')
  await page.locator('#redo').click()
  await expect(readout).toHaveText('天窗直径 40 m · 单侧水平投影 12 m')
  expect(errors).toEqual([])
})

test('survey coordinates keep millimetre details and real bulged edges in a detached preview', async ({ page }) => {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async () => {
    const { KJDocument, createDesignRelations, openParameterPanel } = await import('/packages/kjdraw-sdk/src/index.js')
    const doc = KJDocument.create({ units: 'millimeter' })
    const x = 500000000,
      y = 3690000000
    await doc.transact('Poly', (tx) =>
      tx.createEntity(
        'LWPOLYLINE',
        { closed: true, vertices: [{ point: [x, y, 0], bulge: 1 }, [x + 4, y, 0], [x + 4, y + 4, 0], [x, y + 4, 0]] },
        { id: 'edge' },
      ),
    )
    await doc.transact('Width', (tx) =>
      createDesignRelations(doc, tx, 'Slot', {
        parameters: [{ name: 'width', value: 4, min: 1, max: 12 }],
        derived: [],
        requirements: [],
        bindings: [1, 2].map((i) => ({
          entityId: 'edge',
          path: 'vertices.' + i + '.0',
          expression: { constant: x, terms: [{ parameter: 'width', coefficient: 1 }] },
        })),
      }),
    )
    openParameterPanel({
      root: document.body,
      getDocument: () => doc,
      apply: async () => {
        throw new Error('Do not apply in this test')
      },
    })
  })
  await panel(page).locator('input').fill('6')
  await action(page, 'preview').click()
  await expect(action(page, 'apply')).toBeEnabled()
  const paths = await panel(page)
    .locator('svg path')
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('d')))
  expect(paths).toEqual(['M0 4A2 2 0 0 0 4 4L4 0L0 0L0 4Z', 'M0 4A3 3 0 0 0 6 4L6 0L0 0L0 4Z'])
})

test('unlink requires confirmation and undo restores the relation without changing the circles', async ({ page }) => {
  await launch(page)
  const count = () =>
    page.evaluate(() => window.ed.document.listObjects({ kind: 'custom', type: 'DESIGN_RELATIONS' }).length)
  await action(page, 'unlink').click()
  expect(await count()).toBe(1)
  await action(page, 'close').click()
  expect(await count()).toBe(1)
  await page.evaluate(() => {
    window.ed.workbench.openParameters()
  })
  await action(page, 'unlink').click()
  await expect(action(page, 'apply')).toHaveText('确认解除')
  await action(page, 'apply').click()
  await expect(panel(page)).toHaveCount(0)
  expect(await count()).toBe(0)
  expect(await radii(page)).toEqual([20, 14])
  await page.evaluate(() => window.ed.undo())
  expect(await count()).toBe(1)
  expect(await radii(page)).toEqual([20, 14])
})
