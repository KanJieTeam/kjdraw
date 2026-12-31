import type { KJDocument } from './document.js';
type XY = readonly [number, number];
type Segment = readonly [XY, XY];
export interface BaseReviewOptions {
    /** Distance in the new drawing's units. */
    tolerance?: number;
    /** Optional user-provided corresponding point pairs, old then new. */
    controls?: readonly [Segment, Segment];
}
/** Compare XY geometry on like-named layers across independently imported
 * drawings. A candidate registration is for human review, never proof of identity.
 * The transform maps (x,y) to (a*x-b*y+dx, b*x+a*y+dy) for m=[a,b,dx,dy]. */
export declare function reviewBaseRevision(before: KJDocument, after: KJDocument, options?: BaseReviewOptions & {
    noteIds?: readonly string[];
}): {
    readonly unsupportedOld: readonly string[];
    readonly unsupportedNew: readonly string[];
    readonly old: number;
    readonly incoming: number;
    readonly status: 'insufficient';
    readonly notes: readonly {
        readonly id: string;
        readonly text: string;
        readonly position: readonly [number, number, number];
        readonly height: number;
        readonly rotation: number;
    }[];
    readonly skipped: readonly {
        readonly id: string;
        readonly reason: string;
    }[];
    readonly beforeRevision: number;
    readonly afterRevision: number;
} | {
    readonly unsupportedOld: readonly string[];
    readonly unsupportedNew: readonly string[];
    readonly old: number;
    readonly incoming: number;
    readonly status: 'ambiguous';
    readonly notes: readonly {
        readonly id: string;
        readonly text: string;
        readonly position: readonly [number, number, number];
        readonly height: number;
        readonly rotation: number;
    }[];
    readonly skipped: readonly {
        readonly id: string;
        readonly reason: string;
    }[];
    readonly beforeRevision: number;
    readonly afterRevision: number;
} | {
    readonly pairs: readonly (readonly [string, string])[];
    readonly clusters: readonly {
        readonly old: readonly string[];
        readonly incoming: readonly string[];
    }[];
    readonly uncertain: readonly {
        readonly old: readonly string[];
        readonly incoming: readonly string[];
        readonly net: number | null;
    }[];
    readonly support: number;
    readonly unsupportedOld: readonly string[];
    readonly unsupportedNew: readonly string[];
    readonly old: number;
    readonly incoming: number;
    readonly m: readonly [number, number, number, number];
    readonly status: 'review';
    readonly removed: readonly string[];
    readonly added: readonly string[];
    readonly notes: readonly {
        readonly id: string;
        readonly text: string;
        readonly position: readonly [number, number, number];
        readonly height: number;
        readonly rotation: number;
    }[];
    readonly skipped: readonly {
        readonly id: string;
        readonly reason: string;
    }[];
    readonly beforeRevision: number;
    readonly afterRevision: number;
};
export type BaseRevisionReview = ReturnType<typeof reviewBaseRevision>;
/** Append only explicitly checked notes in a fresh layer on the new drawing.
 * No source layer, style, DXF extension data or original handle is copied. */
export declare function transferReviewNotes(after: KJDocument, review: BaseRevisionReview, options: {
    approved: boolean;
    ids: readonly string[];
    signal?: AbortSignal;
}): Promise<string[]>;
export interface RevisionCloudArea {
    bounds: readonly [number, number, number, number];
    ids: readonly string[];
}
/** Group intersecting padded change envelopes. A removed ID is prefixed with '-' and an added ID with '+'. */
export declare function revisionCloudAreas(review: BaseRevisionReview, margin?: number): RevisionCloudArea[];
export declare function cloudVertices([x, y, u, v]: RevisionCloudArea['bounds']): {
    point: number[];
    bulge: number;
}[];
export declare function addRevisionClouds(after: KJDocument, review: BaseRevisionReview, opts: {
    approved: boolean;
    indices?: readonly number[];
    margin?: number;
    signal?: AbortSignal;
}): Promise<string[]>;
export {};
