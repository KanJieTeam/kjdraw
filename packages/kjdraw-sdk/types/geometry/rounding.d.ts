import type { KJAlgebraicBoundary } from './algebraic-boundary.js';
import type { KJPlanarContour, KJPlanarContourResult } from '../planar-contours.js';
/** Nonnegative reduced fraction n/d, encoded without binary64 rounding. */
export interface KJPlanarRationalBound {
    readonly n: string;
    readonly d: string;
}
type Budget = 'cumulative' | 'boundary';
export type KJPlanarApproximation = {
    readonly status: 'refused';
    readonly reason: string;
} | {
    readonly status: 'verified_checked';
    readonly schema: 'kjdraw.planar-approximation.v1';
    readonly tolerance: number;
    readonly budget: Budget;
    readonly contours: readonly (KJPlanarContour & {
        readonly hole: boolean;
    })[];
    /** Upper bound in drawing units on both directed boundary distances. */
    readonly maxDistanceUpper: KJPlanarRationalBound;
    /** L1 displacement summed once per distinct vertex, in drawing units. */
    readonly cumulativeDistanceUpper: KJPlanarRationalBound;
    /** Upper bound on filled symmetric difference, in squared drawing units. */
    readonly symmetricDifferenceUpper: KJPlanarRationalBound;
    readonly checksPassed: readonly string[];
    readonly omitted: readonly string[];
};
export declare function splitLinearFrame(sources: readonly KJPlanarContour[], localContours: readonly KJPlanarContour[], tolerance?: number): {
    vertices: import("../planar-contours.js").KJPlanarContourVertex[];
    closed: true;
}[];
interface LinearTrial {
    contours: readonly KJPlanarContour[];
    expected: readonly KJPlanarContour[];
    restore: (native: readonly KJPlanarContour[]) => readonly KJPlanarContour[];
    undo?: (native: readonly KJPlanarContourResult[]) => readonly KJPlanarContour[] | undefined;
    tolerance?: number;
    canRetry: boolean;
}
/** Internal construction trials. The final file always contains the
 * original exact graph cycles, never auxiliary probe vertices. */
export declare function linearFrameTrials(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[], tolerance: number, split: boolean): Generator<LinearTrial, void, unknown>;
export declare function exactLinearFrames(graph: KJAlgebraicBoundary, tolerance?: number): {
    readonly status: 'refused';
    readonly reason: string;
} | {
    status: 'localized';
    candidates: Generator<{
        origin: readonly [number, number, 0];
        localContours: {
            closed: true;
            hole: boolean;
            vertices: {
                point: readonly [number, number, 0];
                bulge: number;
            }[];
        }[];
        split: boolean;
    }, void, unknown>;
};
/** Internal only. The caller constructs the graph from validated inputs.
 * Refusals describe this bounded bracket search, not global impossibility. */
export declare function roundLinearBoundary(graph: KJAlgebraicBoundary, tolerance: number, budget: Budget, retry?: Extract<KJPlanarApproximation, {
    status: 'verified_checked';
}>): KJPlanarApproximation;
export {};
