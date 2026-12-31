export interface KJWorkerBatchOptions {
    metadata: string | object;
    objectCount: number;
    byteLengths: readonly number[];
    batches: Iterable<Uint8Array> | AsyncIterable<Uint8Array>;
    signal?: AbortSignal;
}
type Awaitable<T> = T | Promise<T>;
type Commit = (source: string, expectedRevision: number) => Awaitable<string | number>;
export interface KJWorkerDocumentOptions {
    revision: number;
    createFingerprintAccumulator?: () => unknown;
    preparedDrawing?: {
        source: string | Blob;
        documentId: string;
        fingerprint: string;
    };
    objectDeltaVersion?: number;
    commit: Commit;
    commitObjectDelta?: Commit;
    serialize: () => Awaitable<string>;
    close: () => void;
}
/** The host owns the Worker and the RPC transport. Each session belongs to
 * one drawing. A lost reply may have advanced the Worker, so fail closed. */
export declare class KJCoreWorkerDocumentSession {
    #private;
    readonly objectDeltaVersion: number;
    constructor(options: KJWorkerDocumentOptions);
    get closed(): boolean;
    get revision(): number;
    get supportsObjectDelta(): boolean;
    /** Reserve a previously unbound session until the full readback validates. */
    claimDeferred(): void;
    /** Release the prepared source immediately after checking the one-time handoff. */
    claimPrepared(source: string | Blob, documentId: string, revision: number, fingerprint: string): void;
    serialize(): Promise<string>;
    commit(source: string, expectedRevision?: number): Promise<string>;
    /** A numeric acknowledgment requires an independent full-document readback. */
    commitObjectDelta(source: string, expectedRevision?: number): Promise<string | number>;
    close(): void;
}
export {};
