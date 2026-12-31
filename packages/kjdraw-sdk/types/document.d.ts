import type { KJObjectKind, KJTableName } from './constants.js';
import { KJTransaction } from './transaction.js';
import { KJCoreWorkerDocumentSession, type KJWorkerBatchOptions } from './kernel/worker-document.js';
import { KJCoreDocumentSession, type KJCoreDocumentBatches } from './kernel/wasm-document.js';
import type { KJDocumentOptions, KJDocumentMetadata, KJDocumentSpaces, KJDocumentState, KJLegacyScene, KJObjectRecord, KJReadonlyObjectRecord, KJRevisionRecord, KJValidationResult } from './schema.js';
import type { ReadonlyDeep } from './utils.js';
export interface KJDocumentHistory {
    canUndo: boolean;
    canRedo: boolean;
    undoLabel: string | null;
    redoLabel: string | null;
    undoCount: number;
    redoCount: number;
    undoTarget: Readonly<KJDocumentHistoryTarget> | null;
    redoTarget: Readonly<KJDocumentHistoryTarget> | null;
}
export interface KJDocumentHistoryTarget {
    id: string;
    label: string;
    revision: number;
    source: string;
}
export interface KJDocumentHistoryPreview {
    target: Readonly<KJDocumentHistoryTarget>;
    /** Detached content branch with no history or authority. */
    document: KJDocument;
}
export declare const KJ_DOCUMENT_HISTORY_ARCHIVE_SCHEMA: 'com.kanjie.kjdraw.document-history@1';
export declare const KJ_DOCUMENT_HISTORY_ARCHIVE_LIMIT = 50;
export declare const KJ_DOCUMENT_HISTORY_ARCHIVE_MAX_BYTES = 16777216;
export interface KJDocumentHistoryArchiveEntry {
    label: string;
    source: string;
    revision: number;
    before: KJDocumentState;
    after: KJDocumentState;
}
/** Optional local recovery data, separate from portable KJD/DXF content and approval plans. */
export interface KJDocumentHistoryArchive {
    schema: typeof KJ_DOCUMENT_HISTORY_ARCHIVE_SCHEMA;
    documentId: string;
    documentRevision: number;
    documentFingerprint: string;
    baselineRevision: number;
    undo: KJDocumentHistoryArchiveEntry[];
    redo: KJDocumentHistoryArchiveEntry[];
}
export interface KJDocumentHistoryArchiveOptions {
    /** Nearest undo/redo entries combined, at most 50. */
    limit?: number;
    maxBytes?: number;
}
export interface KJDocumentAuthority {
    commit(serialized: string, expectedRevision: number): Promise<string | KJDocumentState> | string | KJDocumentState;
    serialize(): string | KJDocumentState;
    close(): void;
}
export interface KJDocumentConstructorOptions {
    historyLimit?: number;
}
export interface KJDocumentQuery {
    kind?: KJObjectKind;
    type?: string;
    ownerId?: string;
    includeErased?: boolean;
}
export interface KJEntityCopyOptions extends Omit<KJDocumentQuery, 'kind'> {
    /** Exclude top-level payload fields before allocating the detached copy. */
    omitPayloadFields?: readonly string[];
}
export interface KJProgressiveCopyOptions extends KJEntityCopyOptions {
    signal?: AbortSignal;
    batchSize?: number;
}
type ProjectedFields = ReadonlyDeep<Record<string, unknown>>;
type IdentifiedFields = {
    readonly id: string;
    readonly fields: ProjectedFields;
};
export interface KJDocumentTransactionOptions {
    expectedRevision?: number;
    metadata?: Record<string, unknown>;
    at?: string;
    author?: unknown;
    source?: string;
}
export interface KJDocumentHistoryOptions {
    expectedRevision?: number;
    /** Exact next entry captured during review; checked inside the document queue. */
    targetHistoryId?: string;
    at?: string;
    author?: unknown;
    source?: string;
}
export interface KJDocumentTableView {
    currentId: string | null;
    records: ReadonlyArray<KJReadonlyObjectRecord>;
}
export type KJDocumentInput = KJDocumentOptions | KJDocumentState | KJLegacyScene | Record<string, unknown>;
export interface KJDocumentChangePayload {
    /** Present for verified in-place updates with unchanged entity membership. */
    readonly changedEntityIds?: readonly string[];
    document: ReadonlyDeep<KJDocumentState>;
    revision: ReadonlyDeep<KJRevisionRecord> | undefined;
    history: Readonly<KJDocumentHistory>;
}
export interface KJDocumentBeforeCommitPayload {
    before: ReadonlyDeep<KJDocumentState>;
    after: ReadonlyDeep<KJDocumentState>;
    revision: ReadonlyDeep<KJRevisionRecord>;
}
/** A synchronous observer failure after commit, undo or redo. The operation
 * remains successful; diagnostic listeners cannot veto an accepted change. */
export interface KJDocumentListenerErrorPayload {
    eventName: 'document:after-commit' | 'document:change' | 'document:undo' | 'document:redo' | 'document:history';
    documentId: string;
    documentRevision: number;
    error: unknown;
}
interface KJDocumentEvents {
    'document:before-commit': KJDocumentBeforeCommitPayload;
    'document:after-commit': KJDocumentChangePayload;
    'document:change': KJDocumentChangePayload;
    'document:undo': KJDocumentChangePayload;
    'document:redo': KJDocumentChangePayload;
    'document:history': Readonly<KJDocumentHistory>;
    'document:listener-error': Readonly<KJDocumentListenerErrorPayload>;
}
export declare class KJDocument {
    #private;
    constructor(input?: KJDocumentInput, options?: KJDocumentConstructorOptions);
    static create(options?: KJDocumentOptions & KJDocumentConstructorOptions): KJDocument;
    static open(input: string | KJDocumentState | KJLegacyScene | Record<string, unknown>, options?: KJDocumentConstructorOptions): KJDocument;
    /** Parse once while a worker independently opens the same immutable KJD. */
    static prepareWorkerOpen(source: string): (session: KJCoreWorkerDocumentSession) => KJDocument;
    static openWorkerPrepared(source: string, session: KJCoreWorkerDocumentSession): KJDocument;
    /** Read staged maps without allocating a second document-sized text buffer. */
    static prepareWorkerBatchOpen(source: Blob, options: KJWorkerBatchOptions): Promise<(session: KJCoreWorkerDocumentSession) => KJDocument>;
    /** Assemble detached, current-schema JSON pages. Nothing is published until
     * the complete graph, including cross-page references, passes validation. */
    static openObjectPages(metadata: string, objectCount: number, pages: AsyncIterable<string>, signal?: AbortSignal): Promise<KJDocument>;
    /** Take ownership of a new native session and read its validated graph once. */
    static fromCoreSession(session: KJCoreDocumentSession, metadata: string, signal?: AbortSignal): Promise<KJDocument>;
    /** Detached copy-on-write branch at the current revision. Shares unchanged
     * internal records, never authority, listeners, queued work or undo history.
     * Edits on either branch still undergo normal document validation. */
    fork(): KJDocument;
    /** True only for the exact same immutable revision, e.g. a fresh fork. */
    sharesStateWith(other: KJDocument): boolean;
    /** Candidate changes by record identity, in target order then removals.
     * A copied record may have identical content. Includes erased records. */
    changedRecordIds(other: KJDocument): readonly string[];
    /** Changed non-object sections, excluding revision bookkeeping. */
    changedSections(other: KJDocument): string[];
    get id(): string;
    get revision(): number;
    get schemaVersion(): number;
    get hasAuthoritativeBackend(): boolean;
    get history(): Readonly<KJDocumentHistory>;
    /** Preview the actual next history snapshot without invoking or altering history. */
    previewHistory(kind: 'undo' | 'redo', options?: KJDocumentHistoryOptions): KJDocumentHistoryPreview;
    /** Establish an import/open baseline without changing content or audit records. Host-only. */
    clearHistory(options?: Pick<KJDocumentHistoryOptions, 'expectedRevision'>): Promise<Readonly<KJDocumentHistory>>;
    /** Export bounded engine snapshots for a trusted host's local session store. */
    exportHistory(options?: KJDocumentHistoryArchiveOptions): ReadonlyDeep<KJDocumentHistoryArchive>;
    /** Validate a local archive against current content, then install fresh history identities.
     * No geometry, document revision or saved approval registry is restored here. */
    restoreHistory(input: unknown, options?: Pick<KJDocumentHistoryOptions, 'expectedRevision'>): Promise<Readonly<KJDocumentHistory>>;
    on<Name extends keyof KJDocumentEvents>(name: Name, listener: (payload: KJDocumentEvents[Name]) => void, options?: {
        signal?: AbortSignal;
    }): () => boolean;
    once<Name extends keyof KJDocumentEvents>(name: Name, listener: (payload: KJDocumentEvents[Name]) => void, options?: {
        signal?: AbortSignal;
    }): () => boolean;
    snapshot(): ReadonlyDeep<KJDocumentState>;
    /** Cached per revision so rendering can resolve system variables without a full snapshot. */
    get header(): ReadonlyDeep<KJDocumentState['header']>;
    /** Lightweight immutable document metadata without cloning the object graph. */
    get metadata(): ReadonlyDeep<KJDocumentMetadata>;
    /** Object ID of the root dictionary. */
    get namedObjectsDictionaryId(): string;
    /** Test opaque payload names without cloning their values or the drawing. */
    hasOpaquePayloadPrefix(prefix: string): boolean;
    /** Return a detached copy of one opaque payload if present. */
    getOpaquePayload(id: string): unknown;
    /** Lightweight immutable layout/space registry without cloning the object graph. */
    get spaces(): ReadonlyDeep<KJDocumentSpaces>;
    toJSON({ includeRevisions }?: {
        includeRevisions?: boolean;
    }): KJDocumentState;
    serialize({ pretty, includeRevisions }?: {
        pretty?: boolean;
        includeRevisions?: boolean;
    }): string;
    fingerprint(): string;
    /** SHA-256 of the complete canonical document, including revisions.
     * Cached only for this immutable state. Reject a concurrent replacement. */
    contentDigest(): Promise<string>;
    validate(): KJValidationResult;
    snapshotContext(): ReadonlyDeep<Pick<KJDocumentState, 'header' | 'spaces'>>;
    /** The audit trail is distinct from the bounded undo stack. Do not invent
     * missing records when opening a document saved without revisions. */
    getRevisionsAfter(revision: number): ReadonlyDeep<KJRevisionRecord[]>;
    get usesStreamedFingerprint(): boolean;
    /** Serialize one immutable revision as complete JSON object maps. The
     * limit is a UTF-8 byte budget. A single larger record travels alone. */
    serializeObjectBatches(batchLimit?: number, options?: {
        includeRevisions?: boolean;
        utf8?: false;
    }): {
        metadata: string;
        objectCount: number;
        batches: Generator<string>;
    };
    serializeObjectBatches(batchLimit: number | undefined, options: {
        includeRevisions?: boolean;
        utf8: true;
    }): {
        metadata: string;
        objectCount: number;
        batches: Generator<Uint8Array>;
    };
    serializeObjectBatches(batchLimit: number | undefined, options: {
        includeRevisions?: boolean;
        utf8: boolean;
    }): {
        metadata: string;
        objectCount: number;
        batches: Generator<string | Uint8Array>;
    };
    /** Decode a KJD without accepting replacement characters in invalid UTF-8. */
    static openBytes(source: Uint8Array, options?: KJDocumentConstructorOptions): KJDocument;
    /** Inverse of serializeObjectBatches. Accept streamed bytes from a Worker
     * or text pages directly, using the same graph checks as DXF page imports. */
    static openObjectBatches(source: {
        metadata: string | object;
        objectCount: number;
        batches: Iterable<string | Uint8Array> | AsyncIterable<string | Uint8Array>;
    }, options?: KJDocumentConstructorOptions & {
        signal?: AbortSignal;
    }): Promise<KJDocument>;
    /** Capture one revision. Each yielded map is detached from the live document. */
    objectBatches(batchSize?: number, serialized?: boolean): KJCoreDocumentBatches;
    /** Deferred sessions must read back exactly the same content. Do not stall
     * editing while the worker opens, and reject if it loses the race. */
    bindWorkerAuthorityAsync(session: KJCoreWorkerDocumentSession, expectedRevision: number, isCurrent?: () => boolean): Promise<this>;
    /** A host may hand an already prepared drawing back to the same session.
     * A matching revision alone never authorizes binding another document. */
    bindWorkerAuthority(session: KJCoreWorkerDocumentSession, expectedRevision: number): this;
    bindAuthority(session: KJDocumentAuthority): this;
    unbindAuthority(): boolean;
    /** Read one retained header field without copying unrelated native DXF sections. */
    getHeaderValue<K extends keyof KJDocumentState['header'] & string>(key: K): ReadonlyDeep<KJDocumentState['header'][K]>;
    getHeaderValue(key: string, field: string): unknown;
    /** Query retained TABLES records in source order. Normalized style tables are separate. */
    getNativeDxfTableRecords(type: string): ReadonlyArray<{
        readonly type: string;
        readonly tags: ReadonlyArray<{
            readonly code: number;
            readonly value: string | number;
        }>;
    }>;
    /** Stop at the first matching group on a live entity, without cloning all entity payloads. */
    someEntitySourceTag(code: number, predicate: (value: string | number) => boolean): boolean;
    getObject(id: string, { includeErased }?: {
        includeErased?: boolean;
    }): KJReadonlyObjectRecord | null;
    listObjects({ kind, type, ownerId, includeErased }?: KJDocumentQuery): ReadonlyArray<KJReadonlyObjectRecord>;
    /** Model-space owner, without allocating the paper-space list. */
    get modelSpaceId(): string;
    getObjectType(id: string): string | null;
    listEntityIds(options?: Omit<KJDocumentQuery, 'kind'>): string[];
    /** Return only live entities with at least one matching payload field. */
    listEntityPayloadFields(keys: readonly string[], options: {
        ownerId?: string;
        includeId: true;
    }): IdentifiedFields[];
    listEntityPayloadFields(keys: readonly string[], options?: {
        ownerId?: string;
        includeId?: false;
    }): ProjectedFields[];
    listEntityPayloadFields(keys: readonly string[], options: {
        ownerId?: string;
        includeId?: boolean;
    }): (IdentifiedFields | ProjectedFields)[];
    copyEntities(options?: KJEntityCopyOptions): KJObjectRecord[];
    /** Preserve input order and repeated IDs. Skip non-entities, erased and missing IDs. */
    copyEntitiesById(ids: readonly string[], options?: Pick<KJEntityCopyOptions, 'omitPayloadFields'>): KJObjectRecord[];
    /** Pin a single revision even if the host edits the drawing between progress callbacks. */
    copyEntitiesProgressively(options?: KJProgressiveCopyOptions, onProgress?: (copied: number, total: number) => unknown): Promise<KJObjectRecord[]>;
    listEntities(options?: Omit<KJDocumentQuery, 'kind'>): ReadonlyArray<KJReadonlyObjectRecord>;
    getTable(name: KJTableName | string): Readonly<KJDocumentTableView> | null;
    getActiveLayout(): KJReadonlyObjectRecord | null;
    transact<TResult>(label: string, work: (transaction: KJTransaction) => TResult | Promise<TResult>, options?: KJDocumentTransactionOptions): Promise<TResult>;
    undo(options?: KJDocumentHistoryOptions): Promise<boolean>;
    redo(options?: KJDocumentHistoryOptions): Promise<boolean>;
}
export {};
