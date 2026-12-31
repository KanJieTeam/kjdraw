import { test, expect } from '@playwright/test'

async function setup(page, operation, readonly = false) {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(
    async ({ operation, readonly }) => {
      const { createKJDrawSDK, createKJDrawEditor } =
        await import('/packages/kjdraw-sdk/src/index.js')
      window.planIssues = []
      document.addEventListener('securitypolicyviolation', (e) =>
        window.planIssues.push(e.violatedDirective),
      )
      const sdk = createKJDrawSDK(),
        doc = sdk.createDocument({ units: 'millimeter' })
      await doc.transact('Synthetic parcels', (tx) => {
        const layerId = tx.upsertTableRecord('layers', { name: 'Survey', payload: {} }).id
        for (const [id, x] of [
          ['a', 0],
          ['b', 10],
        ]) {
          tx.createEntity(
            'LWPOLYLINE',
            {
              vertices: [
                [x, 0],
                [x + 10, 0],
                [x + 10, 10],
                [x, 10],
              ],
              closed: true,
            },
            { id },
          )
        }
        tx.createEntity('LINE', { start: [0, 0], end: [0, -3] }, { id: 'tail' })
        tx.createEntity('POINT', { position: [4, 4], layerId }, { id: 'survey' })
        for (const [id, x, radius] of [
          ['r', 2, 1],
          ['s', 14, 3],
        ])
          tx.createEntity('CIRCLE', { center: [x, 6], radius }, { id })
      })
      const outer = document.createElement('div')
      document.body.replaceChildren(outer)
      const host = document.createElement('div')
      outer.attachShadow({ mode: 'open' }).append(host)
      host.style.height = '680px'
      const editor = (window.planEditor = createKJDrawEditor(host, {
        sdk,
        document: doc,
        locale: 'zh-CN',
        theme: 'dark',
        readonly,
      }))
      await editor.ready
      await editor.setSelection(['r', 's'])
      await editor.workbench.openProfessionalTool(operation)
    },
    { operation, readonly },
  )
}
const panel = (page) => page.locator('.kj-plan[open]')
const field = (page, key) => panel(page).locator('[data-plan="' + key + '"]')
const status = (page) => panel(page).locator('output')
const click = (page, key) => field(page, key).click()
const choose = (page, key, v) => field(page, key).selectOption(v)
const fill = (page, key, v) => field(page, key).fill(v)
const check = async (page) => {
  await click(page, 'preview')
  await expect(field(page, 'apply')).toBeEnabled()
}
const apply = async (page) => {
  await click(page, 'apply')
  await expect(panel(page)).toHaveCount(0)
}
const row = (page, id) =>
  page.evaluate((id) => window.planEditor.document.getObject(id).payload, id)
const count = (page) => page.evaluate(() => window.planEditor.document.listEntities().length)

test('35–38 · inspect network, coverage and point rules, then move two faces and undo', async ({
  page,
}) => {
  await setup(page, 35)
  await click(page, 'preview')
  await expect(status(page)).toContainText('悬端')
  await choose(page, 'operation', '36')
  await click(page, 'preview')
  await expect(status(page)).toContainText('问题数 0')
  await choose(page, 'operation', '37')
  await click(page, 'preview')
  await expect(status(page)).toContainText('点数异常')
  await choose(page, 'operation', '38')
  await choose(page, 'id', 'a')
  await fill(page, 'edge', '2')
  await check(page)
  expect((await row(page, 'a')).vertices[1].point[0]).toBe(10)
  await fill(page, 'dx', '2')
  await expect(field(page, 'apply')).toBeDisabled()
  await check(page)
  await apply(page)
  expect((await row(page, 'b')).vertices[0].point[0]).toBe(12)
  await page.evaluate(() => window.planEditor.document.undo())
  expect((await row(page, 'b')).vertices[0].point[0]).toBe(10)
  expect(await page.evaluate(() => window.planIssues)).toEqual([])
})

test('39–40 · click a trace, switch path, inspect subtraction and commit only the clipped sketch', async ({
  page,
}) => {
  await setup(page, 39)
  const canvas = panel(page).locator('canvas')
  await canvas.click({ position: { x: 40, y: 40 } })
  await expect(field(page, 'points')).not.toHaveValue('')
  await fill(page, 'points', '0,0\n20,0')
  await check(page)
  await expect(field(page, 'route').locator('option')).not.toHaveCount(1)
  await choose(page, 'route', '1')
  await expect(field(page, 'apply')).toBeEnabled()
  await choose(page, 'operation', '40')
  await fill(page, 'points', '-5,2\n5,2\n5,7\n-5,7')
  await check(page)
  expect(await count(page)).toBe(6)
  await apply(page)
  expect(await count(page)).toBe(7)
  const x = await page.evaluate(() =>
    window.planEditor.document
      .listEntities()
      .at(-1)
      .payload.vertices.map((v) => v.point[0]),
  )
  expect(Math.max(...x)).toBe(0)
})

test('41–43 · constraint group, conflict diagnostics, removal, approval and reverse update', async ({
  page,
}) => {
  await setup(page, 41)
  await choose(page, 'operation', '42')
  await choose(page, 'kind', 'equalRadius')
  await choose(page, 'ref0', 'r')
  await choose(page, 'ref1', 's')
  await click(page, 'add')
  await choose(page, 'kind', 'radius')
  for (const n of ['2', '5']) {
    await choose(page, 'ref0', 'r')
    await fill(page, 'value', n)
    await click(page, 'add')
  }
  await choose(page, 'operation', '43')
  await click(page, 'preview')
  await expect(status(page)).toContainText('冲突')
  await expect(field(page, 'apply')).toBeDisabled()
  await field(page, 'remove').last().click()
  await field(page, 'remove').last().click()
  await check(page)
  await apply(page)
  expect((await row(page, 's')).radius).toBeCloseTo(2, 7)
  await page.evaluate(() =>
    window.planEditor.document.transact('Change', (tx) =>
      tx.updateObject('s', { payload: { radius: 4 } }),
    ),
  )
  expect((await row(page, 'r')).radius).toBeCloseTo(4, 7)
})

test('44 · array preview is isolated and editable after reopen', async ({ page }) => {
  await setup(page, 44)
  await choose(page, 'source', 'r')
  await check(page)
  expect(await count(page)).toBe(6)
  await apply(page)
  expect(await count(page)).toBe(11)
  await page.evaluate(() => window.planEditor.workbench.openProfessionalTool(44))
  await choose(page, 'array', 'A1')
  await choose(page, 'arrayKind', 'polar')
  await fill(page, 'count', '4')
  await check(page)
  await apply(page)
  expect(await count(page)).toBe(9)
})

test('read-only mode cannot approve a valid preview', async ({ page }) => {
  await setup(page, 40, true)
  await fill(page, 'points', '-5,2\n5,2\n5,7\n-5,7')
  await click(page, 'preview')
  await expect(status(page)).toContainText('图元 1')
  await expect(field(page, 'apply')).toBeDisabled()
})
