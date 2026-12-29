import type { KJNetworkSource } from './algebraic-boundary.js';
import { type Point } from './arc-certificate.js';
import { checkSourceBinding } from './network-source.js';
type Occurrence = Parameters<typeof checkSourceBinding>[2][number];
type Atom = {
    source: Occurrence;
    a: number;
    b: number;
    reverse: boolean;
};
export declare function bindAtoms(curves: readonly KJNetworkSource[], exponent: number, all: readonly Occurrence[], elected: readonly Occurrence[], points: readonly Point[]): {
    add: (atom: Atom, id: number) => void;
    finish: (selected: readonly Atom[]) => void;
};
export {};
