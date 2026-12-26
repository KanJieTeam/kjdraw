import { type Point } from './arc-certificate.js';
export declare const normalizedArcPhase: (radians: number, degrees?: number) => bigint;
export type Trim = {
    owner: AngularCuts;
    start: Point;
    end: Point;
    index: number;
    fromPhase: bigint;
    toPhase: bigint;
};
export declare class RefineAngle extends Error {
    readonly group: number;
    readonly bits: number;
    readonly phase?: bigint | undefined;
    constructor(group: number, bits: number, phase?: bigint | undefined);
}
export declare class AngularCuts {
    readonly group: number;
    readonly bits: number;
    private readonly x;
    private readonly y;
    private readonly radius;
    private readonly precision?;
    private readonly bounds;
    readonly ends: {
        source: number;
        start: Point;
        end: Point;
    }[];
    private readonly points;
    constructor(group: number, bits: number, x: bigint, y: bigint, radius: bigint, precision?: ReadonlyMap<string, number> | undefined);
    proxyBits(p: Point): number | undefined;
    order(a: Point, b: Point): number;
    split(source: number, startAngle: number, endAngle: number, clockwise: boolean, startDegrees?: number, endDegrees?: number): Trim[];
    evidence(find: (p: Point) => number): {
        source: number;
        start: number;
        end: number;
        bits: number;
        startExact: boolean;
        endExact: boolean;
        startBits?: number;
        endBits?: number;
    }[];
}
