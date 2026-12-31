import type { KJDocumentState } from '../schema.js';
type WasmNumberFunction = (...values: number[]) => number | bigint;
export interface KJCoreDocumentExports {
    memory: WebAssembly.Memory;
    kjcore_abi_magic: WasmNumberFunction;
    kjcore_document_model_version: WasmNumberFunction;
    kjcore_alloc_u8: WasmNumberFunction;
    kjcore_free_u8: WasmNumberFunction;
    kjcore_document_open_kjd: WasmNumberFunction;
    kjcore_document_close: WasmNumberFunction;
    kjcore_document_validate: WasmNumberFunction;
    kjcore_document_revision: WasmNumberFunction;
    kjcore_document_serialize_kjd: WasmNumberFunction;
    kjcore_document_fingerprint: WasmNumberFunction;
    kjcore_document_commit_kjd: WasmNumberFunction;
    kjcore_byte_result_len: WasmNumberFunction;
    kjcore_byte_result_ptr?: WasmNumberFunction;
    kjcore_byte_result_value: WasmNumberFunction;
    kjcore_last_error?: WasmNumberFunction;
    kjcore_document_export_page?: WasmNumberFunction;
    kjcore_document_import_begin?: WasmNumberFunction;
    kjcore_document_import_append?: WasmNumberFunction;
    kjcore_document_import_validate_step?: WasmNumberFunction;
    kjcore_document_import_finish?: WasmNumberFunction;
    kjcore_document_import_abort?: WasmNumberFunction;
    kjcore_document_object_delta_version?: WasmNumberFunction;
    kjcore_document_commit_object_delta?: WasmNumberFunction;
}
export type KJCoreDocumentModule = KJCoreDocumentExports | {
    exports: KJCoreDocumentExports;
};
export type KJCoreDocumentInput = string | Record<string, unknown>;
type WorkerPage = KJCoreDocumentInput | Uint8Array;
export declare class KJCoreDocumentSession {
    #private;
    constructor(exports: KJCoreDocumentExports, handle: number);
    get closed(): boolean;
    get revision(): number;
    validate(): true;
    serialize(): string;
    /** Read a consistent snapshot without a document-sized UTF-8 or JSON buffer. */
    readState(): KJDocumentState;
    /** Allow input, cancellation and painting between native export pages. */
    readStateAsync(signal?: AbortSignal): Promise<KJDocumentState>;
    fingerprint(): string;
    commit(source: KJCoreDocumentInput, expectedRevision?: number): string;
    /** Commit with native validation when the host requests a separate readback. */
    commitValidated(source: KJCoreDocumentInput, expectedRevision?: number): number;
    /** The transport negotiates both capability and a known wire format. */
    get objectDeltaVersion(): 0 | 1;
    get supportsObjectDelta(): boolean;
    /** v1 returns the accepted change set as JSON, not a complete KJD. */
    commitObjectDelta(source: KJCoreDocumentInput, expectedRevision?: number): string;
    close(): boolean;
}
export declare function openKJCoreDocumentSession(wasmModuleOrInstance: KJCoreDocumentModule | unknown, source: KJCoreDocumentInput): KJCoreDocumentSession;
export declare function canonicalizeKjdWithKJCore(wasmModuleOrInstance: KJCoreDocumentModule | unknown, source: KJCoreDocumentInput): string;
/** A KJD root without objects, followed by maps of complete records keyed by ID. */
export interface KJCoreDocumentBatches {
    metadata: KJCoreDocumentInput;
    objectCount: number;
    batches: Iterable<KJCoreDocumentInput>;
    signal?: AbortSignal;
}
export interface KJCoreDocumentBatchStream extends Omit<KJCoreDocumentBatches, 'batches'> {
    batches: Iterable<WorkerPage> | AsyncIterable<WorkerPage>;
}
export declare function openKJCoreDocumentBatches(module: unknown, input: KJCoreDocumentBatches): KJCoreDocumentSession;
export declare function openKJCoreDocumentBatchStream(module: unknown, input: KJCoreDocumentBatchStream): Promise<KJCoreDocumentSession>;
export interface KJCoreDocumentAuthority {
    readonly id: 'kanjie.kjcore.document-wasm';
    readonly authoritative: true;
    readonly modelVersion: number;
    open(source: KJCoreDocumentInput): KJCoreDocumentSession;
    openBatches?(source: KJCoreDocumentBatches): KJCoreDocumentSession;
    openBatchStream?(source: KJCoreDocumentBatchStream): Promise<KJCoreDocumentSession>;
}
export declare function createKJCoreDocumentAuthority(wasmModuleOrInstance: KJCoreDocumentModule | unknown): Readonly<KJCoreDocumentAuthority>;
export declare const KJCORE_DOCUMENT_MODEL_VERSION = 1;
export {};
