import { type SlabCuts } from './network-slab-budget.js';
import { type KJContourBackendOptions } from './contour-wasm.js';
import type { KJPlanarContour, KJPlanarContourRequest, KJNetworkOptions } from '../planar-contours.js';
/** JSON-safe common-radical point, in units of 2^exponent.
 * Coordinates are (x + u sqrt(r))/w and (y + v sqrt(r))/w. */
export interface KJAlgebraicPoint {
    readonly x: string;
    readonly y: string;
    readonly u: string;
    readonly v: string;
    readonly r: string;
    readonly w: string;
}
/** Directed interval of the outgoing edge at sources[ring].vertices[index].
 * On a circle, index 0 follows its left-to-right half and 1 the return half. */
export interface KJAlgebraicEdge {
    readonly from: number;
    readonly to: number;
    readonly ring: number;
    readonly index: number;
    readonly reverse: boolean;
}
export interface KJAlgebraicBoundary {
    readonly schema: 'kjdraw.algebraic-boundary.v1';
    readonly operation: 'union' | 'intersection' | 'difference';
    readonly sources: readonly KJPlanarContour[];
    readonly exponent: number;
    readonly points: readonly KJAlgebraicPoint[];
    readonly edges: readonly KJAlgebraicEdge[];
    /** Ordered edge indices. Filled material is on the left. */
    readonly loops: readonly (readonly number[])[];
    /** Winding of each loop, in loops order. */
    readonly holes: readonly boolean[];
}
/** A full circle in world coordinates. Its horizontal diameter need
 * not have representable binary64 endpoints. */
export interface KJAlgebraicCircle {
    readonly center: readonly [number, number, number];
    readonly radius: number;
    readonly clockwise: boolean;
}
export type KJRegionSource = KJPlanarContour | KJAlgebraicCircle;
export type KJRegionFillRule = 'evenodd' | 'nonzero';
export type KJRegionOperation = KJAlgebraicBoundary['operation'] | 'xor';
/** A collection of closed walks. Winding is accumulated across all of them. */
export interface KJRegionOperand {
    readonly fillRule: KJRegionFillRule;
    readonly contours: readonly KJRegionSource[];
}
export interface KJAlgebraicRegionRequest {
    readonly operation: KJRegionOperation;
    readonly operands: readonly [KJRegionOperand, KJRegionOperand];
}
export interface KJAlgebraicRegion extends Omit<KJAlgebraicBoundary, 'schema' | 'operation' | 'sources'> {
    readonly sources: readonly KJRegionSource[];
    readonly schema: 'kjdraw.algebraic-region.v1';
    readonly operation: KJRegionOperation;
    /** Ring counts partition the flat sources array in operand order. */
    readonly operands: readonly {
        readonly fillRule: KJRegionFillRule;
        readonly count: number;
    }[];
}
/** Reference operands first, then previous results in evaluation order. */
export interface KJRegionStep {
    readonly operation: KJRegionOperation;
    readonly left: number;
    readonly right: number;
}
export interface KJAlgebraicSequenceRequest {
    readonly operands: readonly KJRegionOperand[];
    readonly steps: readonly KJRegionStep[];
}
export interface KJAlgebraicSequence extends Omit<KJAlgebraicRegion, 'schema' | 'operation'> {
    readonly schema: 'kjdraw.algebraic-sequence.v1';
    readonly steps: readonly KJRegionStep[];
}
export interface KJNetworkCurve {
    readonly start: readonly [number, number, number];
    readonly end: readonly [number, number, number];
    readonly bulge: number;
}
/** A partial sweep measured in SDK radians, with 2*Math.PI per turn. */
export interface KJNetworkArc extends KJAlgebraicCircle {
    readonly startAngle: number;
    readonly endAngle: number;
    /** When present, use the original DXF degrees divided by 360 for this phase.
     * Its conversion to SDK radians must match the corresponding angle. */
    readonly startAngleDegrees?: number;
    readonly endAngleDegrees?: number;
}
export interface KJArcEndpointBounds {
    readonly source: number;
    /** Vertex indices in source traversal order. */
    readonly start: number;
    readonly end: number;
    /** Non-exact tips lie within radius * 2^(3-bits) of the intended tip. */
    readonly bits: number;
    /** Tighter bounds when two ordinary endpoints need different precisions. */
    readonly startBits?: number;
    readonly endBits?: number;
    readonly startExact: boolean;
    readonly endExact: boolean;
}
export type KJNetworkSource = KJNetworkCurve | KJAlgebraicCircle | KJNetworkArc;
export interface KJNetworkUse {
    readonly source: number;
    readonly reverse: boolean;
    /** Present for center-based circles and arcs. Matches KJAlgebraicEdge.index. */
    readonly half?: 0 | 1;
}
export interface KJAlgebraicNetwork {
    readonly schema: 'kjdraw.algebraic-network.v1';
    readonly sources: readonly KJNetworkSource[];
    /** One entry per angle-based ARC, omitted if none are present. */
    readonly angleBounds?: readonly KJArcEndpointBounds[];
    /** Explicitly opt in to incidence on occupied arcs. Absent for full support order. */
    readonly angularContacts?: 'occupied';
    readonly exponent: number;
    readonly points: readonly KJAlgebraicPoint[];
    readonly edges: readonly {
        readonly from: number;
        readonly to: number;
        readonly uses: readonly KJNetworkUse[];
    }[];
    /** Half-edge 2*i follows edge i, 2*i+1 traverses it backwards. */
    readonly walks: readonly (readonly number[])[];
    /** Faces reference walks. Face zero is unbounded. A tree contributes
     * an inner walk to its containing face without removing any area. */
    readonly faces: readonly {
        readonly shell: number | null;
        readonly holes: readonly number[];
    }[];
}
export declare const arrangementSpanLimit = 131072;
export declare function constructBoundary(request: KJPlanarContourRequest, options: KJContourBackendOptions): Promise<KJAlgebraicBoundary>;
export declare function constructRegion(request: KJAlgebraicRegionRequest, options: KJContourBackendOptions): Promise<KJAlgebraicRegion>;
export declare function constructSequence(request: KJAlgebraicSequenceRequest, options: KJContourBackendOptions): Promise<KJAlgebraicSequence>;
/** Exhaustive contact replay on the original directed spans, before copy
 * elimination. This checks the subdivision, not the face embedding. */
export type KJNetworkContactAudit = {
    readonly spans: number;
    /** Support pairs explicitly solved after any exact reductions. */
    readonly pairs: number;
    readonly uses: number;
} & ({
    readonly method: 'all-pairs';
} | {
    readonly method: 'indexed-pairs';
    readonly separatedPairs: number;
    readonly equivalentPairs: number;
} | {
    readonly method: 'atom-sweep';
    readonly branchPairs: number;
    readonly branches: number;
    readonly verticals: number;
    readonly columns: number;
    readonly tipTests: number;
});
export declare function constructNetwork(curves: readonly KJNetworkSource[], options: KJNetworkOptions): Promise<KJAlgebraicNetwork>;
export declare function constructAuditedNetwork(curves: readonly KJNetworkSource[], options: KJNetworkOptions): Promise<Readonly<{
    network: KJAlgebraicNetwork;
    audit: Readonly<KJNetworkContactAudit>;
    embedding: Readonly<{
        components: number;
        halfEdges: number;
        faces: number;
        sections: number;
        visits: number;
        method: 'fan-and-sections';
    }> | Readonly<{
        components: number;
        halfEdges: number;
        faces: number;
        sections: number;
        visits: number;
        method: 'fan-and-witnesses';
        witnessColumns: number;
    }>;
}>>;
export declare function constructSlabNetwork(curves: readonly KJNetworkSource[], options: KJNetworkOptions, slabs: SlabCuts): Promise<KJAlgebraicNetwork>;
export declare function freezeNetwork(g: KJAlgebraicNetwork): KJAlgebraicNetwork;
export interface KJNetworkOperand {
    readonly fillRule: KJRegionFillRule;
    /** Directed curves may be unordered. Their signed endpoint counts must balance. */
    readonly curves: readonly KJNetworkSource[];
}
export interface KJNetworkRegionRequest {
    readonly operation: KJRegionOperation;
    readonly operands: readonly [KJNetworkOperand, KJNetworkOperand];
}
export interface KJAlgebraicNetworkRegion {
    readonly schema: 'kjdraw.algebraic-network-region.v1';
    readonly operation: KJRegionOperation;
    /** Counts partition network.sources in operand order. */
    readonly operands: readonly {
        readonly fillRule: KJRegionFillRule;
        readonly count: number;
    }[];
    readonly network: KJAlgebraicNetwork;
    /** Sorted indices into network.faces. Face zero is always outside. */
    readonly filledFaces: readonly number[];
    /** Simple loops of network half-edges, filled on the left. */
    readonly loops: readonly (readonly number[])[];
}
export declare function fillNetwork(network: KJAlgebraicNetwork, operation: KJRegionOperation, operands: readonly {
    fillRule: KJRegionFillRule;
    count: number;
}[]): KJAlgebraicNetworkRegion;
