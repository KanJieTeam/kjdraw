import { type Piece, type Point, type Value } from './arc-certificate.js';
type Atom = {
    a: number;
    b: number;
    source: Piece;
};
type Parameter = (source: Piece, p: Point) => Value;
export declare function onSweepSource(s: Piece, p: Point): boolean;
type Witnesses = {
    component: readonly number[];
    missing: Set<number>;
    accept: (id: number, below: number, neighbor?: number) => void;
};
export declare function checkSweep(points: Point[], atoms: Atom[], param: Parameter, witness?: Witnesses): {
    branchPairs: number;
    branches: number;
    verticals: number;
    columns: number;
};
export {};
