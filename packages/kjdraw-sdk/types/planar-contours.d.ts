import { type KJNetworkRegionRequest, type KJAlgebraicNetworkRegion, type KJNetworkSource, type KJAlgebraicNetwork, type KJAlgebraicBoundary, type KJAlgebraicRegion, type KJAlgebraicRegionRequest, type KJRegionOperation, type KJRegionFillRule, type KJAlgebraicSequence, type KJAlgebraicSequenceRequest } from './geometry/algebraic-boundary.js';
export type { KJNetworkOperand, KJNetworkRegionRequest, KJAlgebraicNetworkRegion, KJAlgebraicCircle, KJRegionSource, KJNetworkSource, KJNetworkUse, KJNetworkContactAudit, KJNetworkArc, KJArcEndpointBounds, KJAlgebraicNetwork, KJNetworkCurve, KJAlgebraicBoundary, KJAlgebraicEdge, KJAlgebraicPoint, KJRegionFillRule, KJRegionOperation, KJRegionOperand, KJAlgebraicRegion, KJAlgebraicRegionRequest, KJRegionStep, KJAlgebraicSequence, KJAlgebraicSequenceRequest, } from './geometry/algebraic-boundary.js';
import { type KJPlanarBooleanCertificate } from './geometry/planar-certificate.js';
export type { KJPlanarBooleanCertificate } from './geometry/planar-certificate.js';
import { type KJContourBackendOptions } from './geometry/contour-wasm.js';
import { type KJPlanarApproximation } from './geometry/rounding.js';
export type { KJPlanarApproximation, KJPlanarRationalBound } from './geometry/rounding.js';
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
/** Per-call resource budget for an arrangement of directed curves. */
export interface KJNetworkOptions extends KJContourBackendOptions {
    /** Initial source spans before splitting. Full circles count twice.
     * Integer 1 through 1048576. Default 131072. Shared by all blocks.
     * This does not increase the output or contact search budgets. */
    readonly maxInputSpans?: number;
    /** Maximum directed source intervals in the network, counting repeated
     * and reversed uses separately. Integer 1 through 1048576. Default 131072.
     * Increasing this can substantially increase memory use. The input
     * limit, angular precision and contact search budgets are unchanged. */
    readonly maxSubdivisions?: number;
    /** Compact mode spends twice the fractional bits internally
     * to choose a tighter rational within the same output budget. Default dyadic. */
    readonly angularWitness?: 'dyadic' | 'compact';
    /** Default support protects even unused ARC extensions. Occupied protects
     * the input spans and their contacts throughout endpoint motion. */
    readonly angularContacts?: 'support' | 'occupied';
    /** Alternative decision paths after batch and local repair in occupied
     * compact mode. Positive safe integer, or 'all' for a potentially
     * exponential search. Default scales with input size, at most 64.
     * Exhausting this budget with a pending branch reports
     * precision_exhausted with contactSearch set to 'truncated' unless
     * the optional ranked recovery succeeds. */
    readonly maxContactBranches?: number | 'all';
    /** 'ranked' tries joint placement for compact occupied contacts.
     * 'adjacent' retries neighbouring dyadic sites under support policy.
     * 'grid' also tries all ordered dyadic sites within the chord budget
     * at the cap, in a separate audited trial. Disabled by default. */
    readonly contactRecovery?: 'ranked' | 'adjacent' | 'grid';
    /** Maximum output fractional bits per non-exact ARC endpoint. Starts at 96,
     * doubling only for ambiguous comparisons. Default 6144. Exhaustion
     * refuses the network with precision_exhausted. */
    readonly maxAngularBits?: 96 | 192 | 384 | 768 | 1536 | 3072 | 6144 | 12288 | 24576;
}
export interface KJPlanarContourApplyOptions extends KJContourBackendOptions {
    readonly author?: unknown;
    /** Host-supplied provenance only; it cannot replace the operation or geometry receipt. */
    readonly commandEnvelope?: KJCommandEnvelopeContext | null;
}
/** Construct a JSON-safe algebraic boundary for two simple line/arc rings.
 * Uses exact binary64 inputs, without snapping to the requested tolerance.
 * Up to 131072 spans including subdivisions and repetitions. Requires
 * a WASM asset supporting unrounded events. Does not emit DXF. */
export declare function computeAlgebraicBoolean(input: KJPlanarContourRequest, options?: KJContourBackendOptions): Promise<KJAlgebraicBoundary>;
export interface KJPlanarApproximationOptions extends KJContourBackendOptions {
    /** Default cumulative sums L1 over distinct graph vertices. Explicit boundary
     * caps the largest L1 instead, so the sum may exceed the requested tolerance. */
    readonly budget?: 'cumulative' | 'boundary';
}
/** Opt-in world-coordinate approximation for two simple straight rings.
 * Rebuild the unrounded WASM event graph directly from the source. Never
 * used by computePlanarContours, document edits or exact certification. */
export declare function computePlanarContourApproximation(input: KJPlanarContourRequest, options?: KJPlanarApproximationOptions): Promise<KJPlanarApproximation>;
/** Replay the deterministic approximation against the original request and
 * compare actual oriented XY/bulge cycles. No stored proof fields are trusted.
 * Units, entity styles and widths must be checked by the file consumer. */
export declare function verifyPlanarContourApproximation(input: KJPlanarContourRequest, reopened: readonly KJPlanarContour[], options?: KJPlanarApproximationOptions): Promise<KJPlanarApproximation>;
/** A translated representation. Never add origin to local vertices in
 * binary64 for storage. For DXF use a zero-base BLOCK and one unscaled,
 * unrotated INSERT at origin. A flattened polyline needs its own checks. */
export interface KJPlanarContourFrame {
    readonly origin: readonly [number, number, 0];
    readonly localContours: readonly KJPlanarContour[];
}
export type KJPlanarFrameResult = {
    readonly status: 'refused';
    readonly reason: string;
} | (KJPlanarContourFrame & {
    readonly schema: 'kjdraw.planar-contour-frame.v1';
    readonly status: 'verified_checked';
    readonly tolerance: number;
    readonly cumulativeDistanceUpper: 0;
    readonly symmetricDifferenceUpper: 0;
});
/** Keep a separate exact translation when world binary64 vertices lose
 * topology. Only emit a frame if all input differences are exact, native
 * local output matches the unrounded graph with zero displacement and the
 * local regularized Boolean passes an independent exact certificate. */
export declare function computePlanarContourFrame(input: KJPlanarContourRequest, options?: KJContourBackendOptions): Promise<KJPlanarFrameResult>;
/** Recheck origin and oriented local cycles together. The file reader is
 * responsible for units, space, block base point and INSERT transform. */
export declare function verifyPlanarContourFrame(input: KJPlanarContourRequest, reopened: KJPlanarContourFrame, options?: KJContourBackendOptions): Promise<KJPlanarFrameResult>;
export type KJPlanarContourFileFormat = 'JSON' | 'KJD' | 'DXF';
export type KJPlanarApproximationFormat = KJPlanarContourFileFormat;
export type KJPlanarApproximationExport = {
    readonly status: 'refused';
    readonly reason: string;
} | {
    readonly status: 'verified_checked';
    readonly format: KJPlanarApproximationFormat;
    readonly units: string;
    readonly data: string;
    readonly geometry: Extract<KJPlanarApproximation, {
        status: 'verified_checked';
    }>;
};
/** Rebuild the source graph and replay actual world coordinates from the
 * standalone file. Units are supplied independently. Styles are outside
 * this geometry check. No stored proof or implicit budget is accepted. */
export declare function verifyPlanarContourApproximationFile(input: KJPlanarContourRequest, data: string, format: KJPlanarApproximationFormat, units: string, options?: KJPlanarApproximationOptions): Promise<KJPlanarApproximation>;
/** Opt-in approximate world coordinates. Return bytes only after reopening
 * the emitted text and verifying it against the original request. */
export declare function exportPlanarContourApproximation(input: KJPlanarContourRequest, format: KJPlanarApproximationFormat, units: string, options?: KJPlanarApproximationOptions): Promise<KJPlanarApproximationExport>;
/** Decode native standalone frame text before potentially lossy document
 * normalization. Use verifyPlanarContourFrame against the original request
 * for the geometry checks. This reader does not certify general CAD files. */
export declare function readPlanarContourFrame(data: string, format: KJPlanarContourFileFormat, units: string): Promise<KJPlanarContourFrame>;
export type KJPlanarFrameExport = {
    readonly status: 'refused';
    readonly reason: string;
} | {
    readonly status: 'verified_checked';
    readonly format: KJPlanarContourFileFormat;
    readonly units: string;
    readonly data: string;
    readonly frame: Extract<KJPlanarFrameResult, {
        status: 'verified_checked';
    }>;
};
/** Verify standalone frame text against the original source, keeping the
 * translation and local coordinates separate throughout reconstruction. */
export declare function verifyPlanarContourFrameFile(input: KJPlanarContourRequest, data: string, format: KJPlanarContourFileFormat, units: string, options?: KJContourBackendOptions): Promise<KJPlanarFrameResult>;
/** Emit only after reopening the standalone drawing and replaying the
 * original request. Store the translation explicitly in JSON or as a
 * single unexpanded block reference in a native KJD or DXF drawing. */
export declare function exportPlanarContourFrame(input: KJPlanarContourRequest, format: KJPlanarContourFileFormat, units: string, options?: KJContourBackendOptions): Promise<KJPlanarFrameExport>;
/** Regularized Boolean of two sets of closed walks. Accepts self-crossing
 * and retraced paths. The explicit fill rule applies across each operand. */
export declare function computeAlgebraicRegion(input: KJAlgebraicRegionRequest, options?: KJContourBackendOptions): Promise<KJAlgebraicRegion>;
/** Evaluate an ordered Boolean expression directly on exact source curves.
 * Result i has index operands.length+i. The final step is returned. */
export declare function computeAlgebraicSequence(input: KJAlgebraicSequenceRequest, options?: KJContourBackendOptions): Promise<KJAlgebraicSequence>;
/** Split open line or arc segments at contacts. Preserve every use of a
 * coincident edge and walk each side, including both sides of bridges. */
export declare function computeAlgebraicNetwork(input: readonly KJNetworkSource[], options?: KJNetworkOptions): Promise<KJAlgebraicNetwork>;
/** Recheck directed subdivisions, vertex rotations and face ownership.
 * Dense contact products switch to an exact atomic sweep. If transverse
 * sections exhaust their visit budget, recompute the face witnesses
 * from ordered slab crossings. Neither switch skips verification. */
export declare function computeAuditedAlgebraicNetwork(input: readonly KJNetworkSource[], options?: KJNetworkOptions): Promise<Readonly<{
    network: KJAlgebraicNetwork;
    audit: Readonly<import("./geometry/algebraic-boundary.js").KJNetworkContactAudit>;
    embedding: Readonly<{
        components: number;
        halfEdges: number;
        faces: number;
        sections: number;
        visits: number;
        method: 'fan-and-sections';
    }> | Readonly<{
        components: number;
        halfEdges: number;
        faces: number;
        sections: number;
        visits: number;
        method: 'fan-and-witnesses';
        witnessColumns: number;
    }>;
}>>;
export type KJNetworkBlock = Awaited<ReturnType<typeof computeAuditedAlgebraicNetwork>> & {
    readonly sourceIds: readonly number[];
    readonly pointBase: number;
    readonly edgeBase: number;
    readonly walkBase: number;
    /** Add only to positive face indices. All local faces zero share one exterior. */
    readonly faceBase: number;
};
/** Stream strictly separated blocks with per-block budgets. A rejected promise
 * invalidates the prefix as a complete result. Callbacks run in sequence. */
export declare function streamAuditedAlgebraicNetwork(input: readonly KJNetworkSource[], onBlock: (block: KJNetworkBlock) => void | PromiseLike<void>, options?: KJNetworkOptions): Promise<Readonly<{
    blocks: number;
    sources: number;
    points: number;
    edges: number;
    walks: number;
    faces: number;
    uses: number;
}>>;
export interface KJNetworkJoinOptions extends KJNetworkOptions {
    /** Split along constant X or constant Y. Cuts are strictly increasing. */
    readonly axis: 'x' | 'y';
    readonly cuts: readonly number[];
    /** True adds an exact midpoint to every bounded gap (at least two cuts).
     * Adaptive adds rational fences only in overflowing slabs, including
     * exterior slabs. Both modes construct one globally audited network. */
    readonly refineCuts?: boolean | 'adaptive';
    /** Extra fences allowed only with adaptive refinement. Default 64,
     * range 0 through 4096. The result counts only actual blocks. */
    readonly maxExtraCuts?: number;
}
/** Reconstruct one network from audited slabs, removing artificial vertices
 * and fences. Whole-source overlays handle arcs and algebraic crossings.
 * Coincident portions on a cut preserve all original occurrences. */
export declare function computeJoinedAlgebraicNetwork(input: readonly KJNetworkSource[], options: KJNetworkJoinOptions): Promise<Readonly<{
    network: KJAlgebraicNetwork;
    blocks: number;
}>>;
/** Boolean of two directed, closed curve networks. Retains the network's
 * ARC endpoint bounds. No implicit snapping or gap repair. */
export declare function computeAlgebraicNetworkRegion(input: KJNetworkRegionRequest, options?: KJNetworkOptions): Promise<KJAlgebraicNetworkRegion>;
/** Pure native contour computation. It never reads or modifies a document. */
export declare function computePlanarContours(input: KJPlanarContourRequest, options?: KJContourBackendOptions): Promise<KJPlanarContourGeometry>;
export interface KJNetworkSelection {
    readonly expectedRevision: number;
    readonly ids: readonly string[];
}
export interface KJNetworkPreview {
    readonly revision: number;
    readonly units: string;
    /** One ID per graph source, repeated for spans from a polyline. */
    readonly sourceIds: readonly string[];
    /** Outgoing polyline vertex index, or zero for a standalone curve. */
    readonly segmentIndices: readonly number[];
    readonly graph: KJAlgebraicNetwork;
}
/** Read an arrangement without modifying its source entities. ARC angles
 * are in SDK radians. Use graph.angleBounds to inspect endpoint witnesses. */
export declare function previewAlgebraicNetwork(document: KJDocument, input: KJNetworkSelection, options?: KJNetworkOptions): Promise<KJNetworkPreview>;
export interface KJRegionSelection {
    readonly fillRule: KJRegionFillRule;
    /** A drawing CIRCLE is counterclockwise. Polyline winding is retained. */
    readonly ids: readonly string[];
}
export interface KJAlgebraicPreviewRequest {
    readonly expectedRevision: number;
    readonly operation: KJRegionOperation;
    readonly operands: readonly [KJRegionSelection, KJRegionSelection];
}
export interface KJAlgebraicPreview {
    readonly revision: number;
    readonly units: string;
    readonly sourceIds: readonly string[];
    readonly graph: KJAlgebraicRegion;
}
/** Read-only region preview from a drawing. Keeps CIRCLE centers and radii
 * in world coordinates and never commits rounded replacement entities. */
export declare function previewAlgebraicRegion(document: KJDocument, input: KJAlgebraicPreviewRequest, options?: KJContourBackendOptions): Promise<KJAlgebraicPreview>;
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
