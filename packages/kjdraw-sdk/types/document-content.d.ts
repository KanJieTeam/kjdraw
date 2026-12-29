import type { KJDocumentState } from './schema.js';
export declare function documentParts(state: KJDocumentState): Generator<[string, string?]>;
export declare function documentFingerprint(state: KJDocumentState): string;
export declare function planContent(state: KJDocumentState): Promise<{
    fingerprint: string;
    digest: string;
}>;
