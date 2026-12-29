import { test, expect } from '@playwright/test'

async function setup(page, locale = 'en') {
  await page.goto('/packages/kjdraw-sdk/src/version.js')
  await page.evaluate(async locale => {
    const { mountKJDrawWorkbench } = await import('/packages/kjdraw-sdk/src/workbench.js')
    const host = document.createElement('div')
    host.style.cssText = 'width:100%;height:650px'
    document.body.replaceChildren(host)
    const editor = window.editor = mountKJDrawWorkbench(host, {
      document: 'blank', locale, showLayers: false, showInspector: false,
    })
    await editor.ready
    const previous = window.previous = editor.document
    await previous.transact('Keep this drawing', tx => tx.createEntity('CIRCLE', { center: [0, 0, 0], radius: 3 }))
    const rows = ['0\nSECTION\n2\nENTITIES\n']
    for (let i = 0; i < 18000; i++) {
      const x = i % 180, y = Math.floor(i / 180)
      rows.push(`0\nLINE\n5\n${(256 + i).toString(16)}\n100\nAcDbEntity\n8\n0\n100\nAcDbLine\n10\n${x}\n20\n${y}\n11\n${x + 0.5}\n21\n${y + 0.5}\n`)
    }
    rows.push('0\nENDSEC\n0\nEOF\n')
    window.file = new File([rows.join('')], 'layout.dxf')
    if (window.file.size < 1024 ** 2) throw new Error('Expected Worker import')
  }, locale)
}

test('file picker distinguishes a sampled DXF preview, record import and indexing', async ({ page }) => {
  await setup(page)
  const state = await page.evaluate(async () => {
    const { editor, file, previous } = window
    const stages = {}
    let preview = false
    const observer = new MutationObserver(() => {
      const panel = editor.root.querySelector('[data-open-stage]')
      if (!panel) return
      stages[panel.dataset.openStage] = panel.querySelector('[role=status]').textContent
      const canvas = editor.root.querySelector('[data-dxf-preview]')
      if (canvas && !preview) {
        const label = panel.querySelector('small')
        preview = label.getBoundingClientRect().width > 0 && label.textContent === 'Sample preview' &&
          editor.document === previous && previous.listEntities().length === 1
      }
    })
    observer.observe(editor.root, { subtree: true, attributes: true, attributeFilter: ['data-open-stage', 'data-dxf-preview'] })
    const attached = new Promise(resolve => editor.root.addEventListener('kjdraw:document', () => resolve(), { once: true }))
    const input = editor.root.querySelector('[data-file]')
    const transfer = new DataTransfer()
    transfer.items.add(file)
    input.files = transfer.files
    input.dispatchEvent(new Event('change'))
    await attached
    observer.disconnect()
    return { stages, preview, entities: editor.document.listEntities().length }
  })
  expect(state.entities).toBe(18000)
  expect(state.preview).toBe(true)
  expect(state.stages.import).toMatch(/Building drawing · [\d,]+ \/ 18,000 entities/)
  expect(state.stages.finalize).toBe('Finalizing drawing')
  expect(state.stages.index).toBe('Building spatial index')
  expect(Object.values(state.stages).join(' ')).not.toContain('%')
  await expect(page.locator('[data-message]')).toContainText('layout.dxf')
  await expect(page.locator('[data-open-stage], [data-dxf-preview]')).toHaveCount(0)
})

test('cancel at spatial indexing keeps the existing drawing and restores its commands', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await setup(page, 'zh-CN')
  const result = await page.evaluate(async () => {
    const { editor, previous, file } = window
    let stage, content, error, active, total
    const observer = new MutationObserver(() => {
      const panel = editor.root.querySelector('[data-open-stage="index"]')
      if (!panel) return
      observer.disconnect()
      stage = panel.querySelector('[role=status]').textContent
      const button = panel.querySelector('[data-cancel-open]')
      content = button.textContent
      const { left, width, top, height } = button.getBoundingClientRect()
      active = editor.root.getRootNode().elementFromPoint(left + width / 2, top + height / 2) === button
      button.click()
    })
    observer.observe(editor.root, { subtree: true, attributes: true, attributeFilter: ['data-open-stage'] })
    try {
      await editor.open(file, { onProgress: progress => {
        if (progress.phase === 'import') total = progress.completed
      } })
    } catch (reason) { error = reason.name }
    observer.disconnect()
    return { stage, content, error, active, total, current: editor.document === previous,
      original: previous.listEntities().map(entity => entity.type), rev: previous.revision }
  })
  expect(result).toEqual({
    stage: '正在建立空间索引', content: '取消', error: 'AbortError', active: true, total: 18000,
    current: true, original: ['CIRCLE'], rev: 1,
  })
  await expect(page.locator('[data-open-stage], [data-dxf-preview]')).toHaveCount(0)
  await expect(page.locator('[data-command]')).toBeVisible()
  await expect(page.locator('[data-message]')).toHaveText('已取消打开')
})

test('an aborted preview cannot clear a newer open status', async ({ page }) => {
  await setup(page)
  const result = await page.evaluate(async () => {
    const { editor, file } = window
    let replacement, error, visible
    try {
      await editor.open(file, { onDxfPreview: () => {
        replacement = editor.open(file, { onProgress: progress => {
          if (progress.phase === 'import') visible = editor.root.querySelectorAll('[data-open-stage]').length
        } })
      } })
    } catch (reason) { error = reason.name }
    const drawing = await replacement
    return { error, visible, active: editor.document === drawing }
  })
  expect(result).toEqual({ error: 'AbortError', visible: 1, active: true })
  await expect(page.locator('[data-open-stage], [data-dxf-preview]')).toHaveCount(0)
  await expect(page.locator('[data-message]')).toContainText('layout.dxf')
})

test('a host progress failure clears the DXF status and leaves the old drawing active', async ({ page }) => {
  await setup(page)
  const result = await page.evaluate(async () => {
    const { editor, file, previous } = window
    let failed = false
    try {
      await editor.open(file.slice(), { onProgress: progress => {
        if (progress.phase === 'import') throw new Error('Host progress failed')
      } })
    } catch (reason) { failed = reason.cause?.message === 'Host progress failed' }
    return { failed, current: editor.document === previous, count: previous.listEntities().length }
  })
  expect(result).toEqual({ failed: true, current: true, count: 1 })
  await expect(page.locator('[data-message]')).toHaveText('Could not open drawing')
  await expect(page.locator('[data-open-stage], [data-dxf-preview]')).toHaveCount(0)
  await expect(page.locator('[data-command]')).toBeVisible()
})
