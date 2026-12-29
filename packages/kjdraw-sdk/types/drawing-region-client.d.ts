import type { KJDocument } from './document.js';
import type { KJContourBackendOptions, KJNetworkSelection } from './planar-contours.js';
import { type RegionAnalysis } from './drawing-region-analysis.js';
export declare function inspectRegions(doc: KJDocument, request: KJNetworkSelection, signal: AbortSignal, useWorker?: boolean, backend?: KJContourBackendOptions): Promise<RegionAnalysis>;
