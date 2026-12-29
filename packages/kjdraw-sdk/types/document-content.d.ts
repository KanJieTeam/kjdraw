import type { KJDocumentState, KJObjectRecord } from './schema.js';
type FrozenRecords = WeakMap<KJObjectRecord, 'frozen' | 'canonical'>;
export declare function documentParts(state: KJDocumentState, frozen?: FrozenRecords): Generator<[string, string?]>;
export declare function documentFingerprint(state: KJDocumentState, frozen?: FrozenRecords): string;
export declare function planContent(state: KJDocumentState, frozen?: FrozenRecords): Promise<{
    fingerprint: string;
    digest: string;
}>;
export {};
