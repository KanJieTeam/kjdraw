import type { KJAlgebraicNetwork, KJNetworkSource } from './algebraic-boundary.js';
import { type Point } from './arc-certificate.js';
export declare function checkDirectedCover(g: KJAlgebraicNetwork, curves: readonly KJNetworkSource[], original?: readonly Point[]): Point[];
