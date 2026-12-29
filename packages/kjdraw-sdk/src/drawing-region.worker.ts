import type { KJDocument } from './document.js'
import { analyzeSelection, type RegionWorkerReply, type RegionWorkerRequest } from './drawing-region-analysis.js'

const scope = globalThis as unknown as {
  postMessage: (v: RegionWorkerReply) => void
  onmessage: (event: MessageEvent<RegionWorkerRequest>) => void
}
const rows = new Map<string, Extract<RegionWorkerRequest, { type: 'rows' }>['entities'][number]>()
const ids: string[] = []

scope.onmessage = async ({ data }) => {
  try {
    if (data.type === 'rows') {
      for (const entity of data.entities) {
        rows.set(entity.id, entity)
        ids.push(entity.id)
      }
      return
    }
    // Only explicit IDs are accepted. The network preview reads these fields
    // from an immutable selection. There is no editor or write API here.
    const { id, revision, units, backend } = data
    const selected = { id, revision, header: { units }, getObject: (key: string) => rows.get(key) ?? null }
    const result = await analyzeSelection(selected as KJDocument, { ids, expectedRevision: revision }, backend)
    scope.postMessage(result)
  } catch (error) {
    scope.postMessage({ type: 'error', reason: error instanceof Error ? error.message : String(error) })
  }
}
scope.postMessage({ type: 'ready' })
