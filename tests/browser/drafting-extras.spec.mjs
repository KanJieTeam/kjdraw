import { test } from '@playwright/test'
import assert from 'node:assert/strict'
test('KJDrawWorkbench · apply all 22 drafting tools and undo edits', async ({ page }) => {
  test.setTimeout(120000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  page.setDefaultTimeout(12000)
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async () => {
    document.body.replaceChildren()
    const root = document.createElement('div')
    document.body.append(root)
    const { KJDrawWorkbench } = await import('/packages/kjdraw-sdk/src/workbench.js')

    window.host = new KJDrawWorkbench(root, { document: 'blank', locale: 'zh-CN' })
    await host.ready
    window.extra = (id) => host.openProfessionalTool(id)
  })
  const panel = page.locator('dialog.kj-extra[open]')
  await page.evaluate(async () => {
    await host.document.transact('Synthetic', (tx) => {
      tx.createEntity('LINE', { start: [0, 0], end: [12, 0], color: 5 }, { id: 'A' })
      tx.createEntity('LINE', { start: [12, 0], end: [12, 4] }, { id: 'B' })
      tx.createEntity('LINE', { start: [12, 4], end: [15, 4] }, { id: 'C' })
      for (const [id, center] of [
        ['a1', [0, 10]],
        ['a2', [10, 10]],
        ['a3', [5, 18]],
      ])
        tx.createEntity('CIRCLE', { center, radius: 1 }, { id })
    })
  })
  for (const [id, ids, pts] of [
    [12, ['A']],
    [13, ['B']],
    [14],
    [15],
    [16],
    [17, [], ['8,4']],
    [18, ['A', 'B', 'C']],
    [19, ['A'], ['0,0', '1,2', '12,0', '1,26']],
    [20, ['A', 'a1']],
    [21, ['A'], ['0,0', '1,2']],
    [22, ['A'], ['0,0']],
    [24, ['A', 'B']],
    [25, ['a1', 'a2']],
    [26, ['A', 'a1']],
    [27, [], ['0,0', '10,0']],
    [28, ['a1', 'a2', 'a3']],
    [29, ['a1', 'a2'], ['5,17']],
    [30, ['A'], ['13,2']],
    [31, [], ['0,0', '4,0', '2,2']],
    [32],
    [33],
    [34],
  ]) {
    const before = await page.evaluate(() => host.document.revision)
    await page.evaluate(
      async ([id, ids]) => {
        await host.execute('SELECT', {
          ids: ids ?? [],
          operation: ids?.length ? 'replace' : 'clear',
        })
        extra(id)
      },
      [id, ids],
    )
    for (const [i, point] of (pts ?? []).entries())
      await panel.locator('[name=p' + i + ']').fill(point)
    if (id === 14) await panel.getByText('仅交点').click()
    if (id === 19) await panel.locator('[name=scale]').check()
    if (id === 27) await panel.locator('aside select').selectOption('1')
    if (id === 20) await panel.locator('[name=split]').check()
    if (id === 32) {
      const r = await panel.locator('canvas').boundingBox()
      await page.mouse.move(r.x + 40, r.y + 40)
      await page.mouse.down()
      await page.mouse.move(r.x + 260, r.y + 72, { steps: 20 })
      await page.mouse.up()
    }
    assert.equal(
      await panel.locator('footer button').isEnabled(),
      true,
      String(id) + ' ' + (await panel.locator('output').innerText()),
    )
    assert.equal(await page.evaluate(() => host.document.revision), before)
    await panel.locator('footer button').click()
    await panel.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => host.document.revision), before + (id >= 18 ? 1 : 0))
    if (id === 12)
      assert.deepEqual(await page.evaluate(() => host.snapshot().selectedIds), ['A', 'B', 'C'])
    if (id === 13) assert.equal(await page.evaluate(() => host.snapshot().selectedIds.length), 5)
    if (id >= 14 && id <= 17) {
      const prefs = await page.evaluate(async () => {
        const { getDraftingSnaps } = await import('/packages/kjdraw-sdk/src/drafting-extras.js')
        return getDraftingSnaps(host.document)
      })
      if (id === 14) assert.deepEqual(Object.values(prefs.layers), [['intersection']])
      if (id === 15) assert.equal(prefs.distance, 10)
      if (id === 16) assert.equal(prefs.divisions, 3)
      if (id === 17) assert.deepEqual(prefs.origin, [8, 4])
    }
    if (id === 27)
      assert.ok(
        (await page.evaluate(() => host.document.listEntities().at(-1).payload.center[1])) > 0,
      )
    if (id >= 18) {
      assert.equal(await page.evaluate(() => host.document.validate().valid), true)
      await page.evaluate(async () => {
        await host.document.undo()
      })
      assert.equal(await page.evaluate(() => host.document.listEntities().length), 6)
    }
  }
  const beforeCancel = await page.evaluate(() => {
    extra(34)
    return host.document.revision
  })
  await panel.locator('header button').click()
  await panel.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => host.document.revision), beforeCancel)
  // Re-enable inherited nearest snaps on layer 0, then exercise the host canvas and command box.
  await page.evaluate(() => {
    extra(14)
  })
  await panel.getByText('继承', { exact: true }).click()
  await panel.locator('footer button').click()
  await panel.waitFor({ state: 'detached' })
  const targets = await page.evaluate(() => {
    host.setTool('line')
    host.renderer.resize()
    Object.assign(host.renderer.camera, { centerX: 6, centerY: 0, scale: 24 })
    host.renderer.render()
    const rect = host.renderer.canvas.getBoundingClientRect()
    return [4.12, 9.88].map((x) => {
      const p = host.renderer.worldToScreen([x, 0.1])
      return [rect.left + p[0], rect.top + p[1]]
    })
  })
  for (const [x, y] of targets) await page.mouse.click(x, y)
  await page.waitForFunction(() => host.document.listEntities().length === 7)
  const line = await page.evaluate(() => host.document.listEntities().at(-1).payload)
  assert.deepEqual(line.start, [4, 0, 0])
  assert.deepEqual(line.end, [10, 0, 0])
  for (const point of ['@1,1', '@2,2']) {
    await page.locator('[data-command]').fill(point)
    await page.locator('[data-action=run-command]').click()
  }
  await page.waitForFunction(() => host.document.listEntities().length === 8)
  const relative = await page.evaluate(() => host.document.listEntities().at(-1).payload)
  assert.deepEqual(relative.start, [9, 5, 0])
  assert.deepEqual(relative.end, [10, 6, 0])
  assert.deepEqual(errors, [])
  await page.evaluate(() => host.dispose())
})
