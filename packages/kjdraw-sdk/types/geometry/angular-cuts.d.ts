import { compare, type Point, type Value } from './arc-certificate.js';
export declare const normalizedArcPhase: (radians: number, degrees?: number) => bigint;
export declare function contactCapacity(bits: number): number;
type Obstacle = Value & {
    readonly extra?: readonly Value[];
};
type Enclosure = {
    phase: bigint;
    bits: number;
    low: Value;
    high: Value;
    axis?: number;
    axisWindow?: {
        low: Value;
        high: Value;
        work: number;
    };
    joint?: symbol;
    obstacle?: Obstacle | undefined;
};
export type Trim = {
    owner: AngularCuts;
    start: Point;
    end: Point;
    index: number;
    fromPhase: bigint;
    toPhase: bigint;
};
export declare class RetryDyadicOrder extends Error {
}
export declare class RefineAngle extends Error {
    readonly group: number;
    readonly bits: number;
    readonly phase?: bigint | undefined;
    readonly obstacle?: Obstacle | undefined;
    constructor(group: number, bits: number, phase?: bigint | undefined, obstacle?: Obstacle | undefined);
}
export declare class AngularCuts {
    readonly group: number;
    readonly bits: number;
    private readonly x;
    private readonly y;
    private readonly radius;
    private readonly precision?;
    private readonly limit;
    readonly compact: boolean;
    private readonly ranks?;
    private readonly obstacles?;
    readonly occupied: boolean;
    private readonly deferDyadic;
    readonly adjacent: boolean;
    readonly grid: boolean;
    private readonly bounds;
    readonly ends: {
        source: number;
        start: Point;
        end: Point;
    }[];
    private readonly points;
    constructor(group: number, bits: number, x: bigint, y: bigint, radius: bigint, precision?: ReadonlyMap<string, number> | undefined, limit?: number, compact?: boolean, ranks?: ReadonlyMap<string, number> | undefined, obstacles?: ReadonlyMap<string, Obstacle> | undefined, occupied?: boolean, deferDyadic?: boolean, adjacent?: boolean, grid?: boolean);
    schedule(events: readonly Point[]): void;
    private axisGroups?;
    axisRanks(): Map<string, number> | undefined;
    applyAxisRanks(plan: ReadonlyMap<string, number>): boolean;
    private synchronize;
    resolveJoint(points: readonly Point[], upper: boolean): void;
    motionBounds(p: Point): Readonly<Enclosure> | undefined;
    proxyBits(p: Point): number | undefined;
    order(a: Point, b: Point, cmp?: typeof compare): number;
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
export {};
