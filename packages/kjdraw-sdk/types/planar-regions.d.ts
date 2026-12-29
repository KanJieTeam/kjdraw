import type { KJDocument } from './document.js';
import { type KJNetworkOptions } from './planar-contours.js';
export interface KJRegionVertex {
    readonly x: number;
    readonly y: number;
    /** Signed tangent of one quarter of the sweep to the next vertex. */
    readonly bulge: number;
    /** Original circle [cx,cy,r] or bulge [ax,ay,bx,by,m] for boundary picks. */
    readonly nativeArc?: readonly [number, number, number] | readonly [number, number, number, number, number];
}
export interface KJRegionRing {
    readonly vertices: readonly KJRegionVertex[];
    readonly sourceIds: readonly string[];
    readonly area: number;
}
interface Checked {
    readonly status: 'verified_checked';
    readonly checksPassed: readonly string[];
    readonly sourceIds: readonly string[];
    readonly sourceEntityIds: readonly string[];
}
export interface KJDrawingRegion extends Checked {
    readonly id: string;
    readonly outer: KJRegionRing;
    readonly outerArea: number;
    readonly holes: readonly KJRegionRing[];
    readonly netArea: number;
}
export interface KJRegionReport extends Checked {
    readonly documentId: string;
    readonly revision: number;
    readonly units: string;
    readonly regions: readonly KJDrawingRegion[];
    readonly stats: {
        readonly openEnds: number;
        readonly vertices: number;
        readonly edges: number;
        readonly closedRegions: number;
    };
}
export interface KJRegionRequest {
    readonly ids?: readonly string[];
    readonly expectedRevision: number;
}
type XY = readonly [number, number];
/** Extract all bounded faces. Area is in squared drawing units on the
 * returned binary64 rings. Status describes the listed checks only. */
export declare function extractRegions(document: KJDocument, input: KJRegionRequest, options?: KJNetworkOptions): Promise<KJRegionReport>;
export declare function holesOf(report: KJRegionReport, id: string): readonly KJRegionRing[];
export declare function netArea(report: KJRegionReport, id: string): number;
/** Return the containing bounded face or null for the unbounded exterior.
 * Points on shared boundaries are explicitly ambiguous. */
export declare function regionAt(report: KJRegionReport, point: XY): KJDrawingRegion | null;
export {};
