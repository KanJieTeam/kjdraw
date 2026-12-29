import { type Piece, type Point, type Value } from './arc-certificate.js';
export declare function sign(x: bigint): number;
export declare function radical(a: bigint, b: bigint, r: bigint): number;
export declare function compare(l: Value, h: Value): number;
export declare function between(l: Value, h: Value): {
    x: bigint;
    d: bigint;
} | undefined;
export declare function position(s: Piece, p: Point): Value;
export declare function covers(s: Piece, p: Point): boolean;
