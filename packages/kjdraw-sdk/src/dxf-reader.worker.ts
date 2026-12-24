import { createDXFFileAdapter } from './dxf-adapter.js'
import type { DxfWorkerMessage, DxfWorkerRequest } from './dxf-worker-client.js'

// This module is an entry point for dedicated workers only.
const scope = globalThis as unknown as {
  postMessage(message: DxfWorkerMessage, transfer?: Transferable[]): void
  onmessage: (event: MessageEvent<DxfWorkerRequest | 'next'>) => void
}

let pages: Iterator<string> | undefined
scope.onmessage = async ({ data }) => {
  try {
    if (data === 'next') {
      if (!pages) throw new Error('DXF Worker has no pending import')
      const page = pages.next()
      if (page.done) { pages = undefined; scope.postMessage({ type: 'done' }) }
      else scope.postMessage({ type: 'page', json: page.value })
      return
    }
    const document = await createDXFFileAdapter().read!(data.source, {
      dxfWorker: false,
      limits: data.limits,
      onProgress: (progress: Extract<DxfWorkerMessage, { type: 'progress' }>['progress']) => scope.postMessage({ type: 'progress', progress }),
      ...(data.preview ? { onDxfPreview: (segments: Float64Array) => scope.postMessage({ type: 'preview', segments }, [segments.buffer]) } : {}),
    })
    const { metadata, objectCount, batches } = document.objectBatches(512, true)
    pages = (function* () {
      for (const batch of batches) yield typeof batch === 'string' ? batch : JSON.stringify(batch)
    })()
    scope.postMessage({ type: 'metadata', json: JSON.stringify(metadata), count: objectCount })
  } catch (error) {
    scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
scope.postMessage({ type: 'ready' })
