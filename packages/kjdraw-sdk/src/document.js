// Generated from document.ts by scripts/build-typescript.mjs. Do not edit directly.
import { syncPlanTools } from './plan-tools-constraints.js';
import { documentFingerprint, planContent } from './document-content.js';
import { KJ_EVENT_NAMES } from './constants.js';
import { KJEventBus } from './events.js';
import { KJRevisionConflictError, KJTransactionError, KJValidationError } from './errors.js';
import { createEmptyDocumentState, migrateDocumentState, validateDocumentState, validateDocumentStateAsync } from './schema.js';
import { DxfLinePages, isDxfImport, yieldImportTask } from './import-scheduler.js';
import { syncPlateAssociations } from './engineering.js';
import { KJTransaction } from './transaction.js';
import { envelope, forkRegistry, lookupRecord, publishRegistry, registryKeys, replaceRecord, replacementIds } from './object-registry.js';
import { normalizeStandardEntityPayload } from './standard-entities.js';
import { KJCoreWorkerDocumentSession } from './kernel/worker-document.js';
import { KJCoreDocumentSession } from './kernel/wasm-document.js';
import { createId } from './ids.js';
import { canonicalStringify, clone, deepFreeze, nowIso, stableHash, fromHexHandle, toHexHandle } from './utils.js';
export const KJ_DOCUMENT_HISTORY_ARCHIVE_SCHEMA = 'com.kanjie.kjdraw.document-history@1';
export const KJ_DOCUMENT_HISTORY_ARCHIVE_LIMIT = 50;
export const KJ_DOCUMENT_HISTORY_ARCHIVE_MAX_BYTES = 16777216;
function copyEntity(row, omitted) {
    if (!omitted?.length) return clone(row);
    const payload = {
        ...row.payload
    };
    for (const key of omitted)delete payload[key];
    return clone({
        ...row,
        payload
    });
}
function normalizeNativeObject(object) {
    object.handle = object.handle.replace(/[a-z]/g, (value)=>value.toUpperCase());
    object.type = object.type.replace(/[a-z]/g, (value)=>value.toUpperCase());
    for (const [key, value] of Object.entries({
        ownerId: null,
        name: null,
        payload: {},
        extension: {},
        erased: false,
        source: null
    })){
        if (!Object.hasOwn(object, key)) object[key] = value;
    }
}
function objectDelta(before, after) {
    const { objects: old, revisions, revision, metadata, header, ...rest } = before;
    const { objects: current, revisions: history, revision: next, metadata: newMeta, header: newHeader, ...other } = after;
    const record = history.at(-1);
    if (next !== revision + 1 || record?.revision !== next || history.length !== revisions.length + 1 || revisions.some((entry, i)=>entry !== history[i]) || canonicalStringify(rest) !== canonicalStringify(other)) return null;
    const objects = Object.create(null);
    for (const id of Object.keys(current)){
        if (old[id] !== current[id]) objects[id] = current[id];
    }
    for (const id of Object.keys(old))if (!Object.hasOwn(current, id)) objects[id] = null;
    const delta = {
        documentId: after.documentId,
        revision: next,
        record,
        objects
    };
    if (canonicalStringify(header) !== canonicalStringify(newHeader)) delta.header = newHeader;
    if (canonicalStringify(metadata) !== canonicalStringify(newMeta)) delta.metadata = newMeta;
    return delta;
}
function validReplacements(before, after, ids) {
    for (const id of ids){
        const old = lookupRecord(before, id), next = lookupRecord(after, id);
        if (!old || !next || old.kind !== 'entity' || next.kind !== 'entity' || old.erased || next.erased || old.id !== id || next.id !== id || next.handle !== old.handle || next.type !== old.type || old.type !== 'LINE' && old.type !== 'CIRCLE' || old.ownerId !== next.ownerId || next.payload.contractVersion !== 1 || next.payload.layerId != null && !after.tables.layers.recordIds.includes(next.payload.layerId)) return false;
        normalizeStandardEntityPayload(next.type, next.payload);
    }
    return true;
}
function validateChange(before, after) {
    const ids = replacementIds(before, after);
    if (ids?.length && validReplacements(before, after, ids)) {
        const structural = (state)=>{
            const { revisions, revision, metadata, ...rest } = envelope(state);
            return canonicalStringify(rest);
        };
        if (structural(before) === structural(after)) return Object.freeze(ids);
    }
    validateDocumentState(after, {
        previousState: before
    });
    return undefined;
}
function applyReceipt(before, candidate, sent, received, ids) {
    const expected = JSON.parse(sent);
    for (const object of Object.values(expected.objects))if (object) normalizeNativeObject(object);
    const accepted = JSON.parse(received);
    if (canonicalStringify(accepted) !== canonicalStringify(expected)) {
        throw new KJValidationError('Authoritative backend returned a mismatched object delta');
    }
    for (const [id, object] of Object.entries(accepted.objects)){
        if (object) replaceRecord(candidate, object);
    }
    if (accepted.header) candidate.header = accepted.header;
    if (accepted.metadata) candidate.metadata = accepted.metadata;
    candidate.revisions[candidate.revisions.length - 1] = accepted.record;
    if (!ids || !validReplacements(before, candidate, ids)) validateDocumentState(candidate, {
        previousState: before
    });
    return candidate;
}
function contentForFingerprint(state) {
    return {
        ...state,
        revision: 0,
        revisions: [],
        metadata: {
            ...state.metadata,
            modifiedAt: null
        }
    };
}
function createTransactionState(state) {
    return forkRegistry(state, {
        ...envelope(state),
        header: {
            ...state.header,
            systemVariables: {
                ...state.header.systemVariables
            }
        },
        tables: Object.fromEntries(Object.entries(state.tables).map(([name, table])=>[
                name,
                {
                    currentId: table.currentId,
                    recordIds: [
                        ...table.recordIds
                    ]
                }
            ])),
        spaces: {
            ...state.spaces,
            paperSpaceIds: [
                ...state.spaces.paperSpaceIds
            ],
            layoutIds: [
                ...state.spaces.layoutIds
            ]
        },
        resources: Object.fromEntries(Object.entries(state.resources).map(([name, collection])=>[
                name,
                {
                    ...collection
                }
            ])),
        opaquePayloads: {
            ...state.opaquePayloads
        },
        revisions: [
            ...state.revisions
        ],
        metadata: {
            ...state.metadata,
            tags: [
                ...state.metadata.tags
            ],
            custom: {
                ...state.metadata.custom
            }
        }
    });
}
function historyState(state) {
    const snapshot = forkRegistry(state, {
        ...envelope(state),
        revisions: []
    });
    publishRegistry(snapshot);
    return snapshot;
}
function freezeParsedTree(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
        for (const item of value)freezeParsedTree(item);
    } else {
        for (const key of Object.keys(value))freezeParsedTree(value[key]);
    }
    Object.freeze(value);
}
export class KJDocument {
    #state;
    #events = new KJEventBus();
    #undo = [];
    #redo = [];
    #historyLimit;
    #historyBaselineRevision;
    #activeTransaction = null;
    _ownsTransaction(transaction) {
        return this.#activeTransaction !== null && !this.#activeTransaction.closed && transaction._draft() === this.#activeTransaction._draft();
    }
    #queue = Promise.resolve();
    #authority = null;
    #snapshotCache = null;
    #headerCache = null;
    #fingerprintCache = null;
    #planContent = null;
    #frozenRecords = new WeakMap();
    #queryCache = new Map();
    #tableCache = new Map();
    #ownerEntityIndex = null;
    #nonEntityIds = null;
    constructor(input = {}, options = {}){
        const candidate = input;
        const state = candidate?.schema || Array.isArray(candidate?.entities) || Array.isArray(candidate?.layers) ? migrateDocumentState(input) : createEmptyDocumentState(input);
        validateDocumentState(state);
        this.#state = clone(state);
        this.#historyLimit = Math.max(1, Number(options.historyLimit ?? 500));
        this.#historyBaselineRevision = state.revision;
    }
    static create(options = {}) {
        return new KJDocument(options, options);
    }
    static open(input, options = {}) {
        return new KJDocument(typeof input === 'string' ? JSON.parse(input) : input, options);
    }
    static prepareWorkerOpen(source) {
        if (typeof source !== 'string') throw new KJValidationError('Expected a serialized worker drawing');
        const state = JSON.parse(source);
        validateDocumentState(state);
        const document = KJDocument.create();
        document.#adoptState(state);
        document.#historyBaselineRevision = state.revision;
        return KJDocument.#prepareWorkerAttachment(document, source);
    }
    static openWorkerPrepared(source, session) {
        let finish;
        try {
            finish = KJDocument.prepareWorkerOpen(source);
        } catch (error) {
            try {
                session.close();
            } catch  {}
            throw error;
        }
        return finish(session);
    }
    static async prepareWorkerBatchOpen(source, options) {
        const { metadata, objectCount, batches, signal } = options;
        const lengths = [
            ...options.byteLengths
        ];
        async function* pages() {
            const decoder = new TextDecoder('utf-8', {
                fatal: true
            });
            let index = 0, offset = 0;
            for await (const page of batches){
                signal?.throwIfAborted();
                if (!(page instanceof Uint8Array) || page.byteLength === 0 || page.byteLength !== lengths[index++] || (offset += page.byteLength) > source.size) throw new KJValidationError('Invalid staged worker page length');
                yield decoder.decode(page);
            }
            if (index !== lengths.length || offset !== source.size) throw new KJValidationError('Incomplete staged worker drawing');
        }
        const document = await KJDocument.openObjectPages(typeof metadata === 'string' ? metadata : JSON.stringify(metadata), objectCount, pages(), signal);
        return KJDocument.#prepareWorkerAttachment(document, source);
    }
    static #prepareWorkerAttachment(document, source) {
        const fingerprint = document.fingerprint();
        let pending = source;
        return (session)=>{
            if (pending === undefined || !(session instanceof KJCoreWorkerDocumentSession)) throw new KJValidationError('Invalid or consumed worker attachment');
            const prepared = pending;
            pending = undefined;
            session.claimPrepared(prepared, document.id, document.revision, fingerprint);
            document.#authority = session;
            return document;
        };
    }
    static async openObjectPages(metadata, objectCount, pages, signal) {
        if (!Number.isSafeInteger(objectCount) || objectCount < 0) throw new KJValidationError('Invalid object count');
        const state = JSON.parse(metadata);
        if (!state || typeof state !== 'object' || Array.isArray(state) || typeof state.spaces?.modelSpaceId !== 'string' || !state.spaces.modelSpaceId || Object.hasOwn(state, 'objects') && (!state.objects || typeof state.objects !== 'object' || Array.isArray(state.objects) || Object.keys(state.objects).length)) {
            throw new KJValidationError('Invalid object page metadata');
        }
        state.objects = Object.create(null);
        const document = KJDocument.create();
        document.#preferBatches = true;
        const model = state.spaces?.modelSpaceId;
        const large = objectCount >= 8192 && typeof model === 'string';
        let ordered = large;
        const entities = [], other = [];
        const blockCounts = new Map();
        let all;
        let loaded = 0;
        signal?.throwIfAborted();
        for await (const page of pages){
            signal?.throwIfAborted();
            const records = JSON.parse(page);
            if (!records || typeof records !== 'object' || Array.isArray(records)) throw new KJValidationError('Invalid object page');
            const keys = Object.keys(records);
            if (!keys.length || (loaded += keys.length) > objectCount) throw new KJValidationError('Invalid object page length');
            for (const id of keys){
                const record = records[id];
                if (!record || record.id !== id || Object.hasOwn(state.objects, id)) throw new KJValidationError('Invalid or duplicate object page ID');
                state.objects[id] = record;
                if (large && record.kind === 'entity' && !record.erased) {
                    freezeParsedTree(record);
                    document.#frozenRecords.set(record, 'frozen');
                }
                if (!ordered) continue;
                if (id.length <= 10 && /^\d+$/.test(id)) ordered = false;
                else if (record.kind !== 'entity') other.push(id);
                else if (record.erased || typeof record.ownerId !== 'string') ordered = false;
                else {
                    const owner = record.ownerId;
                    const index = owner === model ? entities.length : blockCounts.get(owner) ?? 0;
                    if (state.objects[owner]?.payload?.entityIds?.[index] !== id) ordered = false;
                    else if (owner === model) entities.push(record);
                    else {
                        all ??= entities.slice();
                        blockCounts.set(owner, index + 1);
                    }
                    all?.push(record);
                }
            }
        }
        if (pages instanceof DxfLinePages) {
            const { prefix, coordinates, handles, startHandle, layers } = pages.packet;
            const members = state.objects[model]?.payload.entityIds;
            if (!ordered || all || !members || members.length || entities.length || !prefix.startsWith('entity-') || handles && handles.length !== objectCount - loaded) {
                throw new KJValidationError('Invalid DXF line resources');
            }
            const seed = fromHexHandle(startHandle);
            let deadline = performance.now() + 8;
            for (const values of coordinates){
                if (!(values instanceof Float64Array) || values.length % 7 || loaded + values.length / 7 > objectCount) {
                    throw new KJValidationError('Invalid DXF line page');
                }
                loaded += values.length / 7;
                for(let j = 0; j < values.length; j += 7){
                    const index = entities.length;
                    if (index % 512 === 0 && performance.now() >= deadline) {
                        await yieldImportTask();
                        signal?.throwIfAborted();
                        deadline = performance.now() + 8;
                    }
                    const id = prefix + index.toString(36);
                    const layerIndex = values[j + 6];
                    const layerId = layers[layerIndex];
                    if (!Number.isInteger(layerIndex) || typeof layerId !== 'string' || !layerId || Object.hasOwn(state.objects, id)) throw new KJValidationError('Invalid DXF line identity');
                    const originalHandle = handles?.[index] ?? null;
                    if (handles && (typeof originalHandle !== 'string' || !/^[0-9A-F]+$/.test(originalHandle))) throw new KJValidationError('Invalid DXF line handle');
                    const handle = originalHandle ?? toHexHandle(seed + BigInt(index));
                    const start = [
                        values[j],
                        values[j + 1],
                        values[j + 2]
                    ];
                    const end = [
                        values[j + 3],
                        values[j + 4],
                        values[j + 5]
                    ];
                    const degenerate = Math.hypot(end[0] - start[0], end[1] - start[1]) <= 1e-15 && Math.abs(end[2] - start[2]) <= 1e-15;
                    Object.freeze(start);
                    Object.freeze(end);
                    const extension = {
                        hyperlinks: [],
                        reactorIds: [],
                        xdata: {},
                        xrecordIds: []
                    };
                    Object.freeze(extension.hyperlinks);
                    Object.freeze(extension.reactorIds);
                    Object.freeze(extension.xdata);
                    Object.freeze(extension.xrecordIds);
                    const record = {
                        erased: false,
                        extension: Object.freeze(extension),
                        handle,
                        id,
                        kind: 'entity',
                        name: null,
                        ownerId: model,
                        payload: Object.freeze({
                            contractVersion: 1,
                            degenerate,
                            end,
                            layerId,
                            start
                        }),
                        source: Object.freeze({
                            entityIndex: index,
                            format: 'DXF',
                            originalHandle,
                            scope: 'model-space'
                        }),
                        type: 'LINE'
                    };
                    Object.freeze(record);
                    document.#frozenRecords.set(record, 'canonical');
                    state.objects[id] = record;
                    members.push(id);
                    entities.push(record);
                }
            }
        }
        if (loaded !== objectCount) throw new KJValidationError('Incomplete object pages');
        await validateDocumentStateAsync(state, signal);
        signal?.throwIfAborted();
        document.#adoptState(state);
        document.#historyBaselineRevision = state.revision;
        const members = state.objects[model]?.payload.entityIds;
        const byOwner = new Map();
        if (ordered) {
            for (const [owner, count] of blockCounts){
                const ids = state.objects[owner]?.payload.entityIds;
                if (!Array.isArray(ids) || ids.length !== count) {
                    ordered = false;
                    break;
                }
                byOwner.set(owner, ids);
            }
        }
        if (ordered && Array.isArray(members) && members.length === entities.length && members.length >= 8192) {
            document.#ownerEntityIndex = byOwner.set(model, members);
            document.#nonEntityIds = other;
            document.#queryCache.set('entity||' + model + '|0', Object.freeze(entities));
            document.#queryCache.set('entity|||0', all ? Object.freeze(all) : entities);
        } else {
            await document.#prepareLargeDrawing(signal);
        }
        return document;
    }
    static async fromCoreSession(session, metadata, signal) {
        try {
            const expected = JSON.parse(metadata);
            const state = await session.readStateAsync(signal);
            if (state.documentId !== expected.documentId || state.revision !== expected.revision) throw new KJValidationError('Imported document identity changed');
            await validateDocumentStateAsync(state, signal);
            signal?.throwIfAborted();
            const document = KJDocument.create();
            document.#adoptState(state);
            document.#historyBaselineRevision = state.revision;
            await document.#prepareLargeDrawing(signal);
            document.#authority = session;
            return document;
        } catch (error) {
            session.close();
            throw error;
        }
    }
    fork() {
        const branch = KJDocument.create({
            historyLimit: this.#historyLimit
        });
        branch.#state = this.#state;
        branch.#frozenRecords = this.#frozenRecords;
        branch.#historyBaselineRevision = this.#state.revision;
        branch.#snapshotCache = this.#snapshotCache;
        branch.#fingerprintCache = this.#fingerprintCache;
        return branch;
    }
    sharesStateWith(other) {
        return this.#state === other.#state;
    }
    changedRecordIds(other) {
        const left = this.#state, right = other.#state;
        if (left === right) return [];
        const replacements = replacementIds(left, right) ?? replacementIds(right, left);
        if (replacements && replacements.length < 2) return replacements;
        const changed = [];
        const wanted = replacements && new Set(replacements);
        for (const id of registryKeys(right)){
            if (wanted ? wanted.has(id) : lookupRecord(left, id) !== lookupRecord(right, id)) changed.push(id);
        }
        if (!wanted) for (const id of registryKeys(left)){
            if (!Object.hasOwn(right.objects, id)) changed.push(id);
        }
        return changed;
    }
    changedSections(other) {
        const left = envelope(this.#state), right = envelope(other.#state);
        return [
            ...new Set([
                ...Object.keys(left),
                ...Object.keys(right)
            ])
        ].filter((key)=>key !== 'revision' && key !== 'revisions' && canonicalStringify(left[key]) !== canonicalStringify(right[key]));
    }
    get id() {
        return this.#state.documentId;
    }
    get revision() {
        return this.#state.revision;
    }
    get schemaVersion() {
        return this.#state.schemaVersion;
    }
    get hasAuthoritativeBackend() {
        return this.#authority != null && !(this.#authority instanceof KJCoreWorkerDocumentSession && this.#authority.closed);
    }
    get history() {
        return Object.freeze({
            canUndo: this.#undo.length > 0,
            canRedo: this.#redo.length > 0,
            undoLabel: this.#undo.at(-1)?.label ?? null,
            redoLabel: this.#redo.at(-1)?.label ?? null,
            undoCount: this.#undo.length,
            redoCount: this.#redo.length,
            undoTarget: this.#historyTarget(this.#undo.at(-1)),
            redoTarget: this.#historyTarget(this.#redo.at(-1))
        });
    }
    #historyTarget(entry) {
        return entry ? Object.freeze({
            id: entry.id,
            label: entry.label,
            revision: entry.revision,
            source: entry.source
        }) : null;
    }
    #requireHistoryTarget(kind, options) {
        if (options.expectedRevision != null && Number(options.expectedRevision) !== this.#state.revision) {
            throw new KJRevisionConflictError(Number(options.expectedRevision), this.#state.revision, {
                documentId: this.id
            });
        }
        const entry = (kind === 'undo' ? this.#undo : this.#redo).at(-1);
        if (options.targetHistoryId !== undefined && (typeof options.targetHistoryId !== 'string' || !options.targetHistoryId || entry?.id !== options.targetHistoryId)) {
            throw new KJValidationError(`The reviewed ${kind} history target is unavailable or changed; read history and propose again`);
        }
        return entry;
    }
    previewHistory(kind, options = {}) {
        if (kind !== 'undo' && kind !== 'redo') throw new KJValidationError('History preview requires undo or redo');
        const entry = this.#requireHistoryTarget(kind, options);
        if (!entry) throw new KJValidationError(`No ${kind} history is available in this document session`);
        const branch = this.fork(), source = kind === 'undo' ? entry.before : entry.after;
        branch.#adoptState(forkRegistry(source, {
            ...envelope(source),
            revision: this.#state.revision,
            revisions: this.#state.revisions
        }), null);
        return Object.freeze({
            target: this.#historyTarget(entry),
            document: branch
        });
    }
    clearHistory(options = {}) {
        return this.#enqueue(()=>{
            if (options.expectedRevision != null && options.expectedRevision !== this.revision) throw new KJRevisionConflictError(options.expectedRevision, this.revision);
            this.#undo = [];
            this.#redo = [];
            this.#historyBaselineRevision = this.revision;
            this.#events.emit(KJ_EVENT_NAMES.HISTORY, this.history);
            return this.history;
        });
    }
    exportHistory(options = {}) {
        const limit = options.limit ?? KJ_DOCUMENT_HISTORY_ARCHIVE_LIMIT;
        const maxBytes = options.maxBytes ?? KJ_DOCUMENT_HISTORY_ARCHIVE_MAX_BYTES;
        if (!Number.isSafeInteger(limit) || limit < 1 || limit > KJ_DOCUMENT_HISTORY_ARCHIVE_LIMIT || !Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > KJ_DOCUMENT_HISTORY_ARCHIVE_MAX_BYTES) throw new KJValidationError('History archive requires limit 1–50 and maxBytes 1024–16777216');
        const undoCount = Math.min(this.#undo.length, Math.ceil(limit / 2) + Math.max(0, Math.floor(limit / 2) - this.#redo.length));
        const redoCount = Math.min(this.#redo.length, limit - undoCount);
        const projectEntry = ({ label, source, revision, before, after })=>({
                label,
                source,
                revision,
                before,
                after
            });
        const archive = {
            schema: KJ_DOCUMENT_HISTORY_ARCHIVE_SCHEMA,
            documentId: this.id,
            documentRevision: this.revision,
            documentFingerprint: this.fingerprint(),
            baselineRevision: this.#historyBaselineRevision,
            undo: [],
            redo: []
        };
        const undo = undoCount ? this.#undo.slice(-undoCount).reverse() : [], redo = redoCount ? this.#redo.slice(-redoCount).reverse() : [];
        let byteLength = new TextEncoder().encode(JSON.stringify(archive)).length;
        let undoFull = false, redoFull = false;
        for(let index = 0; index < Math.max(undo.length, redo.length); index++){
            for (const kind of [
                'undo',
                'redo'
            ]){
                const entry = (kind === 'undo' ? undo : redo)[index];
                if (!entry || (kind === 'undo' ? undoFull : redoFull)) continue;
                const projected = projectEntry(entry), addition = new TextEncoder().encode(JSON.stringify(projected)).length + (archive[kind].length ? 1 : 0);
                if (byteLength + addition > maxBytes) {
                    if (kind === 'undo') undoFull = true;
                    else redoFull = true;
                    continue;
                }
                archive[kind].unshift(projected);
                byteLength += addition;
            }
            if (undoFull && redoFull) break;
        }
        if (this.#undo.length + this.#redo.length > 0 && !archive.undo.length && !archive.redo.length) throw new KJValidationError('One history snapshot exceeds the local archive byte limit');
        return deepFreeze(clone(archive));
    }
    restoreHistory(input, options = {}) {
        return this.#enqueue(()=>{
            if (options.expectedRevision != null && options.expectedRevision !== this.revision) throw new KJRevisionConflictError(options.expectedRevision, this.revision);
            if (!input || typeof input !== 'object' || Array.isArray(input)) throw new KJValidationError('History archive must be an object');
            const serialized = canonicalStringify(input);
            if (!serialized || new TextEncoder().encode(serialized).length > KJ_DOCUMENT_HISTORY_ARCHIVE_MAX_BYTES) throw new KJValidationError('History archive exceeds the 16 MiB limit');
            const archive = clone(input);
            if (Object.keys(archive).sort().join(',') !== 'baselineRevision,documentFingerprint,documentId,documentRevision,redo,schema,undo' || archive.schema !== KJ_DOCUMENT_HISTORY_ARCHIVE_SCHEMA || archive.documentId !== this.id || archive.documentRevision !== this.revision || archive.documentFingerprint !== this.fingerprint()) throw new KJValidationError('History archive does not match the current document identity, revision or content fingerprint');
            if (!Number.isSafeInteger(archive.baselineRevision) || archive.baselineRevision < 0 || archive.baselineRevision > this.revision) throw new KJValidationError('History archive baseline revision is invalid');
            if (!Array.isArray(archive.undo) || !Array.isArray(archive.redo) || archive.undo.length + archive.redo.length > KJ_DOCUMENT_HISTORY_ARCHIVE_LIMIT) throw new KJValidationError('History archive exceeds the 50 step limit');
            const content = (state)=>canonicalStringify(contentForFingerprint(state));
            for (const entry of [
                ...archive.undo,
                ...archive.redo
            ]){
                if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).sort().join(',') !== 'after,before,label,revision,source' || typeof entry.label !== 'string' || entry.label.length > 1024 || typeof entry.source !== 'string' || entry.source.length > 256 || entry.source === 'adapter:dxf-ascii' || !Number.isSafeInteger(entry.revision) || entry.revision <= archive.baselineRevision || entry.revision > this.revision) throw new KJValidationError('Invalid history archive entry or attempt to undo the import baseline');
                for (const state of [
                    entry.before,
                    entry.after
                ]){
                    validateDocumentState(state);
                    if (state.documentId !== this.id || !Number.isSafeInteger(state.revision) || state.revision < archive.baselineRevision || state.revision > this.revision || state.revisions.length !== 0) throw new KJValidationError('History snapshot identity, revision or audit trail is invalid');
                    if (Object.entries(state.objects).some(([id, record])=>record.id !== id)) throw new KJValidationError('History snapshot object IDs do not match their registry keys');
                }
                if (entry.before.revision >= entry.after.revision) throw new KJValidationError('History snapshot revisions are not ordered');
                const recorded = this.#state.revisions.find((record)=>record.revision === entry.revision);
                if (!recorded || recorded.kind !== 'commit' || recorded.label !== entry.label || recorded.source !== entry.source) throw new KJValidationError('History entry is not bound to a recorded document commit');
            }
            let current = content(this.#state);
            for (const entry of [
                ...archive.undo
            ].reverse()){
                if (content(entry.after) !== current) throw new KJValidationError('Undo history snapshot chain does not match current or adjacent content');
                current = content(entry.before);
            }
            current = content(this.#state);
            for (const entry of [
                ...archive.redo
            ].reverse()){
                if (content(entry.before) !== current) throw new KJValidationError('Redo history snapshot chain does not match current or adjacent content');
                current = content(entry.after);
            }
            const renew = (entry)=>({
                    ...entry,
                    id: createId('history')
                });
            this.#undo = archive.undo.slice(-this.#historyLimit).map(renew);
            this.#redo = archive.redo.slice(-this.#historyLimit).map(renew);
            this.#historyBaselineRevision = archive.baselineRevision;
            this.#events.emit(KJ_EVENT_NAMES.HISTORY, this.history);
            return this.history;
        });
    }
    on(name, listener, options) {
        return this.#events.on(name, listener, options);
    }
    once(name, listener, options) {
        return this.#events.once(name, listener, options);
    }
    snapshot() {
        this.#snapshotCache ??= deepFreeze(clone(this.#state));
        return this.#snapshotCache;
    }
    get header() {
        return this.#headerCache ??= deepFreeze(clone(this.#state.header));
    }
    get metadata() {
        return deepFreeze(clone(this.#state.metadata));
    }
    get namedObjectsDictionaryId() {
        return this.#state.namedObjectsDictionaryId;
    }
    hasOpaquePayloadPrefix(prefix) {
        const data = this.#state.opaquePayloads;
        if (data) {
            for(const key in data)if (Object.hasOwn(data, key) && key.startsWith(prefix)) return true;
        }
        return false;
    }
    getOpaquePayload(id) {
        const data = this.#state.opaquePayloads;
        return data && Object.hasOwn(data, id) ? clone(data[id]) : undefined;
    }
    get spaces() {
        return deepFreeze(clone(this.#state.spaces));
    }
    toJSON({ includeRevisions = true } = {}) {
        const state = clone(this.#state);
        if (!includeRevisions) state.revisions = [];
        return state;
    }
    serialize({ pretty = false, includeRevisions = true } = {}) {
        return canonicalStringify(this.toJSON({
            includeRevisions
        }), pretty ? 2 : 0) ?? '';
    }
    fingerprint() {
        this.#fingerprintCache ??= documentFingerprint(this.#state, this.#frozenRecords);
        return this.#fingerprintCache;
    }
    async contentDigest() {
        const state = this.#state;
        const pending = this.#planContent ??= planContent(state, this.#frozenRecords);
        try {
            const result = await pending;
            if (this.#state !== state) throw new KJValidationError('Document changed during content binding');
            this.#fingerprintCache ??= result.fingerprint;
            return result.digest;
        } catch (error) {
            if (this.#planContent === pending) this.#planContent = null;
            throw error;
        }
    }
    validate() {
        return validateDocumentState(this.#state, {
            throwOnError: false
        });
    }
    #context;
    snapshotContext() {
        const header = this.header;
        if (this.#context?.header !== header) this.#context = Object.freeze({
            header,
            spaces: this.spaces
        });
        return this.#context;
    }
    getRevisionsAfter(revision) {
        if (!Number.isSafeInteger(revision) || revision < -1) throw new KJValidationError('Invalid revision cursor');
        return deepFreeze(clone(this.#state.revisions.filter((row)=>row.revision > revision)));
    }
    #preferBatches = false;
    get usesStreamedFingerprint() {
        if (this.#preferBatches) return true;
        const model = lookupRecord(this.#state, this.modelSpaceId)?.payload.entityIds;
        return Array.isArray(model) && model.length >= 8192 || registryKeys(this.#state).length >= 8192;
    }
    serializeObjectBatches(batchLimit = 1024 * 1024, { includeRevisions = true, utf8 = false } = {}) {
        if (!Number.isSafeInteger(batchLimit) || batchLimit < 2) throw new RangeError('Invalid object batch byte limit');
        const state = this.#state, keys = registryKeys(state);
        const metadata = JSON.stringify({
            ...envelope(state),
            revisions: includeRevisions ? state.revisions : [],
            objects: {}
        });
        function* pages() {
            const encoder = new TextEncoder();
            const emit = (parts)=>{
                const text = '{' + parts.join(',') + '}';
                return utf8 ? encoder.encode(text) : text;
            };
            let parts = [], size = 2;
            for (const id of keys){
                const entry = JSON.stringify(id) + ':' + JSON.stringify(lookupRecord(state, id));
                const length = /^[\x00-\x7f]*$/.test(entry) ? entry.length : encoder.encode(entry).length;
                if (parts.length && size + 1 + length > batchLimit) {
                    yield emit(parts);
                    parts = [];
                    size = 2;
                }
                size += length + (parts.length ? 1 : 0);
                parts.push(entry);
            }
            if (parts.length) yield emit(parts);
        }
        return {
            metadata,
            objectCount: keys.length,
            batches: pages()
        };
    }
    static openBytes(source, options = {}) {
        if (!(source instanceof Uint8Array)) throw new KJValidationError('Expected KJD bytes');
        const document = KJDocument.open(new TextDecoder('utf-8', {
            fatal: true
        }).decode(source), options);
        document.#preferBatches = true;
        return document;
    }
    static async openObjectBatches(source, options = {}) {
        const { metadata, objectCount, batches } = source;
        const { signal } = options;
        signal?.throwIfAborted();
        async function* pages() {
            const decoder = new TextDecoder('utf-8', {
                fatal: true
            });
            for await (const batch of batches){
                signal?.throwIfAborted();
                if (typeof batch === 'string') yield batch;
                else if (batch instanceof Uint8Array) yield decoder.decode(batch);
                else throw new KJValidationError('Invalid serialized object batch');
            }
        }
        const document = await KJDocument.openObjectPages(typeof metadata === 'string' ? metadata : JSON.stringify(metadata), objectCount, pages(), signal);
        if (options.historyLimit !== undefined) document.#historyLimit = Math.max(1, Number(options.historyLimit));
        return document;
    }
    objectBatches(batchSize = 512, serialized = false) {
        if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new KJValidationError('Invalid object batch size');
        const { objects, ...metadata } = this.#state;
        const keys = Object.keys(objects);
        function* batches() {
            for(let start = 0; start < keys.length; start += batchSize){
                const page = Object.create(null);
                const end = Math.min(start + batchSize, keys.length);
                for(let i = start; i < end; i++){
                    const id = keys[i];
                    page[id] = objects[id];
                }
                yield serialized ? JSON.stringify(page) : clone(page);
            }
        }
        return {
            metadata: clone(metadata),
            objectCount: keys.length,
            batches: batches()
        };
    }
    async bindWorkerAuthorityAsync(session, expectedRevision, isCurrent = ()=>true) {
        if (!(session instanceof KJCoreWorkerDocumentSession)) throw new KJValidationError('Expected a worker document session');
        session.claimDeferred();
        try {
            const verify = ()=>{
                if (!isCurrent() || this.hasAuthoritativeBackend || session.closed || this.revision !== expectedRevision || session.revision !== expectedRevision) {
                    throw new KJValidationError('Deferred worker belongs to an obsolete document session');
                }
            };
            verify();
            const raw = await session.serialize();
            verify();
            const accepted = JSON.parse(raw);
            validateDocumentState(accepted);
            const serialized = this.serialize();
            const received = canonicalStringify(accepted);
            if (received !== serialized && received !== canonicalStringify(this.#canonicalAuthorityCandidate(serialized))) {
                throw new KJValidationError('Deferred worker returned a mismatched drawing');
            }
            return await this.#enqueue(()=>{
                verify();
                this.#authority = session;
                return this;
            });
        } catch (error) {
            try {
                session.close();
            } catch  {}
            throw error;
        }
    }
    bindWorkerAuthority(session, expectedRevision) {
        if (this.#authority !== session || !(session instanceof KJCoreWorkerDocumentSession) || session.closed || session.revision !== expectedRevision || this.revision !== expectedRevision) {
            throw new KJValidationError('Expected an attached worker drawing at the requested revision');
        }
        return this;
    }
    bindAuthority(session) {
        if (!session || typeof session.commit !== 'function' || typeof session.serialize !== 'function' || typeof session.close !== 'function') {
            throw new KJValidationError('Document authority must expose commit, serialize and close');
        }
        try {
            const source = session instanceof KJCoreDocumentSession ? session.readState() : session.serialize();
            const accepted = typeof source === 'string' ? JSON.parse(source) : source;
            validateDocumentState(accepted);
            if (accepted.documentId !== this.id || Number(accepted.revision) !== this.revision) {
                throw new KJValidationError('Document authority does not match the current document identity and revision');
            }
            this.unbindAuthority();
            this.#adoptState(typeof source === 'string' || session instanceof KJCoreDocumentSession ? accepted : clone(accepted));
            this.#authority = session;
            return this;
        } catch (error) {
            session.close();
            throw error;
        }
    }
    unbindAuthority() {
        if (!this.#authority) return false;
        const authority = this.#authority;
        this.#authority = null;
        authority.close();
        return true;
    }
    getHeaderValue(key, field) {
        const header = this.#state.header;
        if (!Object.hasOwn(header, key)) return undefined;
        let value = header[key];
        if (field !== undefined) {
            if (!value || typeof value !== 'object' || !Object.hasOwn(value, field)) return undefined;
            value = value[field];
        }
        return deepFreeze(clone(value));
    }
    getNativeDxfTableRecords(type) {
        const native = this.#state.header.nativeDxfRecords;
        const records = native && typeof native === 'object' && 'tables' in native ? native.tables : undefined;
        if (!Array.isArray(records)) return Object.freeze([]);
        const name = type.trim().toUpperCase();
        const matches = records.filter((row)=>typeof row?.type === 'string' && row.type.toUpperCase() === name && Array.isArray(row.tags) && row.tags.every((tag)=>Number.isInteger(tag?.code) && (typeof tag?.value === 'string' || typeof tag?.value === 'number')));
        return deepFreeze(clone(matches));
    }
    someEntitySourceTag(code, predicate) {
        if (!Number.isInteger(code) || typeof predicate !== 'function') throw new KJValidationError('Expected a DXF group code and predicate');
        for (const { payload } of this.#matchingEntityRows({})){
            const tags = payload.dxfSourceTags ?? payload.rawTags;
            if (!Array.isArray(tags)) continue;
            for (const tag of tags){
                if (tag?.code === code && (typeof tag.value === 'string' || typeof tag.value === 'number') && predicate(tag.value)) return true;
            }
        }
        return false;
    }
    getObject(id, { includeErased = false } = {}) {
        const object = lookupRecord(this.#state, String(id));
        if (!object || object.id !== String(id) || object.erased && !includeErased) return null;
        if (!this.#frozenRecords.has(object)) {
            deepFreeze(object);
            this.#frozenRecords.set(object, 'frozen');
        }
        return object;
    }
    listObjects({ kind, type, ownerId, includeErased = false } = {}) {
        const normalizedType = type == null ? null : String(type).toUpperCase();
        const key = `${kind ?? ''}|${normalizedType ?? ''}|${ownerId ?? ''}|${includeErased ? '1' : '0'}`;
        const cached = this.#queryCache.get(key);
        if (cached) return cached;
        const ids = kind === 'entity' && ownerId != null ? this.#entitiesByOwner(ownerId) : kind && kind !== 'entity' && this.#nonEntityIds ? this.#nonEntityIds : registryKeys(this.#state);
        const records = [];
        for (const id of ids){
            const object = lookupRecord(this.#state, id);
            if (kind != null && object.kind !== kind || ownerId != null && object.ownerId !== ownerId || normalizedType != null && object.type !== normalizedType || !includeErased && object.erased) continue;
            records.push(this.getObject(id, {
                includeErased
            }));
        }
        const result = Object.freeze(records);
        this.#queryCache.set(key, result);
        return result;
    }
    get modelSpaceId() {
        return this.#state.spaces.modelSpaceId;
    }
    getObjectType(id) {
        const row = lookupRecord(this.#state, id);
        return row?.id === id && !row.erased ? row.type : null;
    }
    *#matchingEntityRows(options) {
        const state = this.#state;
        const { ownerId, includeErased, type } = options;
        const target = type?.toUpperCase();
        const ids = ownerId == null ? registryKeys(state) : this.#entitiesByOwner(ownerId);
        for (const id of ids){
            const row = lookupRecord(state, id);
            if (row?.kind !== 'entity' || row.erased && !includeErased) continue;
            if (target != null && row.type !== target) continue;
            yield row;
        }
    }
    listEntityIds(options = {}) {
        return Array.from(this.#matchingEntityRows(options), (row)=>row.id);
    }
    listEntityPayloadFields(keys, { ownerId, includeId = false } = {}) {
        const rows = [];
        const fields = [
            ...new Set(keys)
        ];
        for (const row of this.#matchingEntityRows(ownerId == null ? {} : {
            ownerId
        })){
            let selected;
            for (const key of fields){
                if (!Object.hasOwn(row.payload, key)) continue;
                selected ??= Object.create(null);
                selected[key] = row.payload[key];
            }
            if (selected) {
                const projection = deepFreeze(clone(selected));
                rows.push(includeId ? Object.freeze({
                    id: row.id,
                    fields: projection
                }) : projection);
            }
        }
        return rows;
    }
    copyEntities(options = {}) {
        return Array.from(this.#matchingEntityRows(options), (row)=>copyEntity(row, options.omitPayloadFields));
    }
    copyEntitiesById(ids, options = {}) {
        const rows = [];
        for (const id of ids){
            const row = lookupRecord(this.#state, id);
            if (row?.kind === 'entity' && row.id === id && !row.erased) rows.push(copyEntity(row, options.omitPayloadFields));
        }
        return rows;
    }
    async copyEntitiesProgressively(options = {}, onProgress) {
        const { batchSize = 512, signal } = options;
        if (!Number.isSafeInteger(batchSize) || batchSize <= 0) throw new KJValidationError('Invalid copy batch size');
        signal?.throwIfAborted();
        const omitted = options.omitPayloadFields?.slice();
        const state = this.#state;
        const ids = this.listEntityIds(options);
        const result = [];
        for(let offset = 0; offset < ids.length; offset += batchSize){
            const end = Math.min(ids.length, offset + batchSize);
            for(let i = offset; i < end; i++)result.push(copyEntity(lookupRecord(state, ids[i]), omitted));
            await onProgress?.(end, ids.length);
            signal?.throwIfAborted();
            if (end < ids.length) {
                await yieldImportTask();
                signal?.throwIfAborted();
            }
        }
        return result;
    }
    listEntities(options = {}) {
        return this.listObjects({
            ...options,
            kind: 'entity'
        });
    }
    getTable(name) {
        const key = String(name);
        if (this.#tableCache.has(key)) return this.#tableCache.get(key) ?? null;
        const table = this.#state.tables[key];
        const result = table ? Object.freeze({
            currentId: table.currentId,
            records: Object.freeze(table.recordIds.map((id)=>this.getObject(id, {
                    includeErased: true
                })).filter((record)=>Boolean(record)))
        }) : null;
        this.#tableCache.set(key, result);
        return result;
    }
    getActiveLayout() {
        return this.getObject(this.#state.spaces.activeLayoutId);
    }
    #adoptState(state, fingerprint = null, changedEntityIds) {
        publishRegistry(state);
        this.#state = state;
        this.#snapshotCache = null;
        this.#headerCache = null;
        this.#planContent = null;
        this.#fingerprintCache = fingerprint;
        this.#queryCache.clear();
        this.#tableCache.clear();
        if (!changedEntityIds) {
            this.#ownerEntityIndex = null;
            this.#nonEntityIds = null;
        }
    }
    async #prepareLargeDrawing(signal) {
        const model = this.#state.spaces.modelSpaceId;
        if ((lookupRecord(this.#state, model)?.payload.entityIds?.length ?? 0) < 8192) return;
        let deadline = performance.now() + 10;
        for (const _ of this.#buildEntityIndex(true)){
            if (performance.now() >= deadline) {
                await yieldImportTask();
                signal?.throwIfAborted();
                deadline = performance.now() + 10;
            }
        }
    }
    *#buildEntityIndex(prepare = false) {
        const grouped = new Map();
        const byOwner = new Map();
        const other = [], all = [];
        let work = 0;
        for (const id of registryKeys(this.#state)){
            if (++work % 1024 === 0) yield;
            const object = lookupRecord(this.#state, id);
            if (object.kind !== 'entity' || object.ownerId == null) {
                other.push(id);
                continue;
            }
            if (prepare && !object.erased) all.push(this.getObject(id));
            const members = grouped.get(object.ownerId);
            if (members) members.add(id);
            else grouped.set(object.ownerId, new Set([
                id
            ]));
        }
        for (const [owner, remaining] of grouped){
            const ordered = [];
            for (const id of lookupRecord(this.#state, owner)?.payload.entityIds ?? []){
                if (++work % 1024 === 0) yield;
                if (remaining.delete(id)) ordered.push(id);
            }
            if (remaining.size) {
                const missing = Array.from(remaining, (id)=>({
                        id,
                        handle: BigInt('0x' + lookupRecord(this.#state, id).handle)
                    }));
                missing.sort((a, b)=>a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0);
                for (const entry of missing)ordered.push(entry.id);
            }
            byOwner.set(owner, ordered);
            if (prepare && owner === this.#state.spaces.modelSpaceId) {
                const model = [];
                for (const id of ordered){
                    if (++work % 1024 === 0) yield;
                    const record = lookupRecord(this.#state, id);
                    if (!record.erased) model.push(record);
                }
                this.#queryCache.set('entity||' + owner + '|0', Object.freeze(model));
            }
        }
        if (prepare) this.#queryCache.set('entity|||0', Object.freeze(all));
        this.#ownerEntityIndex = byOwner;
        this.#nonEntityIds = other;
    }
    #entitiesByOwner(ownerId) {
        if (!this.#ownerEntityIndex) {
            for (const _ of this.#buildEntityIndex()){}
        }
        return this.#ownerEntityIndex.get(String(ownerId)) ?? [];
    }
    #enqueue(work) {
        const result = this.#queue.then(work, work);
        this.#queue = result.catch(()=>undefined);
        return result;
    }
    #enqueueMutation(work) {
        const scheduled = this.#authority;
        return this.#enqueue(()=>{
            const worker = scheduled instanceof KJCoreWorkerDocumentSession ? scheduled : this.#authority;
            const checkWorker = ()=>{
                if (worker instanceof KJCoreWorkerDocumentSession && (worker.closed || this.#authority !== worker)) {
                    throw new KJValidationError('Worker document session is closed or obsolete');
                }
            };
            checkWorker();
            return work(checkWorker);
        });
    }
    transact(label, work, options = {}) {
        if (typeof work !== 'function') return Promise.reject(new KJTransactionError('Transaction callback must be a function'));
        return this.#enqueueMutation((check)=>this.#performTransaction(label, work, options, check));
    }
    async #performTransaction(label, work, options, checkWorker) {
        if (options.expectedRevision != null && Number(options.expectedRevision) !== this.#state.revision) {
            throw new KJRevisionConflictError(Number(options.expectedRevision), this.#state.revision, {
                documentId: this.id
            });
        }
        const before = this.#state;
        const draft = createTransactionState(this.#state);
        const transaction = new KJTransaction(draft, {
            label,
            metadata: options.metadata ?? {}
        });
        try {
            this.#activeTransaction = transaction;
            const result = await work(transaction);
            syncPlateAssociations(transaction, before);
            syncPlanTools(transaction, before);
            let changes;
            if (isDxfImport(options)) {
                try {
                    await validateDocumentStateAsync(draft, options.signal);
                    options.signal?.throwIfAborted();
                } catch (error) {
                    if (options.signal?.aborted) throw new KJValidationError('DXF read aborted');
                    throw error;
                }
            } else changes = validateChange(before, draft);
            const revision = this.#state.revision + 1;
            draft.revision = revision;
            draft.metadata.modifiedAt = options.at ?? nowIso();
            const record = {
                revision,
                kind: 'commit',
                label: String(label),
                at: draft.metadata.modifiedAt,
                author: options.author ?? null,
                source: options.source ?? 'sdk',
                metadata: clone(options.metadata ?? {}),
                operationCount: transaction.operationCount,
                operations: transaction._revisionOperations()
            };
            draft.revisions.push(record);
            transaction._close();
            let beforeSnapshot = null;
            let afterSnapshot = null;
            const beforeCommit = Object.freeze({
                get before () {
                    return beforeSnapshot ??= deepFreeze(clone(before));
                },
                get after () {
                    return afterSnapshot ??= deepFreeze(clone(draft));
                },
                revision: deepFreeze(clone(record))
            });
            this.#events.emit(KJ_EVENT_NAMES.BEFORE_COMMIT, beforeCommit);
            if (this.#state !== before) throw new KJTransactionError('Document session changed before commit', {
                label
            });
            checkWorker();
            const accepted = await this.#acceptAuthoritativeCommit(draft, before.revision, changes);
            checkWorker();
            const changedEntityIds = accepted === draft ? changes : undefined;
            if (this.#state !== before) throw new KJTransactionError('Document session changed during commit', {
                label
            });
            const acceptedFingerprint = accepted.revisions.at(-1)?.fingerprint;
            this.#adoptState(accepted, typeof acceptedFingerprint === 'string' ? acceptedFingerprint : null, changedEntityIds);
            this.#undo.push({
                id: createId('history'),
                label: String(label),
                source: record.source,
                before: historyState(before),
                after: historyState(accepted),
                revision
            });
            if (this.#undo.length > this.#historyLimit) this.#undo.shift();
            this.#redo = [];
            this.#emitChange(KJ_EVENT_NAMES.AFTER_COMMIT, record, changedEntityIds);
            return result;
        } catch (error) {
            transaction._close();
            if (error instanceof KJValidationError || error instanceof KJTransactionError) throw error;
            throw new KJTransactionError(`Transaction failed: ${label}`, {
                label
            }, error);
        } finally{
            this.#activeTransaction = null;
        }
    }
    undo(options = {}) {
        return this.#enqueueMutation(async (checkWorker)=>{
            const entry = this.#requireHistoryTarget('undo', options);
            if (!entry) return false;
            const current = this.#state;
            const restored = this.#restoreHistoricalState(entry.before, {
                kind: 'undo',
                label: `Undo ${entry.label}`,
                targetRevision: entry.revision,
                ...options
            });
            const changes = validateChange(current, restored);
            checkWorker();
            const accepted = await this.#acceptAuthoritativeCommit(restored, current.revision, changes);
            checkWorker();
            const changedEntityIds = accepted === restored ? changes : undefined;
            if (this.#state !== current) throw new KJTransactionError('Document session changed during undo');
            this.#undo.pop();
            this.#adoptState(accepted, restored.revisions.at(-1)?.fingerprint ?? null, changedEntityIds);
            this.#redo.push({
                ...entry,
                after: historyState(current)
            });
            this.#emitChange(KJ_EVENT_NAMES.UNDO, this.#state.revisions.at(-1), changedEntityIds);
            return true;
        });
    }
    redo(options = {}) {
        return this.#enqueueMutation(async (checkWorker)=>{
            const entry = this.#requireHistoryTarget('redo', options);
            if (!entry) return false;
            const before = this.#state;
            const restored = this.#restoreHistoricalState(entry.after, {
                kind: 'redo',
                label: `Redo ${entry.label}`,
                targetRevision: entry.revision,
                ...options
            });
            const changes = validateChange(before, restored);
            checkWorker();
            const accepted = await this.#acceptAuthoritativeCommit(restored, before.revision, changes);
            checkWorker();
            const changedEntityIds = accepted === restored ? changes : undefined;
            if (this.#state !== before) throw new KJTransactionError('Document session changed during redo');
            this.#redo.pop();
            this.#adoptState(accepted, restored.revisions.at(-1)?.fingerprint ?? null, changedEntityIds);
            this.#undo.push({
                ...entry,
                before: historyState(before),
                after: historyState(accepted)
            });
            this.#emitChange(KJ_EVENT_NAMES.REDO, this.#state.revisions.at(-1), changedEntityIds);
            return true;
        });
    }
    #restoreHistoricalState(source, options) {
        const restored = createTransactionState(source);
        const revision = this.#state.revision + 1;
        restored.revision = revision;
        restored.revisions = [
            ...this.#state.revisions
        ];
        restored.metadata.modifiedAt = options.at ?? nowIso();
        const record = {
            revision,
            kind: options.kind,
            label: options.label,
            targetRevision: options.targetRevision,
            at: restored.metadata.modifiedAt,
            author: options.author ?? null,
            source: options.source ?? 'sdk',
            operationCount: 0,
            operations: []
        };
        restored.revisions.push(record);
        return restored;
    }
    async #acceptAuthoritativeCommit(candidate, expectedRevision, ids) {
        if (!this.#authority) return candidate;
        const authority = this.#authority;
        const sourceState = this.#state;
        try {
            let readBack = false;
            if ((authority instanceof KJCoreDocumentSession || authority instanceof KJCoreWorkerDocumentSession) && authority.supportsObjectDelta) {
                const delta = ids ? {
                    documentId: candidate.documentId,
                    revision: candidate.revision,
                    record: candidate.revisions.at(-1),
                    metadata: candidate.metadata,
                    objects: Object.fromEntries(ids.map((id)=>[
                            id,
                            lookupRecord(candidate, id)
                        ]))
                } : objectDelta(sourceState, candidate);
                if (delta) {
                    const request = canonicalStringify(delta);
                    const receipt = authority instanceof KJCoreWorkerDocumentSession ? await authority.commitObjectDelta(request, expectedRevision) : authority.commitObjectDelta(request, expectedRevision);
                    if (this.#authority !== authority || this.#state !== sourceState) {
                        throw new KJValidationError('Object delta belongs to an obsolete document session');
                    }
                    if (typeof receipt === 'string') return applyReceipt(sourceState, candidate, request, receipt, ids);
                    readBack = true;
                }
            }
            const serialized = canonicalStringify(candidate) ?? '';
            const acceptedSource = readBack ? await authority.serialize() : await authority.commit(serialized, expectedRevision);
            if (this.#authority !== authority || this.#state !== sourceState) {
                throw new KJValidationError('Authoritative backend response belongs to an obsolete document session');
            }
            const accepted = typeof acceptedSource === 'string' ? JSON.parse(acceptedSource) : clone(acceptedSource);
            validateDocumentState(accepted);
            const acceptedJson = canonicalStringify(accepted);
            if (accepted.documentId !== this.id || Number(accepted.revision) !== Number(expectedRevision) + 1 || acceptedJson !== serialized && acceptedJson !== canonicalStringify(this.#canonicalAuthorityCandidate(serialized))) {
                throw new KJValidationError('Authoritative backend returned a mismatched document commit');
            }
            return accepted;
        } catch (error) {
            if (this.#authority === authority) {
                if (!(authority instanceof KJCoreWorkerDocumentSession)) this.#authority = null;
                try {
                    authority.close();
                } catch  {}
            }
            throw error;
        }
    }
    #canonicalAuthorityCandidate(serialized) {
        const normalized = JSON.parse(serialized);
        for (const object of Object.values(normalized.objects))normalizeNativeObject(object);
        for (const table of Object.values(normalized.tables))if (!Object.hasOwn(table, 'currentId')) table.currentId = null;
        if (!Object.hasOwn(normalized, 'opaquePayloads')) normalized.opaquePayloads = {};
        if (!Object.hasOwn(normalized, 'revisions')) normalized.revisions = [];
        return normalized;
    }
    #emitChange(eventName, revision, changedEntityIds) {
        const owner = this;
        let documentSnapshot = null;
        const payload = Object.freeze({
            get document () {
                return documentSnapshot ??= owner.snapshot();
            },
            documentId: this.id,
            documentRevision: this.revision,
            ...changedEntityIds ? {
                changedEntityIds
            } : {},
            revision: deepFreeze(clone(revision)),
            history: this.history
        });
        const failures = [];
        const collect = (name, errors)=>{
            for (const error of errors)failures.push({
                eventName: name,
                documentId: this.id,
                documentRevision: payload.documentRevision,
                error
            });
        };
        collect(eventName, this.#events.emitSafely(eventName, payload));
        collect(KJ_EVENT_NAMES.CHANGE, this.#events.emitSafely(KJ_EVENT_NAMES.CHANGE, payload));
        collect(KJ_EVENT_NAMES.HISTORY, this.#events.emitSafely(KJ_EVENT_NAMES.HISTORY, payload.history));
        for (const failure of failures)this.#events.emitSafely(KJ_EVENT_NAMES.LISTENER_ERROR, Object.freeze(failure));
    }
}
