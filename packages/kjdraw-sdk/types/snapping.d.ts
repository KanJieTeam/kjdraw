import type { KJDocument } from './document.js';
import type { KJReadonlyObjectRecord } from './schema.js';
export declare const KJ_SNAP_MODES: readonly ["endpoint", "midpoint", "center", "quadrant", "insertion", "node", "nearest", "intersection", "perpendicular", "tangent"];
export declare const KJ_DEFAULT_SNAP_MODES: readonly ["endpoint", "midpoint", "center", "quadrant", "intersection", "perpendicular", "tangent", "nearest"];
export declare const KJ_DEFAULT_SNAP_APERTURE = 10;
export type KJSnapMode = typeof KJ_SNAP_MODES[number];
export type KJSnapPointInput = readonly number[] | {
    x: number;
    y: number;
    z?: number;
};
export type KJSnapPoint = [number, number, number];
export interface KJSnapCandidate extends Record<string, unknown> {
    mode: KJSnapMode;
    point: readonly [number, number, number];
    entityIds: readonly string[];
    distance: number;
    role?: string;
    vertexIndex?: number;
    segmentIndex?: number;
    parameter?: number;
    angle?: number;
}
export interface KJSnapOptions {
    radius?: number;
    modes?: readonly string[];
    entityIds?: readonly string[];
    /** Exclusions win over entityIds, including both entities of an intersection. */
    excludeEntityIds?: readonly string[];
    /** Space whose visible geometry can be used as snap references. Defaults to model space. */
    spaceId?: string;
    /** Last accepted construction point used by perpendicular and tangent snaps. */
    referencePoint?: KJSnapPointInput;
    maxIntersectionPairs?: number;
}
export interface KJDocumentSnapSettings {
    modes: readonly KJSnapMode[];
    aperture: number;
}
/** Resolve persisted object-snap settings. APERTURE is expressed in screen pixels by interactive hosts. */
export declare function getDocumentSnapSettings(document: KJDocument): Readonly<KJDocumentSnapSettings>;
/** Prepare a large space's snap bounds in small slices. The normal query
 * also works without preparation. Returns false for a stale or small scene. */
export declare function prepareSnapIndex(document: KJDocument, options?: {
    spaceId?: string;
    signal?: AbortSignal;
}): Promise<boolean>;
export declare function findSnapCandidates(document: KJDocument, cursorInput: KJSnapPointInput, options?: KJSnapOptions): readonly Readonly<KJSnapCandidate>[];
export declare function findBestSnap(document: KJDocument, cursor: KJSnapPointInput, options?: KJSnapOptions): Readonly<KJSnapCandidate> | null;
export interface KJNearestPointResult {
    point: readonly [number, number, number];
    distance: number;
    parameter: number | null;
    segmentIndex: number | null;
}
export declare function nearestPointOnEntity2(entity: KJReadonlyObjectRecord, pointInput: KJSnapPointInput): Readonly<KJNearestPointResult>;
export interface KJEntityIntersectionResult {
    kind: 'none' | 'point' | 'overlap';
    points: ReadonlyArray<readonly [number, number, number]>;
    infinite: boolean;
}
export declare function intersectEntityPair2(first: KJReadonlyObjectRecord, second: KJReadonlyObjectRecord): Readonly<KJEntityIntersectionResult>;
