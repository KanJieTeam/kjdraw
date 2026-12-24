import type { KJDocument } from './document.js';
import type { KJTransaction } from './transaction.js';
export type DrawingRow = Readonly<Record<string, string | number>>;
export type DrawingRecipe = (transaction: KJTransaction, row: DrawingRow) => void;
export interface DrawingDataOptions {
    /** Trusted host callbacks only. Recipes cannot be embedded in a file. */
    recipes?: Readonly<Record<string, DrawingRecipe>>;
    expectedRevision?: number;
    signal?: AbortSignal;
}
/** Parse a JSON array, RFC-style CSV or tab-separated data pasted from Excel. */
export declare function parseDrawingData(source: string, format: 'json' | 'csv' | 'tsv'): DrawingRow[];
/** Apply all rows under one revision guard. Any invalid row rolls back the batch. */
export declare function applyDrawingData(document: KJDocument, input: readonly DrawingRow[], options?: DrawingDataOptions): Promise<number>;
