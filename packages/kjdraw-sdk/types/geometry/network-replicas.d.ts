import type { KJArcEndpointBounds, KJNetworkSource, KJNetworkUse } from './algebraic-boundary.js';
type Edge = {
    uses: KJNetworkUse[];
};
export declare function groupReplicas(curves: readonly KJNetworkSource[]): {
    unique: KJNetworkSource[];
    weights: number[] | undefined;
    restore: (edges: Edge[], angles: KJArcEndpointBounds[]) => void;
};
export {};
