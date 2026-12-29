import type { KJDocument } from './document.js'
import { previewAlgebraicNetwork, type KJContourBackendOptions, type KJNetworkSelection } from './planar-contours.js'
import { extractRegions, type KJRegionReport } from './planar-regions.js'
import type { KJReadonlyObjectRecord } from './schema.js'

export type RegionAnalysis =
  | { type: 'report'; report: KJRegionReport }
  | { type: 'counts'; stats: KJRegionReport['stats']; reason: string }

export type RegionWorkerRequest =
  | { type: 'rows'; entities: Pick<KJReadonlyObjectRecord, 'id' | 'type' | 'kind' | 'ownerId' | 'payload' | 'source' | 'erased'>[] }
  | { type: 'run'; id: string; units: string; revision: number; backend: KJContourBackendOptions }

export type RegionWorkerReply = RegionAnalysis | { type: 'ready' } | { type: 'error'; reason: string }

export async function analyzeSelection(doc: KJDocument, request: KJNetworkSelection,
    backend: KJContourBackendOptions = {}): Promise<RegionAnalysis> {
  try {
    return { type: 'report', report: await extractRegions(doc, request, backend) }
  } catch (error) {
    // A valid graph may have no safe drawing-coordinate projection.
    const { graph } = await previewAlgebraicNetwork(doc, request, backend)
    const degree = new Uint32Array(graph.points.length)
    for (const { from, to } of graph.edges) {
      degree[from] = degree[from]! + 1
      degree[to] = degree[to]! + 1
    }
    return { type: 'counts', reason: error instanceof Error ? error.message : String(error),
      stats: { closedRegions: graph.faces.length - 1, openEnds: degree.filter(n => n === 1).length,
        vertices: graph.points.length, edges: graph.edges.length } }
  }
}
