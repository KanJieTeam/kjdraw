import { test, expect } from '@playwright/test'

test('queued plan edits recheck the drawing, panel and edit permissions when the transaction begins', async ({
  page,
}) => {
  test.setTimeout(120000)
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async () => {
    const { createKJDrawSDK, createKJDrawEditor } =
      await import('/packages/kjdraw-sdk/src/index.js')
    const sdk = createKJDrawSDK(),
      original = sdk.createDocument(),
      other = sdk.createDocument()
    for (const doc of [original, other])
      await doc.transact('Synthetic fixture', (tx) => {
        tx.createEntity('CIRCLE', { center: [5, 5], radius: 1 }, { id: 'a' })
        tx.createEntity('CIRCLE', { center: [12, 5], radius: 2 }, { id: 'b' })
      })
    const host = document.createElement('div')
    host.style.height = '660px'
    document.body.replaceChildren(host)
    const editor = createKJDrawEditor(host, { sdk, document: original })
    await editor.ready
    const snapshot = () =>
      JSON.stringify([
        original.serialize(),
        original.exportHistory(),
        other.serialize(),
        other.exportHistory(),
      ])
    window.guardCase = { editor, original, other, snapshot, before: snapshot() }
  })
  const panel = page.locator('.kj-plan[open]')
  const control = (name) => panel.locator('[data-plan="' + name + '"]')
  for (const op of [40, 42, 44])
    for (const mode of ['readonly', 'swap', 'close', 'swap-back']) {
      await page.evaluate(async (op) => {
        const { editor, original } = window.guardCase
        editor.setOptions({ readonly: false })
        if (editor.document !== original) await editor.setDocument(original)
        editor.workbench.openProfessionalTool(op)
      }, op)
      if (op === 40) await control('points').fill('0,0\n4,0\n4,3\n0,3')
      if (op === 42) {
        await control('kind').selectOption('equalRadius')
        await control('add').click()
      }
      await control('preview').click()
      await expect(control('apply')).toBeEnabled()
      await page.evaluate(async () => {
        // Keep an unrelated transaction ahead of the approved edit. Its cancellation
        // preserves the revision, so a revision-only check would miss the transition.
        const c = window.guardCase
        const held = new Promise((resolve) => {
          c.release = resolve
        })
        let started
        const entered = new Promise((resolve) => {
          started = resolve
        })
        c.pending = c.original
          .transact('Hold', async () => {
            started()
            await held
            throw Error('Canceled')
          })
          .catch(() => {})
        await entered
      })
      await control('apply').click()
      if (mode === 'close') await control('close').click()
      const unchanged = await page.evaluate(async (mode) => {
        const c = window.guardCase
        if (mode === 'readonly') c.editor.setOptions({ readonly: true })
        if (mode === 'swap' || mode === 'swap-back') await c.editor.setDocument(c.other)
        if (mode === 'swap-back') await c.editor.setDocument(c.original)
        c.release()
        await c.pending
        await c.original
          .transact('Wait for queue', () => {
            throw Error('No changes')
          })
          .catch(() => {})
        return c.before === c.snapshot()
      }, mode)
      expect(unchanged, 'operation ' + op + ' / ' + mode).toBe(true)
      if (mode !== 'close') await control('close').click()
      await expect(panel).toHaveCount(0)
    }
})
