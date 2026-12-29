import { collectLinePages, type DxfLinePacket } from './import-scheduler.js'
import { createDXFFileAdapter } from './dxf-adapter.js'
import type { DxfWorkerMessage, DxfWorkerRequest } from './dxf-worker-client.js'

// This module is an entry point for dedicated workers only.
const scope = globalThis as unknown as {
  postMessage(message: DxfWorkerMessage, transfer?: Transferable[]): void
  onmessage: (event: MessageEvent<DxfWorkerRequest | 'next'>) => void
}

let pages: Iterator<string | Record<string, unknown>> | undefined
let pending: DxfWorkerMessage | undefined

// Keep exactly one serialized page ahead of the consumer. Serialization can
// overlap native ingestion without posting any unsolicited pages or errors.
function preparePage(): void {
  if (!pages) return
  try {
    const page = pages.next()
    if (page.done) {
      pages = undefined
      pending = { type: 'done' }
    } else {
      pending = { type: 'page', json: typeof page.value === 'string' ? page.value : JSON.stringify(page.value) }
    }
  } catch (error) {
    pages = undefined
    pending = { type: 'error', message: error instanceof Error ? error.message : String(error) }
  }
}

scope.onmessage = async ({ data }) => {
  try {
    if (data === 'next') {
      if (!pending) throw new Error('DXF Worker has no pending import')
      scope.postMessage(pending)
      pending = undefined
      preparePage()
      return
    }
    let transferred = false
    const sendLines = (packet: DxfLinePacket) => {
      scope.postMessage(packet, packet.coordinates.map(values => values.buffer))
      transferred = true
    }
    const document = await createDXFFileAdapter().read!(data.source, {
      dxfWorker: false,
      ...(data.compact ? { [collectLinePages]: sendLines } : {}),
      limits: data.limits,
      onProgress: (progress: Extract<DxfWorkerMessage, { type: 'progress' }>['progress']) => scope.postMessage({ type: 'progress', progress }),
      ...(data.preview ? { onDxfPreview: (segments: Float64Array) => scope.postMessage({ type: 'preview', segments }, [segments.buffer]) } : {}),
    })
    if (transferred) return
    const { metadata, objectCount, batches } = document.objectBatches(512, true)
    pages = batches[Symbol.iterator]()
    scope.postMessage({ type: 'metadata', json: JSON.stringify(metadata), count: objectCount })
    preparePage()
  } catch (error) {
    scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
scope.postMessage({ type: 'ready' })
