import type { KJDocument } from './document.js';
import type { KJDraftPoint as P } from './drafting.js';
import type { KJDrawSDK } from './sdk.js';
import { type KJSnapCandidate, type KJSnapMode, type KJSnapOptions, type KJSnapPointInput } from './snapping.js';
import { type AffineMatrix3 } from './geometry/matrix3.js';
import { type KJExtraInput, type KJExtraSpec } from './drafting-extras-geometry.js';
export interface KJExtraSnaps {
    /** A missing layer inherits OSMODE. An empty mode list disables snapping on this layer. */
    layers?: Record<string, readonly KJSnapMode[]>;
    distance?: number | null;
    divisions?: number | null;
    origin?: P | null;
}
export declare function getDraftingSnaps(doc: KJDocument): KJExtraSnaps;
export declare function setDraftingSnaps(doc: KJDocument, patch: KJExtraSnaps): void;
export declare function draftingCoordinate(doc: KJDocument, raw: string): string;
export declare function draftingSnap(cursor: KJSnapPointInput, options: KJSnapOptions & {
    document: KJDocument;
}, sdk?: Pick<KJDrawSDK, 'snap'>): Readonly<KJSnapCandidate> | undefined;
export declare function traceDraftingChain(doc: KJDocument, startId: string, options?: {
    spaceId?: string;
    tolerance?: number;
    allBranches?: boolean;
    branchIds?: readonly string[];
}): {
    ids: string[];
    branches: string[];
};
export interface KJExtraPreview {
    revision: number;
    spaceId: string;
    selection: string[];
    branches: string[];
    alternatives: KJExtraSpec[];
    create: KJExtraSpec[];
    change: {
        id: string;
        spec: KJExtraSpec;
        matrix?: AffineMatrix3;
    }[];
    erase: string[];
}
export declare function previewDraftingExtra(doc: KJDocument, input: KJExtraInput, spaceId?: string): KJExtraPreview;
/** Rebuild inside the guarded document queue. A stale preview cannot cross revisions. */
export declare function applyDraftingExtra(doc: KJDocument, input: KJExtraInput, expectedRevision: number, active?: () => boolean): Promise<string[]>;
