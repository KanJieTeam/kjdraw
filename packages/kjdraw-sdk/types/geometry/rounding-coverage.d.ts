import type { KJPlanarContour, KJPlanarContourRequest } from '../planar-contours.js';
/** Independent exact check for straight local frames whose combined
 * edge count exceeds the general certificate budget. No WASM event
 * ordering, reported areas or previously certified cycles are used. */
export declare function checkFrameCoverage(input: KJPlanarContourRequest, output: readonly KJPlanarContour[]): boolean;
