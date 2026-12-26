import { KJTolerance, type KJToleranceOptions } from './tolerance.js';
import type { Point2, Point2Input } from './vector2.js';
export declare function primitiveTolerance(value?: KJToleranceOptions): KJTolerance;
export declare function primitivePoint(value: Point2Input, label?: string): Point2;
export declare function dyadic(value: number): [bigint, number];
export declare function exactGrid<T extends number[]>(tolerance: KJTolerance, ...values: T): {
    grid: { [K in keyof T]: bigint; };
    scale: number;
    one: bigint;
    margin: bigint;
    relative: bigint;
    zeroDet: (det: bigint, lengthProductSquared: bigint) => boolean;
};
export declare function exactOrientation(a: Point2, b: Point2, c: Point2, tolerance: KJTolerance): -1 | 0 | 1;
