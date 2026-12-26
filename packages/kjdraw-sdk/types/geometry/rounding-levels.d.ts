import type { KJPlanarContour } from '../planar-contours.js';
type Rings = readonly KJPlanarContour[];
type Vertex = KJPlanarContour['vertices'][number]['point'];
type Grid = (value: number) => bigint;
type Bracket = (numerator: bigint, denominator: bigint) => number[];
interface LevelMapping {
    kind: 'affine' | 'split' | 'motion';
    contours: Rings;
    expected: Rings;
    mapped: Rings;
    undo: (native: Rings) => Rings | undefined;
}
interface ContactFit {
    shared: readonly Vertex[];
    tolerance: number;
    bracket: Bracket;
}
export declare function contractOuterLevels(sources: Rings, output: Rings, limit: number, grid: Grid, clearance?: number, contacts?: ContactFit): LevelMapping | undefined;
export declare function fitOuterLevel(sources: Rings, output: Rings, limit: number, grid: Grid): LevelMapping | undefined;
/** Exact, reversible construction candidates for small output rings.
 * The caller certifies the native solve and the mapped-back original,
 * then compares every directed cycle before emitting the unsplit graph. */
export declare function levelMappings(sources: Rings, output: Rings, tolerance: number, grid: Grid, bracket: Bracket): Generator<LevelMapping, void, unknown>;
export {};
