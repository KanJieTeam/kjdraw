import type { KJPlanarBooleanCertificate, KJPlanarContour } from '../planar-contours.js';
export type Value = {
    a: bigint;
    b: bigint;
    r: bigint;
    w: bigint;
};
export type Point = {
    x: bigint;
    y: bigint;
    u: bigint;
    v: bigint;
    r: bigint;
    w: bigint;
};
type Vertex = {
    x: bigint;
    y: bigint;
};
type Circle = {
    x: bigint;
    y: bigint;
    w: bigint;
    c: bigint;
    rr: bigint;
};
export type Piece = {
    a: Vertex;
    b: Vertex;
    dx: bigint;
    dy: bigint;
    ring: number;
    m: bigint;
    n: bigint;
    circle?: Circle;
};
export type Hit = Value & {
    ring: number;
    delta: number;
    edge: Piece;
};
export declare const sign: (n: bigint) => -1 | 0 | 1;
export declare function radical(a: bigint, b: bigint, r: bigint): number;
export declare function compare(l: Value, h: Value): number;
export declare function floorRoot(n: bigint): bigint;
export declare function between(l: Value, h: Value): {
    x: bigint;
    d: bigint;
} | undefined;
export declare function piece(a: Vertex, b: Vertex, ring: number, m: bigint, n: bigint): Piece;
export declare const at: (a: Vertex) => Point;
export declare function endpoint(e: Piece, p: Point): boolean;
export declare function covers(e: Piece, p: Point): boolean;
export declare function overlaps(e: Piece, f: Piece): boolean;
export declare function intersections(e: Piece, f: Piece): Point[] | undefined;
export declare function slice(e: Piece, x: bigint, d: bigint, hits: Hit[]): void;
export declare function checkCurvedCells(op: string, rings: readonly KJPlanarContour[], lift: (v: number) => bigint, dyadic: (v: number) => [bigint, number], exponent: number): KJPlanarBooleanCertificate;
export {};
