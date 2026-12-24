import type { KJDocument } from './document.js';
import type { KJReadonlyObjectRecord as Entity } from './schema.js';
export interface DrawingIssue {
    code: string;
    severity: 'error' | 'warning';
    entityIds: string[];
    message: string;
}
export type DrawingRule = (entities: readonly Entity[]) => Iterable<DrawingIssue>;
export interface DrawingAuditOptions {
    /** Minimum positive separation in drawing units. Zero disables clearance checks. */
    minSpacing?: number;
    /** Disable pairwise checks for structural-only validation. */
    spatial?: boolean;
    /** Distance below which a segment is reported as degenerate. Repairs still require exact equality. */
    tolerance?: number;
    maxPairs?: number;
    maxIssues?: number;
    rules?: readonly DrawingRule[];
}
/** Read-only QA. A truncated audit always returns an explicit warning. */
export declare function auditDrawing(doc: KJDocument, options?: DrawingAuditOptions): DrawingIssue[];
export interface DrawingRepair {
    readonly code: 'duplicate' | 'zero-length';
    readonly entityId: string;
    readonly keepId?: string;
}
export interface DrawingRepairPlan {
    readonly documentId: string;
    readonly revision: number;
    readonly entityIds: readonly string[];
    readonly repairs: readonly DrawingRepair[];
}
/** Plans are immutable capabilities scoped to one live document and revision. */
export declare function planDrawingRepairs(doc: KJDocument): DrawingRepairPlan;
export declare function applyDrawingRepairs(doc: KJDocument, plan: DrawingRepairPlan, options: {
    approved: boolean;
}): Promise<string[]>;
export interface DrawingDiff {
    added: string[];
    removed: string[];
    modified: string[];
    unchanged: string[];
}
/** Compare entity records by persistent KJD identity, independent of array order. */
export declare function diffDrawings(before: KJDocument, after: KJDocument): DrawingDiff;
export declare const DRAWING_DIFF_COLORS: Readonly<{
    added: "#16c784";
    removed: "#f44d58";
    modified: "#facc15";
    unchanged: "#8994a3";
}>;
/** Draw one model-space comparison frame without changing either document. */
export declare function renderDrawingDiff(canvas: HTMLCanvasElement, before: KJDocument, after: KJDocument): DrawingDiff;
export interface DrawingDXFVerification {
    ok: boolean;
    sourceCount: number;
    reopenedCount: number;
    generatedPictureEntities?: number;
    issues: string[];
}
/** Check the SDK ASCII DXF round-trip against the source revision. */
export declare function verifyDrawingDXF(doc: KJDocument): Promise<DrawingDXFVerification>;
