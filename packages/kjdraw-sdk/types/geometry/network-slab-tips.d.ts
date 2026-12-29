import type { KJAlgebraicNetwork, KJNetworkSource } from './algebraic-boundary.js';
export declare function slabTipOrder(curves: readonly KJNetworkSource[], axis: 'x' | 'y', cuts: readonly number[], midpoints: boolean): ((g: KJAlgebraicNetwork) => void) | undefined;
