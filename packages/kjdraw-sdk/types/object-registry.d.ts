import type { KJDocumentState, KJObjectRecord } from './schema.js';
export declare function envelope(state: KJDocumentState): Omit<KJDocumentState, 'objects'>;
export declare function forkRegistry(source: KJDocumentState, fields: Omit<KJDocumentState, 'objects'>): KJDocumentState;
export declare function publishRegistry(state: KJDocumentState): void;
export declare function registryKeys(state: KJDocumentState): string[];
export declare function lookupRecord(state: KJDocumentState, id: string): KJObjectRecord | undefined;
export declare function replaceRecord(state: KJDocumentState, record: KJObjectRecord): void;
export declare function replacementIds(before: KJDocumentState, after: KJDocumentState): string[] | undefined;
export declare function associatedDimensionIds(state: KJDocumentState): readonly string[];
