import type { KJNetworkOptions } from '../planar-contours.js';
import { type KJAlgebraicNetwork, type KJAlgebraicPoint, type KJNetworkSource, type KJNetworkUse, type KJArcEndpointBounds } from './algebraic-boundary.js';
type Point = KJAlgebraicPoint;
type Edge = {
    from: number;
    to: number;
    uses: KJNetworkUse[];
};
type Output = {
    points: Point[];
    edges: Edge[];
    angles: KJArcEndpointBounds[];
    next: number[];
    left: number[];
    outside: number;
    faces: {
        parent: number[];
        add(): number;
        union(a: number, b: number): void;
        find(a: number): number;
    };
    remember: (g: KJAlgebraicNetwork, b: KJArcEndpointBounds) => void;
    scalePoint: (p: Point, shift: number) => Point;
};
type BoxFn = (c: KJNetworkSource, id: number, lift: (v: number) => bigint) => {
    low: readonly [bigint, bigint];
    high: readonly [bigint, bigint];
};
export declare function overlaySlabs(curves: readonly KJNetworkSource[], axis: 0 | 1, cuts: readonly number[], options: KJNetworkOptions, box: BoxFn, create: (exponent: number) => {
    output: Output;
    finish: (c: readonly KJNetworkSource[], occupied: boolean) => KJAlgebraicNetwork;
}): Promise<KJAlgebraicNetwork>;
export {};
