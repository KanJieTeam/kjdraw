import { type Piece, type Point } from './arc-certificate.js';
import { type Trim } from './angular-cuts.js';
type Cut = number | readonly [number, number];
export type SlabCuts = {
    axis: 0 | 1;
    cuts: readonly Cut[];
    clippedPorts?: Int32Array;
    adaptive?: {
        maxExtraCuts: number;
        blocks: number;
    };
};
type Curve = Piece & {
    cuts: Point[];
    trim?: Trim;
};
export declare function slabGridEvents({ axis, cuts }: SlabCuts, exponent: number): (host: Piece, events: Point[]) => void;
export declare function slabLedger({ axis, cuts, adaptive, clippedPorts }: SlabCuts, exponent: number, limit: number, edges: Curve[], copies: ReadonlyMap<Curve, readonly unknown[]>): () => void;
export {};
