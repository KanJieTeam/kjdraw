import type { KJDocument } from './document.js';
import { type KJContourBackendOptions, type KJNetworkSelection } from './planar-contours.js';
import { type KJRegionReport } from './planar-regions.js';
import type { KJReadonlyObjectRecord } from './schema.js';
export type RegionAnalysis = {
    type: 'report';
    report: KJRegionReport;
} | {
    type: 'counts';
    stats: KJRegionReport['stats'];
    reason: string;
};
export type RegionWorkerRequest = {
    type: 'rows';
    entities: Pick<KJReadonlyObjectRecord, 'id' | 'type' | 'kind' | 'ownerId' | 'payload' | 'source' | 'erased'>[];
} | {
    type: 'run';
    id: string;
    units: string;
    revision: number;
    backend: KJContourBackendOptions;
};
export type RegionWorkerReply = RegionAnalysis | {
    type: 'ready';
} | {
    type: 'error';
    reason: string;
};
export declare function analyzeSelection(doc: KJDocument, request: KJNetworkSelection, backend?: KJContourBackendOptions): Promise<RegionAnalysis>;
