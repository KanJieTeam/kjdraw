import type { KJAlgebraicBoundary } from './algebraic-boundary.js';
type Point = readonly [bigint, bigint];
/** Recompute open-cell membership before rounding without using WASM
 * event positions/order or a binary64 projection of rational intersections.
 * All points are in a common integer frame. Rings 0 and 1 use parity.
 * Output loops together must have winding 0 outside and +1 inside. */
export declare function checkLinearCells(graph: KJAlgebraicBoundary, original: readonly Point[], lift: (x: number) => bigint): boolean;
export {};
