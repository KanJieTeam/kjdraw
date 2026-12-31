import type { KJDocument } from './document.js';
import type { KJReadonlyObjectRecord } from './schema.js';
import { type KJNetworkOptions } from './planar-contours.js';
export type KJPlanPoint = [number, number];
type P = KJPlanPoint;
type Row = KJReadonlyObjectRecord;
export interface KJPlanIssue {
    kind: 'dangle' | 'undershoot' | 'overshoot' | 'pseudo' | 'overlap' | 'gap' | 'pointCount' | 'excluded';
    ids: string[];
    location: P;
    distance?: number;
    count?: number;
    area?: number;
}
export interface KJPlanScope {
    layerId?: string;
    tolerance?: number;
    backend?: KJNetworkOptions;
}
export interface KJPlanRoute {
    points: P[];
    length: number;
    branches: P[];
}
export type KJPlanEdit = {
    kind: 'moveEdge';
    id: string;
    edge: number;
    delta: P;
} | {
    kind: 'trace';
    start: P;
    end: P;
    candidate?: number;
    targetLayerId?: string;
} | {
    kind: 'avoid';
    points: P[];
    targetLayerId?: string;
};
export interface KJPlanPreview {
    revision: number;
    documentId: string;
    edit: KJPlanEdit;
    update: {
        id: string;
        points: P[];
    }[];
    create: {
        points: P[];
        closed: boolean;
        holes: P[][];
    }[];
    issues: KJPlanIssue[];
    routes: KJPlanRoute[];
}
/** Tolerance classifies short defects. It never merges otherwise distinct junctions. */
export declare function inspectPlanNetwork(rows: readonly Row[], scope?: KJPlanScope): Promise<KJPlanIssue[]>;
/** Approving a preview binds the exact geometry to this document and revision. */
export declare function previewPlanEdit(doc: KJDocument, request: KJPlanEdit, scope?: KJPlanScope): Promise<KJPlanPreview>;
/** A host can revoke a queued approval before the transaction begins. */
export declare function applyPlanEdit(doc: KJDocument, preview: KJPlanPreview, canApply?: () => boolean): Promise<string[]>;
/** Enumerate alternative simple routes by deviating at branch vertices of the shortest route. */
export declare function tracePlanPaths(rows: readonly Row[], start: P, end: P, scope?: KJPlanScope): Promise<KJPlanRoute[]>;
export declare function inspectPlanFaces(rows: readonly Row[], scope?: KJPlanScope): Promise<KJPlanIssue[]>;
export declare function inspectPlanLayers(rows: readonly Row[], scope: KJPlanScope & {
    layerId: string;
    otherLayerId: string;
    rule: 'onePoint' | 'containsPoint' | 'exclusive';
}): Promise<KJPlanIssue[]>;
export {};
