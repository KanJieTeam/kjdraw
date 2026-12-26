import type { Point2 } from './vector2.js';
export declare function directedArc(start: number, end: number, clockwise: boolean, radius?: number, startDegrees?: number, endDegrees?: number): number;
export declare function circleMeasure(radius: number, area: boolean): number;
export declare function arcMeasurements(start: Point2, end: Point2, bulge: number): {
    chord: number;
    radius: number;
    sweep: number;
    length: number;
};
export declare function bulgedLength(points: readonly Point2[], bulges: readonly number[] | undefined, closed: boolean): number;
