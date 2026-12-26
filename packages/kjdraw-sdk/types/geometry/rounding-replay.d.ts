import type { KJAlgebraicBoundary } from './algebraic-boundary.js';
import type { KJPlanarContour } from '../planar-contours.js';
type Point = readonly [bigint, bigint];
/** Replay primitive for a validated initial embedding with a fixed vertex
 * correspondence. All coordinates are integers on the same grid. */
export declare function checkReplayMotion(p: readonly Point[], q: readonly Point[], edges: readonly {
    from: number;
    to: number;
}[]): boolean;
/** Internal independent replay from a freshly constructed source graph.
 * Never uses the search choices, graph ordering as a file ordering, or
 * reported bounds. Input objects have already passed SDK data validation. */
export declare function checkRoundingReplay(graph: KJAlgebraicBoundary, contours: readonly KJPlanarContour[], tolerance: number, budget: 'boundary' | 'cumulative'): {
    readonly status: 'refused';
    readonly reason: string;
} | {
    status: 'verified_checked';
    cumulativeDistanceUpper: {
        n: string;
        d: string;
    };
    maxDistanceUpper: {
        n: string;
        d: string;
    };
    symmetricDifferenceUpper: {
        n: string;
        d: string;
    };
};
export {};
