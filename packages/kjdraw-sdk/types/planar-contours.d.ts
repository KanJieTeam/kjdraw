import { type KJPlanarBooleanCertificate } from './geometry/planar-certificate.js';
export type { KJPlanarBooleanCertificate } from './geometry/planar-certificate.js';
import { type KJContourBackendOptions } from './geometry/contour-wasm.js';
import type { KJDocument } from './document.js';
import type { KJCommandEnvelopeContext } from './commands.js';
export type { KJContourBackendOptions } from './geometry/contour-wasm.js';
export type KJPlanarContourOperation = 'offset' | 'union' | 'intersection' | 'difference';
export interface KJPlanarContourVertex {
    readonly point: readonly [number, number, number];
    /** Native DXF bulge. Exact Boolean constructions can retain major arcs. Other paths may split them. */
    readonly bulge?: number;
}
export interface KJPlanarContour {
    readonly closed: true;
    readonly vertices: readonly KJPlanarContourVertex[];
}
export interface KJPlanarContourRequest {
    readonly operation: KJPlanarContourOperation;
    /** Offset: CCW exterior rings and CW holes. Boolean: exactly two simple regions. */
    readonly contours: readonly KJPlanarContour[];
    /** Signed drawing-unit distance. Positive expands the filled region; negative erodes it. */
    readonly distance?: number;
    /** Absolute drawing-unit tolerance; defaults to 1e-7. */
    readonly tolerance?: number;
}
export interface KJPlanarContourResult extends KJPlanarContour {
    readonly area: number;
    readonly hole: boolean;
}
export interface KJPlanarContourReceipt {
    readonly schema: 'kjdraw.planar-contours.v1';
    readonly backend: 'cavalier-contours-wasm';
    readonly abi: string;
    readonly operation: KJPlanarContourOperation;
    /** Total caller-requested absolute boundary tolerance, including source conversion. */
    readonly tolerance: number;
    /** Conservative boundary error from converting source CIRCLE entities to native arcs. */
    readonly sourceBoundaryError: number;
    /** Remaining absolute tolerance passed to the native kernel. */
    readonly backendTolerance: number;
    /** Stable change-detection hashes, not signatures or publisher authentication. */
    readonly inputDigest: string;
    readonly geometryDigest: string;
    readonly resultCount: number;
    /** Independent checks are scoped to the listed properties of supported disk operations. */
    readonly validation?: {
        readonly status: 'unverified' | 'verified_checked';
        /** Largest sampled boundary distance in drawing units. */
        readonly maxObservedError?: number;
        readonly escalationLevel: 2 | 3 | 4;
        readonly maxTranslationError: number;
        readonly checksPassed: readonly string[];
        readonly omitted: readonly string[];
    };
}
export interface KJPlanarContourGeometry {
    readonly contours: readonly KJPlanarContourResult[];
    readonly area: number;
    readonly receipt: KJPlanarContourReceipt;
}
export interface KJPlanarContourEditRequest {
    readonly operation: KJPlanarContourOperation;
    readonly ids: readonly string[];
    readonly units: string;
    readonly expectedRevision: number;
    readonly distance?: number;
    readonly tolerance?: number;
    /** Bind a commit to a previously reviewed geometry receipt. */
    readonly expectedGeometryDigest?: string;
}
export interface KJPlanarContourPreview extends KJPlanarContourGeometry {
    readonly sourceIds: readonly string[];
    readonly sourceDigest: string;
    readonly units: string;
    readonly revisionBefore: number;
}
export interface KJPlanarContourEditResult extends KJPlanarContourPreview {
    readonly resultIds: readonly string[];
    readonly revisionAfter: number;
}
export interface KJPlanarContourApplyOptions extends KJContourBackendOptions {
    readonly author?: unknown;
    /** Host-supplied provenance only; it cannot replace the operation or geometry receipt. */
    readonly commandEnvelope?: KJCommandEnvelopeContext | null;
}
/** Pure native contour computation. It never reads or modifies a document. */
export declare function computePlanarContours(input: KJPlanarContourRequest, options?: KJContourBackendOptions): Promise<KJPlanarContourGeometry>;
/** Read-only preview: source records, revision, serialization and undo history are unchanged. */
export declare function previewPlanarContourEdit(document: KJDocument, request: KJPlanarContourEditRequest, options?: KJContourBackendOptions): Promise<KJPlanarContourPreview>;
/** Preserve every source; create all result rings as native bulged polylines in one transaction. */
export declare function applyPlanarContourEdit(document: KJDocument, input: KJPlanarContourEditRequest, options?: KJPlanarContourApplyOptions): Promise<KJPlanarContourEditResult>;
/** One read-only operation on the entire preceding filled region. */
export type KJPlanarContourStep = {
    readonly operation: 'offset';
    readonly distance: number;
} | {
    readonly operation: Exclude<KJPlanarContourOperation, 'offset'>;
    readonly operand: KJPlanarContour;
};
export interface KJPlanarContourSequence {
    readonly initial: readonly KJPlanarContour[];
    readonly steps: readonly KJPlanarContourStep[];
    /** Per-step precision budget in drawing units. */
    readonly tolerance?: number;
    /** Optional cap on summed output frame error, excluding construction error. */
    readonly translationBudget?: number;
}
export interface KJPlanarContourSequenceResult {
    readonly geometry: KJPlanarContourGeometry;
    readonly steps: readonly KJPlanarContourReceipt[];
    /** Null when the selected backend lacks the optional measurement. */
    readonly translationErrorSum: number | null;
}
/**
 * Compute a series without modifying the caller's document or dropping islands.
 * A failure reports the zero-based step. The translation sum is a cost counter,
 * not a positional bound on a later, potentially ill-conditioned construction.
 */
export declare function computePlanarContourSequence(input: KJPlanarContourSequence, options?: KJContourBackendOptions): Promise<KJPlanarContourSequenceResult>;
export interface KJPlanarReadbackReport {
    /** Only certifies that the same oriented XY/bulge cycles were recovered. */
    readonly status: 'verified_checked' | 'unverified';
    readonly checksPassed: readonly string[];
    readonly omitted: readonly string[];
    readonly missingExpected: readonly number[];
    readonly unmatchedReadback: readonly number[];
}
/**
 * Compare native cycles after decoding a file. Accept new IDs, a different ring
 * order or a cyclic start shift. Any coordinate, winding or bulge change needs
 * further review, even if a renderer would hide it. No fuzzy vertex snapping.
 */
export declare function comparePlanarContourReadback(expected: readonly KJPlanarContour[], reopened: readonly KJPlanarContour[]): KJPlanarReadbackReport;
/** Independently compare a regularized Boolean result with the supplied
 * binary64 source rings. Supports up to 128 line and native circular
 * arc edges in total. No tolerance-based snapping. */
export declare function certifyPlanarBoolean(input: KJPlanarContourRequest, contours: readonly KJPlanarContour[]): KJPlanarBooleanCertificate;
