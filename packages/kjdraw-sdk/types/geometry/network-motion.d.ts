import type { KJNetworkSource, KJArcEndpointBounds } from './algebraic-boundary.js';
import type { Trim } from './angular-cuts.js';
export declare function checkSourceMotion(curves: readonly KJNetworkSource[], exponent: number, all: readonly {
    ring: number;
    trim?: Trim;
}[]): (bounds: readonly KJArcEndpointBounds[] | undefined) => void;
