import type { KJDocument } from './document.js';
export declare function bindXref(target: KJDocument, xrefId: string, source: KJDocument): Promise<{
    layoutId: string | null;
    insertId: string | null;
    blockRecordId: string;
    entityCount: number;
    idMap: {
        [k: string]: string;
    };
}>;
export declare function importPaperLayout(target: KJDocument, source: KJDocument, layoutId: string): Promise<{
    layoutId: string | null;
    insertId: string | null;
    blockRecordId: string;
    entityCount: number;
    idMap: {
        [k: string]: string;
    };
}>;
