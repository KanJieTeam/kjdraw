import type { Point2 } from './vector2.js';
type Interval = readonly [bigint, bigint];
export declare function areaAnchor(k: number): readonly bigint[];
export declare function areaCoefficient(b: number, unit: bigint): [bigint, bigint, number];
export declare const precisionBits: readonly [84, 96, 192, 384, 768, 1536, 3072, 6144];
export declare function quarterPi(unit: bigint): Interval;
export declare function bulgedArea(points: readonly Point2[], bulges: readonly number[]): number;
export {};
