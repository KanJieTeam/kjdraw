import { DxfLinePages, type DxfLinePacket } from './import-scheduler.js'
import { KJDocument } from './document.js'
import { KJValidationError } from './errors.js'
import type { KJFileAdapterOptions, KJFileReadProgress } from './file-adapters.js'
import type { KJCoreDocumentAuthority } from './kernel/wasm-document.js'

export const dxfBatchReader = Symbol('KJDraw DXF batch reader')
type WorkerOptions = KJFileAdapterOptions & { [dxfBatchReader]?: KJCoreDocumentAuthority['openBatchStream'] }

export type DxfWorkerMessage =
  | DxfLinePacket
  | { type: 'ready' | 'done' }
  | { type: 'progress'; progress: KJFileReadProgress }
  | { type: 'preview'; segments: Float64Array }
  | { type: 'metadata'; json: string; count: number }
  | { type: 'page'; json: string }
  | { type: 'error'; message: string }

export interface DxfWorkerRequest {
  source: Blob
  limits: { maxBytes: number; maxTags: number; maxEntities: number }
  preview: boolean
  compact?: boolean
}

// A fresh worker owns exactly one import. Only retry a failed bootstrap, never
// replay input after parsing starts or after an application callback fails.
export async function readDxfInWorker(source: Blob, limits: DxfWorkerRequest['limits'], options: KJFileAdapterOptions): Promise<KJDocument | null> {
  const { signal } = options
  const aborted = () => new KJValidationError('DXF read aborted')
  if (signal?.aborted) throw aborted()
  let worker: Worker
  try {
    worker = new Worker(new URL('./dxf-reader.worker.js', import.meta.url), { type: 'module', name: 'KJDraw DXF' })
  } catch {
    if (options.dxfWorker === true) throw new KJValidationError('DXF module Worker is unavailable')
    return null
  }

  let terminated = false
  const terminate = () => { if (!terminated) worker.terminate(); terminated = true }
  let resolve: (message: DxfWorkerMessage) => void
  let reject: (reason: unknown) => void
  const receive = () => new Promise<DxfWorkerMessage>((accept, fail) => {
    resolve = accept
    reject = fail
  })
  const cancel = () => reject(aborted())
  worker.onerror = event => { event.preventDefault(); reject(new KJValidationError(event.message || 'DXF Worker failed')) }
  worker.onmessageerror = () => reject(new KJValidationError('Invalid DXF Worker message'))
  worker.onmessage = ({ data }: MessageEvent<DxfWorkerMessage>) => {
    try {
      if (data.type === 'progress') options.onProgress?.(Object.freeze(data.progress))
      else if (data.type === 'preview') options.onDxfPreview?.(data.segments)
      else if (data.type === 'error') reject(new KJValidationError(data.message))
      else resolve(data)
    } catch (error) { reject(error) }
  }
  async function* pages(): AsyncGenerator<string> {
    // Pull only after the previous page has been consumed. There is never an
    // unbounded queue of deserialized drawing objects on the browser thread.
    while (true) {
      if (signal?.aborted) throw aborted()
      const response = receive()
      worker.postMessage('next')
      const page = await response
      if (page.type === 'done') { terminate(); return }
      if (page.type !== 'page') throw new KJValidationError('Expected a DXF object page')
      yield page.json
    }
  }
  signal?.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(() => reject(new KJValidationError('DXF Worker startup timed out')), 15000)
  try {
    try {
      const ready = await receive()
      if (ready.type !== 'ready') throw new KJValidationError('Invalid DXF Worker handshake')
    } catch (error) {
      if (signal?.aborted || options.dxfWorker === true) throw error
      return null
    } finally { clearTimeout(timer) }
    const result = receive()
    const openStream = (options as WorkerOptions)[dxfBatchReader]
    worker.postMessage({ source, limits, compact: !openStream, preview: Boolean(options.onDxfPreview) } satisfies DxfWorkerRequest)
    const metadata = await result
    if (!openStream && metadata.type === 'lines') {
      terminate()
      return await KJDocument.openObjectPages(metadata.metadata, metadata.count, new DxfLinePages(metadata), signal)
    }
    if (metadata.type !== 'metadata') throw new KJValidationError('Expected DXF Worker metadata')
    // Forward the same JSON maps directly to the staged native importer.
    // Rebuilding a JS graph here would require another serialized copy on bind.
    if (openStream) {
      const session = await openStream({
        metadata: metadata.json, objectCount: metadata.count, batches: pages(), ...(signal ? { signal } : {}),
      })
      return await KJDocument.fromCoreSession(session, metadata.json, signal)
    }
    return await KJDocument.openObjectPages(metadata.json, metadata.count, pages(), signal)
  } finally {
    signal?.removeEventListener('abort', cancel)
    terminate()
  }
}
