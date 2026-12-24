import { test, expect } from '@playwright/test'

test('real WASM imports, edits and reopens a multi-page drawing without a full transfer', async ({ page }) => {
  await page.goto('/packages/kjdraw-sdk/src/version.js')
  const result = await page.evaluate(async () => {
    const {
      KJDocument, createKJDrawSDK, createKJCoreDocumentAuthority, openKJCoreDocumentBatchStream,
    } = await import('/packages/kjdraw-sdk/src/index.js')
    const { instance } = await WebAssembly.instantiateStreaming(fetch('/web/public/kjcore/kjcore.wasm'))
    const native = instance.exports
    const events = { batches:0, pages:0, objects:[] }
    const fail = () => { throw Error('Unexpected whole-document transfer') }
    const authority = createKJCoreDocumentAuthority({
      ...native,
      kjcore_document_open_kjd: fail,
      kjcore_document_serialize_kjd: fail,
      kjcore_document_commit_kjd: fail,
      kjcore_document_import_append(...args) {
        events.batches++
        return native.kjcore_document_import_append(...args)
      },
      kjcore_document_export_page(...args) {
        events.pages++
        return native.kjcore_document_export_page(...args)
      },
      kjcore_document_commit_object_delta(handle, ptr, size, rev) {
        const request = new TextDecoder().decode(new Uint8Array(native.memory.buffer, ptr, size))
        events.objects.push(Object.keys(JSON.parse(request).objects))
        return native.kjcore_document_commit_object_delta(handle, ptr, size, rev)
      },
    })
    const sdk = createKJDrawSDK({ documentAuthority:authority })
    const doc = KJDocument.create()
    await doc.transact('Synthetic', tx => {
      for (let i=0; i<1200; i++) tx.createEntity('LINE', { start:[i,0], end:[i,1] }, { id:'edge-'+i })
    })
    sdk.attachDocument(doc)
    const before = doc.fingerprint()
    await sdk.executeCommand('MOVE', { id:'edge-500', dx:7, dy:8 })
    const after = doc.fingerprint()
    await doc.undo()
    const undo = doc.fingerprint() === before
    await doc.redo()
    const redo = doc.fingerprint() === after && before !== after
    const input = doc.objectBatches(128)
    const reopened = await openKJCoreDocumentBatchStream(instance, {
      ...input, batches:(async function* () { yield* input.batches })(),
    })
    const identical = KJDocument.open(reopened.serialize()).fingerprint() === after
    reopened.close()
    const start = doc.getObject('edge-500').payload.start
    sdk.closeDocument(doc.id)
    return { events, undo, redo, identical, start }
  })
  expect(result).toEqual({
    events:{ batches:3, pages:3, objects:[['edge-500'],['edge-500'],['edge-500']] },
    undo:true, redo:true, identical:true, start:[507,8,0],
  })
})
