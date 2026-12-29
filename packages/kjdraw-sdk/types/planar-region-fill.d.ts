import type { KJDocument } from './document.js';
import { type KJNetworkOptions } from './planar-contours.js';
import { type KJRegionReport } from './planar-regions.js';
export interface KJRegionFillResult {
    readonly hatchId: string;
    readonly regionId: string;
    readonly revisionBefore: number;
    readonly revisionAfter: number;
}
/** Append one independent native SOLID HATCH. The original curves are unchanged.
 * A report is a preview, never write authority. Recompute from the current
 * drawing, then guard the queued commit against intervening changes. */
export declare function fillRegion(document: KJDocument, report: KJRegionReport, regionId: string, options?: KJNetworkOptions): Promise<KJRegionFillResult>;
