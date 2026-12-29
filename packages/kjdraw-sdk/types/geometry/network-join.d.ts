import type { KJNetworkOptions } from '../planar-contours.js';
import { type KJAlgebraicNetwork, type KJNetworkSource } from './algebraic-boundary.js';
type BoxFn = (curve: KJNetworkSource, id: number, lift: (v: number) => bigint) => {
    low: readonly [bigint, bigint];
    high: readonly [bigint, bigint];
};
export declare function joinAuditedSlabs(curves: readonly KJNetworkSource[], axis: 0 | 1, cuts: readonly number[], options: KJNetworkOptions, box: BoxFn): Promise<Readonly<{
    network: KJAlgebraicNetwork;
    blocks: number;
}>>;
export {};
