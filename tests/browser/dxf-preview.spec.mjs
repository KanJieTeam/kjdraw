import { test, expect } from '@playwright/test'

async function prepareDrawing(page, playground = false) {
  await page.goto(playground ? '/' : '/packages/kjdraw-sdk/src/version.js')
  if (playground) await expect(page.locator('.workbench')).toHaveAttribute('data-demo-state', 'ready')
  await page.evaluate(async playground => {
    if (!playground) {
      const { mountKJDrawWorkbench } = await import('/packages/kjdraw-sdk/src/workbench.js')
      const host = document.createElement('div')
      host.style.cssText = 'width:1024px;height:700px'
      document.body.replaceChildren(host)
      window.editor = mountKJDrawWorkbench(host, { document: 'blank', theme: 'light' })
      await window.editor.ready
    }
    const lines = ['0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1032\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n']
    for (let i = 0; i < 16000; i++) {
      const x = i % 160, y = Math.floor(i / 160)
      lines.push(`0\nLINE\n5\n${(i + 256).toString(16)}\n100\nAcDbEntity\n8\n0\n100\nAcDbLine\n10\n${x}\n20\n${y}\n11\n${x + 0.5}\n21\n${y + 0.5}\n`)
    }
    lines.push('0\nENDSEC\n0\nEOF\n')
    window.drawingFile = new File([lines.join('')], 'preview.dxf')
    if (window.drawingFile.size <= 1024 ** 2) throw Error('Expected automatic Worker path')
  }, playground)
}

test('large DXF paints a read-only preview before replacing the active drawing', async ({ page }) => {
  const workers = []
  page.on('worker', worker => workers.push(worker.url()))
  await prepareDrawing(page)
  const result = await page.evaluate(async () => {
    const { editor, drawingFile } = window
    const original = editor.document
    let batches = 0, painted = false, oldDocument = true
    const observer = new MutationObserver(() => {
      const canvas = editor.root.querySelector('[data-dxf-preview]')
      if (!canvas || painted) return
      oldDocument = editor.document === original && !original.listEntities().length
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      painted = pixels.some((value, index) => index % 4 === 0 && value !== pixels[0])
    })
    observer.observe(editor.root, { subtree: true, attributes: true, attributeFilter: ['data-dxf-preview'] })
    const drawing = await editor.open(drawingFile, {
      fileName: drawingFile.name,
      onDxfPreview: segments => {
        if (!(segments instanceof Float64Array) || segments.length % 4) throw Error('Invalid preview geometry')
        batches++
      },
    })
    observer.disconnect()
    return { batches, oldDocument, painted, active: drawing === editor.document, entities: drawing.listEntities().length }
  })
  expect(workers.some(url => url.endsWith('/dxf-reader.worker.js'))).toBe(true)
  expect(result.batches).toBeGreaterThan(1)
  expect(result).toMatchObject({ oldDocument: true, painted: true, active: true, entities: 16000 })
  await expect(page.locator('[data-dxf-preview]')).toHaveCount(0)
})

test('superseding an open and disposing a workbench abort pending DXF imports', async ({ page }) => {
  await prepareDrawing(page)
  const result = await page.evaluate(async () => {
    const { editor, drawingFile } = window
    const original = editor.document
    let replacement
    const errorName = async onDxfPreview => {
      try { await editor.open(drawingFile, { format: 'DXF', onDxfPreview }); return 'resolved' }
      catch (error) { return error.name }
    }
    const stale = await errorName(() => {
      replacement = editor.open('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n', { format: 'DXF' })
    })
    const active = await replacement
    const replaced = active !== original && active === editor.document && active.listEntities().length === 0
    const disposed = await errorName(() => editor.dispose())
    return { stale, replaced, disposed }
  })
  expect(result).toEqual({ stale: 'AbortError', replaced: true, disposed: 'AbortError' })
  await expect(page.locator('[data-dxf-preview]')).toHaveCount(0)
})

test('Escape in the playground clears the preview and keeps the previous project', async ({ page }) => {
  await prepareDrawing(page, true)
  const previous = await page.locator('#top-file-name').innerText()
  await page.evaluate(() => {
    const input = document.getElementById('file-input')
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[data-dxf-preview]')) return
      observer.disconnect()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    observer.observe(document.getElementById('drop-zone'), { subtree: true, attributes: true, attributeFilter: ['data-dxf-preview'] })
    const transfer = new DataTransfer()
    transfer.items.add(window.drawingFile)
    input.files = transfer.files
    input.dispatchEvent(new Event('change'))
  })
  await expect(page.locator('#status')).toHaveText(/Open cancelled|已取消打开/)
  await expect(page.locator('#top-file-name')).toHaveText(previous)
  await expect(page.locator('#file-open-error')).toBeHidden()
  await expect(page.locator('[data-dxf-preview]')).toHaveCount(0)
})
