import type { KJDocument } from './document.js';
import type { KJTransaction } from './transaction.js';
import type { KJDocumentState } from './schema.js';
export type PlateOperation = {
    kind: 'create';
    id: string;
    width: number;
    height: number;
    rows: number;
    columns: number;
    diameter: number;
    margin?: number;
    origin?: [number, number];
} | {
    kind: 'update';
    id: string;
    width?: number;
    height?: number;
    rows?: number;
    columns?: number;
    diameter?: number;
    margin?: number;
} | {
    kind: 'moveHole' | 'editRow';
    id: string;
    hole: number;
    x: number;
    y: number;
} | {
    kind: 'setDiameter';
    id: string;
    holes: number[];
    diameter: number;
};
interface Dimensions {
    id: string;
    width: number;
    height: number;
    rows: number;
    columns: number;
    diameter: number;
    margin: number;
    origin: [number, number];
}
interface Bore {
    x: number;
    y: number;
    diameter: number;
}
export interface PlateState extends Dimensions {
    outlineId: string;
    dimensionIds: [string, string];
    holes: Array<Bore & {
        hole: number;
        entityId: string;
        labelId: string;
        /** Hole number, absolute X, absolute Y and diameter, in that order. */
        rowIds: [string, string, string, string];
    }>;
    quantities: Array<{
        diameter: number;
        count: number;
        entityId: string;
    }>;
    entityIds: string[];
}
/** Read a detached view. Reject stale bindings instead of silently replacing user geometry. */
export declare function readPlate(doc: KJDocument, id: string): PlateState | null;
/** Apply inside a host transaction. Each part has a deterministic identity. */
export declare function applyPlateInTransaction(tx: KJTransaction, op: PlateOperation): PlateState;
/** One atomic, revision-checked operation and one undo step. */
export declare function applyPlateOperation(doc: KJDocument, op: PlateOperation, expectedRevision?: number): Promise<PlateState>;
/** Called once by the document before validation. Geometry and numeric table
 * edits share this transaction and its undo entry, including after KJD reopen. */
export declare function syncPlateAssociations(tx: KJTransaction, before: KJDocumentState): void;
export {};
