import type { KJPlanarBooleanCertificate, KJPlanarContour } from '../planar-contours.js';
export declare function checkCurvedCells(op: string, rings: readonly KJPlanarContour[], lift: (v: number) => bigint, dyadic: (v: number) => [bigint, number], exponent: number): KJPlanarBooleanCertificate;
