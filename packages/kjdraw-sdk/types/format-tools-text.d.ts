import type { KJDocument } from './document.js';
type Part = {
    type: string;
    payload: Record<string, unknown>;
};
export declare function planTextConversion(doc: KJDocument, id: string, mode: 'split' | 'vectorize'): {
    ownerId: string | null;
    parts: Part[];
    count: number;
};
export declare function splitText(doc: KJDocument, id: string, options?: {
    keepOriginal?: boolean;
}): Promise<string[]>;
export declare function vectorizeText(doc: KJDocument, id: string, options?: {
    keepOriginal?: boolean;
}): Promise<string[]>;
export {};
