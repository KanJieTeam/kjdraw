// Generated from drawing-region-analysis.ts by scripts/build-typescript.mjs. Do not edit directly.
import { previewAlgebraicNetwork } from './planar-contours.js';
import { extractRegions } from './planar-regions.js';
export async function analyzeSelection(doc, request, backend = {}) {
    try {
        return {
            type: 'report',
            report: await extractRegions(doc, request, backend)
        };
    } catch (error) {
        const { graph } = await previewAlgebraicNetwork(doc, request, backend);
        const degree = new Uint32Array(graph.points.length);
        for (const { from, to } of graph.edges){
            degree[from] = degree[from] + 1;
            degree[to] = degree[to] + 1;
        }
        return {
            type: 'counts',
            reason: error instanceof Error ? error.message : String(error),
            stats: {
                closedRegions: graph.faces.length - 1,
                openEnds: degree.filter((n)=>n === 1).length,
                vertices: graph.points.length,
                edges: graph.edges.length
            }
        };
    }
}
