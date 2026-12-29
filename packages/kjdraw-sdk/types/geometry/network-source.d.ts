import type { KJNetworkSource } from './algebraic-boundary.js';
import type { Piece } from './arc-certificate.js';
import type { Trim } from './angular-cuts.js';
export declare function binaryFraction(value: number): [bigint, number];
type BoundPiece = Piece & {
    index: number;
    disk?: boolean;
    raw: number[];
    trim?: Trim;
};
export declare function checkSourceBinding(curves: readonly KJNetworkSource[], exponent: number, all: readonly BoundPiece[]): void;
export declare function checkRepresentatives(curves: readonly KJNetworkSource[], exponent: number, all: readonly BoundPiece[], unique: readonly BoundPiece[], copies: ReadonlyMap<BoundPiece, readonly {
    curve: BoundPiece;
    flipped: boolean;
}[]>): void;
export {};
