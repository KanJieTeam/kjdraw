import type { Trim } from './angular-cuts.js';
import { type Piece } from './arc-certificate.js';
type Box = {
    left: bigint;
    right: bigint;
    low: bigint;
    high: bigint;
};
type Source = Piece & {
    trim?: Trim;
    box: Box;
};
export declare function recoverContacts(all: readonly Source[], bits: number): boolean;
export {};
