import type { KJPlanarContour, KJPlanarContourOperation, KJPlanarContourResult } from '../planar-contours.js';
export declare function checkDiskBoolean(operation: KJPlanarContourOperation, inputs: readonly KJPlanarContour[], output: readonly KJPlanarContourResult[], area: number, tolerance: number): {
    checksPassed: string[];
    maxObservedError: number;
} | undefined;
