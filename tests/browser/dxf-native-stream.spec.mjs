import { test, expect } from '@playwright/test'

test('DXF Worker streams straight into native staging, cancels cleanly, then edits and reopens', async ({ page }) => {
  await page.goto('/packages/kjdraw-sdk/src/version.js')
  const result = await page.evaluate(async () => {
    const { createKJDrawSDK, createKJCoreDocumentAuthority, KJDocument } = await import('/packages/kjdraw-sdk/src/index.js')
    const { instance } = await WebAssembly.instantiateStreaming(fetch('/web/public/kjcore/kjcore.wasm'))
    const wasm = instance.exports
    let phase = 'append', signal, rolledBack = 0, closed = 0, streamed = 0, deltas = 0
    const forbidden = () => { throw Error('Unexpected whole document or second import') }
    const native = createKJCoreDocumentAuthority({
      ...wasm,
      kjcore_document_open_kjd: forbidden,
      kjcore_document_serialize_kjd: forbidden,
      kjcore_document_commit_kjd: forbidden,
      kjcore_document_import_append(...args) {
        const status = wasm.kjcore_document_import_append(...args)
        if (phase === 'append') signal.abort()
        return status
      },
      kjcore_document_import_abort(...args) {
        rolledBack++
        return wasm.kjcore_document_import_abort(...args)
      },
      kjcore_document_export_page(...args) {
        const status = wasm.kjcore_document_export_page(...args)
        if (phase === 'export') signal.abort()
        return status
      },
      kjcore_document_close(...args) { closed++; return wasm.kjcore_document_close(...args) },
      kjcore_document_commit_object_delta(...args) { deltas++; return wasm.kjcore_document_commit_object_delta(...args) },
    })
    const sdk = createKJDrawSDK({ documentAuthority: {
      ...native, openBatches: forbidden,
      openBatchStream(input) { streamed++; return native.openBatchStream(input) },
    } })
    const file = new File(['0\nSECTION\n2\nENTITIES\n', ...Array.from({ length: 1400 }, (_, i) =>
      '0\nLINE\n5\n' + (4096 + i).toString(16) + '\n10\n' + i + '\n20\n0\n11\n' + i + '\n21\n3\n'), '0\nENDSEC\n0\nEOF'], 'pages.dxf')
    for (phase of ['append', 'export']) {
      signal = new AbortController()
      let failed = false
      try { await sdk.readDocument(file, { format: 'DXF', dxfWorker: true, signal: signal.signal }) }
      catch { failed = true }
      if (!failed || !signal.signal.aborted || sdk.documents.size) throw Error('Incomplete document was attached')
    }
    phase = 'commit'
    const doc = await sdk.readDocument(file, { format: 'DXF', dxfWorker: true })
    const id = doc.listEntities().find(record => record.handle === '1200').id
    await sdk.executeCommand('MOVE', { id, dx: 7, dy: 8 })
    await doc.undo()
    await doc.redo()
    const reopened = KJDocument.open(doc.serialize())
    const geometry = reopened.getObject(id).payload.start
    const count = reopened.listEntities().length
    const bound = doc.hasAuthoritativeBackend
    sdk.closeDocument(doc.id)
    return { rolledBack, closed, streamed, deltas, geometry, count, bound }
  })
  expect(result).toEqual({ rolledBack: 1, closed: 2, streamed: 3, deltas: 3, geometry: [519, 8, 0], count: 1400, bound: true })
})
