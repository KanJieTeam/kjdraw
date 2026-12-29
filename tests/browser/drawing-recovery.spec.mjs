import { test, expect } from '@playwright/test'

test('local autosave survives reload, downloads an editable KJD and needs consent to discard', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/examples/components/?lang=en')
  const panel = page.locator('#recovery')
  await panel.getByRole('button', { name: 'Enable autosave' }).click()
  await expect(panel.getByText('Saved in this browser')).toBeVisible()
  const read = () => page.evaluate(async () => {
    const { readDrawingRecovery } = await import('/packages/kjdraw-sdk/src/index.js')
    const copy = await readDrawingRecovery('kjdraw-component-demo-flange-v1')
    return copy && { revision: copy.drawing.revision, pitch: !!copy.drawing.getObject('pitch-circle') }
  })
  const before = await read()
  await page.locator('#pitch').click()
  await expect.poll(read).toEqual({ revision: before.revision + 1, pitch: !before.pitch })
  await page.reload()
  await expect(panel.getByText('A saved copy is available.')).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Enable autosave' })).toBeDisabled()
  const result = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'Download copy' }).click()
  const download = await result
  expect(download.suggestedFilename()).toBe('recovered-' + (before.revision + 1) + '.kjd')
  const parts = []
  for await (const part of await download.createReadStream()) parts.push(part)
  const { KJDocument } = await import('../../packages/kjdraw-sdk/src/document.js')
  expect(!!KJDocument.open(Buffer.concat(parts).toString()).getObject('pitch-circle')).toBe(!before.pitch)
  page.once('dialog', d => d.dismiss())
  await panel.getByRole('button', { name: 'Delete copy' }).click()
  expect(await read()).toBeTruthy()
  page.once('dialog', d => d.accept())
  await panel.getByRole('button', { name: 'Delete copy' }).click()
  await expect.poll(read).toBeNull()
  expect(errors).toEqual([])
})

test('recovery handles undo, redo, stale tabs, disposal, and corrupt storage', async ({ page }) => {
  await page.goto('/examples/components/?lang=en')
  const result = await page.evaluate(async () => {
    const { createDrawingRecovery, readDrawingRecovery, discardDrawingRecovery, KJDocument } =
      await import('/packages/kjdraw-sdk/src/index.js')
    const drawing = KJDocument.create()
    const key = 'account/one'
    const a = createDrawingRecovery(drawing, { key, delayMs: 0 })
    const b = createDrawingRecovery(drawing, { key, delayMs: 60000 })
    await drawing.transact('draw', tx => tx.createEntity('CIRCLE', { center: [1,2], radius: 3 }))
    await a.flush()
    const first = await readDrawingRecovery(key)
    const other = createDrawingRecovery(KJDocument.create(), { key, resumeToken: first.token })
    const wrongFile = await other.flush().then(() => false, () => other.state)
    other.dispose()
    const conflict = await b.flush().then(() => false, () => b.state)
    b.dispose()
    await drawing.undo()
    await a.flush()
    const undone = await readDrawingRecovery(key)
    const refused = await discardDrawingRecovery(key, first.token).then(() => false, () => true)
    await drawing.redo()
    await a.flush()
    const last = await readDrawingRecovery(key)
    a.dispose()
    await drawing.undo()
    const disposed = await a.flush().then(() => false, () => true)
    const redoCount = last.drawing.listEntities().length
    const resumed = createDrawingRecovery(last.drawing, { key, resumeToken: last.token })
    await last.drawing.transact('edit', tx => tx.createEntity('LINE', { start: [0,0], end: [2,2] }))
    await resumed.flush()
    resumed.dispose()
    const final = await readDrawingRecovery(key)
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('kjdraw-drawing-recovery-v1')
      open.onsuccess = () => {
        const tx = open.result.transaction('drafts', 'readwrite')
        tx.objectStore('drafts').put({ data: new Uint8Array([1]), token: final.token }, key)
        tx.oncomplete = () => { open.result.close(); resolve() }
        tx.onabort = reject
      }
    })
    const corrupt = await readDrawingRecovery(key).then(() => false, () => true)
    return { sizes: [first, undone, last, final].map(x => x.drawing.listEntities().length),
      conflict, wrongFile, redoCount, refused, disposed, corrupt }
  })
  expect(result).toEqual({ sizes: [1, 0, 2, 2], conflict: 'conflict', wrongFile: 'conflict', redoCount: 1, refused: true, disposed: true, corrupt: true })
})

test('embedded file tools retain pending input across language and theme switches', async ({ page }) => {
  await page.goto('/examples/components/?lang=en')
  await expect(page.locator('#pitch')).toBeEnabled()
  await page.locator('.file-tools summary').click()
  await page.getByLabel('Replacement', { exact: true }).fill('A-204')
  await page.locator('#theme').click()
  await page.locator('#language').click()
  await expect(page.getByLabel('新文字', { exact: true })).toHaveValue('A-204')
  await expect(page.locator('#recovery')).toContainText('本机恢复')
})

test('disposing before a write aborts flush and equal content cannot reuse a deleted token', async ({ page }) => {
  await page.goto('/examples/components/?lang=en')
  const result = await page.evaluate(async () => {
    const { KJDocument, createDrawingRecovery, readDrawingRecovery, discardDrawingRecovery } =
      await import('/packages/kjdraw-sdk/src/index.js')
    const key = 'lifecycle'
    const drawing = KJDocument.create()
    const immediate = createDrawingRecovery(drawing, { key })
    const pending = immediate.flush()
    immediate.dispose()
    const midway = createDrawingRecovery(drawing, { key, onStatus(state) { if (state === 'saving') midway.dispose() } })
    const fail = promise => promise.then(() => 'unexpected', error => error.name)
    const errors = await Promise.all([fail(pending), fail(midway.flush())])
    const absent = await readDrawingRecovery(key)
    async function save() {
      const writer = createDrawingRecovery(drawing, { key })
      await writer.flush()
      writer.dispose()
      return readDrawingRecovery(key)
    }
    const a = await save()
    await discardDrawingRecovery(key, a.token)
    const b = await save()
    const stale = await fail(discardDrawingRecovery(key, a.token))
    return { errors, absent, stale, distinct: a.token !== b.token }
  })
  expect(result).toEqual({ errors: ['AbortError', 'AbortError'], absent: null, stale: 'InvalidStateError', distinct: true })
})
