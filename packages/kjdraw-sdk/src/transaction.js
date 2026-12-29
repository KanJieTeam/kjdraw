// Generated from transaction.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJ_TABLE_NAMES } from './constants.js';
import { KJTransactionError, KJValidationError } from './errors.js';
import { createId } from './ids.js';
import { attachDxfAttributes, isDxfImport } from './import-scheduler.js';
import { associatedDimensionIds, lookupRecord, replaceRecord } from './object-registry.js';
import { paperLimitsFromPlotSettings } from './layout-geometry.js';
import { allocateHandle, createObjectRecord } from './schema.js';
import { isStandardEntityType, normalizeStandardEntityPayload } from './standard-entities.js';
import { retireArcTips, withArcTips } from './geometry/arc-transform.js';
import { transformEntityPayload } from './geometry/transform.js';
import { clone, fromHexHandle, normalizeName, stableHash, toHexHandle } from './utils.js';
function readonlyDraftView(value, cache) {
    if (!value || typeof value !== 'object') return value;
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return clone(value);
    const object = value;
    const cached = cache.get(object);
    if (cached) return cached;
    const rejectMutation = ()=>{
        throw new KJTransactionError('Transaction draft views are read-only; use transaction methods to mutate state');
    };
    const target = Object.isFrozen(object) ? Array.isArray(object) ? [
        ...object
    ] : {
        ...object
    } : object;
    const proxy = new Proxy(target, {
        get (target, property, receiver) {
            return readonlyDraftView(Reflect.get(target, property, receiver), cache);
        },
        getOwnPropertyDescriptor (target, property) {
            const descriptor = Reflect.getOwnPropertyDescriptor(target, property);
            if (!descriptor?.configurable) return descriptor;
            return {
                configurable: true,
                enumerable: Boolean(descriptor.enumerable),
                writable: false,
                value: readonlyDraftView(Reflect.get(target, property), cache)
            };
        },
        preventExtensions: rejectMutation,
        set: rejectMutation,
        deleteProperty: rejectMutation,
        defineProperty: rejectMutation,
        setPrototypeOf: rejectMutation
    });
    cache.set(object, proxy);
    return proxy;
}
const TABLE_TYPE = Object.freeze({
    layers: 'LAYER',
    linetypes: 'LINETYPE',
    textStyles: 'TEXT_STYLE',
    dimensionStyles: 'DIM_STYLE',
    ucs: 'UCS',
    views: 'VIEW',
    blockRecords: 'BLOCK_RECORD'
});
export class KJTransaction {
    #state;
    #closed = false;
    #operations = [];
    #ownedObjects = new Set();
    #editedIds;
    #handles = null;
    #entityMembership = new WeakMap();
    #readonlyDraftCache = new WeakMap();
    #tableNames = new Map();
    #compoundMutation = false;
    label;
    metadata;
    constructor(state, { label = 'Transaction', metadata = {} } = {}){
        this.#state = state;
        this.label = String(label);
        this.metadata = clone(metadata);
    }
    get operations() {
        return clone(this.#operations);
    }
    get operationCount() {
        return this.#operations.length;
    }
    get closed() {
        return this.#closed;
    }
    _draft() {
        return readonlyDraftView(this.#state, this.#readonlyDraftCache);
    }
    _editedObjectIds() {
        return this.#editedIds?.values() ?? [];
    }
    _close() {
        this.#closed = true;
    }
    _revisionOperations(maxEmbeddedOperations = 1_000) {
        if (this.#operations.length <= maxEmbeddedOperations) return clone(this.#operations);
        const byType = {};
        for (const operation of this.#operations)byType[operation.type] = (byType[operation.type] ?? 0) + 1;
        return [
            {
                type: 'operations.compacted',
                operationCount: this.#operations.length,
                byType,
                digest: stableHash(this.#operations)
            }
        ];
    }
    #assertOpen() {
        if (this.#closed) throw new KJTransactionError('Transaction is already closed');
    }
    #record(type, data) {
        this.#operations.push({
            type,
            ...clone(data)
        });
    }
    #mutableObject(id) {
        const current = this.#state.objects[id];
        if (!current) throw new KJValidationError(`Object does not exist: ${id}`);
        if (this.#ownedObjects.has(id)) return current;
        const owned = clone(current);
        this.#state.objects[id] = owned;
        this.#ownedObjects.add(id);
        return owned;
    }
    #claimHandle(handle) {
        const normalized = String(handle ?? '').trim().toUpperCase();
        if (!normalized) return allocateHandle(this.#state);
        const numeric = fromHexHandle(normalized);
        this.#handles ??= new Set(Object.values(this.#state.objects).map((object)=>object.handle));
        if (this.#handles.has(normalized)) throw new KJValidationError(`Duplicate handle: ${normalized}`);
        const handseed = fromHexHandle(this.#state.header.handseed);
        if (numeric >= handseed) this.#state.header.handseed = toHexHandle(numeric + 1n);
        return normalized;
    }
    #appendEntity(owner, id) {
        const ids = owner.payload.entityIds ??= [];
        let members = this.#entityMembership.get(ids);
        if (!members) {
            members = new Set(ids);
            this.#entityMembership.set(ids, members);
        }
        if (!members.has(id)) {
            ids.push(id);
            members.add(id);
        }
    }
    _associatedDimensionIds() {
        this.#assertOpen();
        return associatedDimensionIds(this.#state);
    }
    getObject(id) {
        this.#assertOpen();
        const object = lookupRecord(this.#state, String(id));
        return object ? clone(object) : null;
    }
    #compoundChildren(object) {
        if (object.kind !== 'entity' || object.type !== 'INSERT') return [];
        return [
            ...object.payload.attributeIds ?? [],
            ...object.payload.sequenceEndId ? [
                object.payload.sequenceEndId
            ] : []
        ];
    }
    #withCompoundMutation(operation) {
        const previous = this.#compoundMutation;
        this.#compoundMutation = true;
        try {
            return operation();
        } finally{
            this.#compoundMutation = previous;
        }
    }
    transformEntity(id, matrix) {
        this.#assertOpen();
        const entity = this.getObject(id);
        if (!entity || entity.kind !== 'entity' || entity.erased) throw new KJValidationError(`Live entity does not exist: ${id}`);
        const ids = [
            entity.id,
            ...entity.type === 'INSERT' ? entity.payload.attributeIds ?? [] : []
        ];
        const updates = ids.map((objectId)=>{
            const item = this.getObject(objectId);
            if (!item || item.kind !== 'entity' || item.erased) throw new KJValidationError(`Attached entity does not exist: ${objectId}`);
            return {
                id: objectId,
                payload: transformEntityPayload(item.type, withArcTips(item, matrix), matrix)
            };
        });
        return this.#withCompoundMutation(()=>updates.map((update)=>this.updateObject(update.id, {
                    payload: update.payload
                })));
    }
    createObject(spec = {}) {
        return clone(this.#insertObject(spec));
    }
    _createImportedEntity(type, payload, options) {
        const { source } = options;
        const record = this.#insertObject({
            kind: 'entity',
            type,
            payload,
            ownerId: options.ownerId ?? this.#state.spaces.modelSpaceId,
            ...options.handle == null ? {} : {
                handle: options.handle
            },
            source: {
                format: 'DXF',
                scope: String(source.scope),
                entityIndex: Number(source.entityIndex),
                originalHandle: source.originalHandle == null ? null : String(source.originalHandle),
                ...type === 'ARC' && source.arcDegrees ? {
                    arcDegrees: [
                        ...source.arcDegrees
                    ]
                } : {}
            }
        }, true);
        return {
            id: record.id,
            handle: record.handle,
            type: record.type
        };
    }
    [attachDxfAttributes](options, id, attributeIds, sequenceEndId) {
        this.#assertOpen();
        if (!isDxfImport(options)) throw new KJValidationError('Expected an internal DXF import');
        const before = lookupRecord(this.#state, id);
        if (!before || !this.#ownedObjects.has(id) || before.kind !== 'entity' || before.type !== 'INSERT' || this.#compoundChildren(before).length) {
            throw new KJValidationError('Expected a new INSERT without attached attributes');
        }
        const payload = normalizeStandardEntityPayload('INSERT', {
            ...before.payload,
            attributeIds,
            sequenceEndId
        });
        const after = {
            ...before,
            payload
        };
        replaceRecord(this.#state, after);
        (this.#editedIds ??= new Set()).add(id);
        this.#record('object.update', {
            id,
            before,
            after
        });
    }
    #insertObject(spec, imported = false) {
        this.#assertOpen();
        const id = String(spec.id ?? createId(spec.kind === 'entity' ? 'entity' : 'obj'));
        if (this.#state.objects[id]) throw new KJValidationError(`Duplicate object id: ${id}`);
        const requestedOwnerId = spec.ownerId == null ? null : String(spec.ownerId);
        if (requestedOwnerId && !this.#state.objects[requestedOwnerId]) throw new KJValidationError(`Object owner does not exist: ${requestedOwnerId}`);
        const normalizedSpec = spec.kind === 'entity' && isStandardEntityType(spec.type) ? {
            ...spec,
            payload: normalizeStandardEntityPayload(spec.type, {
                ...spec.payload,
                layerId: spec.payload?.layerId ?? this.#state.tables.layers.currentId
            })
        } : spec;
        const handle = this.#claimHandle(spec.handle);
        const object = imported && (spec.type === 'LINE' || spec.type === 'CIRCLE' || spec.type === 'INSERT' || spec.type === 'ATTRIB' || spec.type === 'ATTDEF' || spec.type === 'TEXT' || spec.type === 'MTEXT') ? {
            id,
            handle,
            kind: 'entity',
            type: spec.type,
            ownerId: requestedOwnerId,
            name: null,
            payload: normalizedSpec.payload,
            extension: {
                xdata: {},
                xrecordIds: [],
                reactorIds: [],
                hyperlinks: []
            },
            erased: false,
            source: spec.source
        } : createObjectRecord({
            ...normalizedSpec,
            id,
            handle
        });
        this.#state.objects[id] = object;
        this.#handles?.add(object.handle);
        this.#ownedObjects.add(id);
        if (object.kind === 'entity') {
            const owner = this.#mutableObject(object.ownerId ?? '');
            if (owner?.kind !== 'block-record') throw new KJValidationError('Entity owner must be a block record');
            this.#appendEntity(owner, id);
        }
        this.#operations.push({
            type: 'object.create',
            id: object.id,
            handle: object.handle,
            kind: object.kind,
            objectType: object.type,
            ownerId: object.ownerId
        });
        return object;
    }
    createEntity(type, payload = {}, options = {}) {
        const ownerId = options.ownerId ?? this.#state.spaces.modelSpaceId;
        const layerId = payload.layerId ?? this.#state.tables.layers.currentId;
        return this.createObject({
            ...options,
            kind: 'entity',
            type,
            ownerId,
            payload: {
                ...payload,
                ...layerId == null ? {} : {
                    layerId
                }
            }
        });
    }
    updateObject(id, patch = {}) {
        this.#assertOpen();
        id = String(id);
        const current = lookupRecord(this.#state, id);
        if (!current) throw new KJValidationError(`Object does not exist: ${id}`);
        if (!this.#compoundMutation) {
            if (patch.erased != null && patch.erased !== current.erased && (current.payload.parentInsertId != null || current.type === 'SEQEND')) throw new KJValidationError('Erase or restore attached records through their INSERT');
            if (current.type === 'INSERT' && this.#compoundChildren(current).length) {
                if (patch.payload && [
                    'position',
                    'rotation',
                    'scale',
                    'mirrored',
                    'blockRecordId'
                ].some((key)=>key in patch.payload && stableHash([
                        patch.payload[key]
                    ]) !== stableHash([
                        current.payload[key]
                    ]))) throw new KJValidationError('Transform an attributed INSERT with transformEntity; direct geometry replacement is unsupported');
                if (patch.erased != null && patch.erased !== current.erased) return this.#withCompoundMutation(()=>{
                    for (const childId of this.#compoundChildren(current))this.updateObject(childId, {
                        erased: patch.erased
                    });
                    return this.updateObject(id, patch);
                });
            }
        }
        if ('id' in patch && String(patch.id) !== id) throw new KJValidationError('Object id is immutable');
        if ('handle' in patch && String(patch.handle).toUpperCase() !== current.handle) throw new KJValidationError('Object handle is immutable');
        if ('kind' in patch && String(patch.kind) !== current.kind) throw new KJValidationError('Object kind is immutable');
        if ('type' in patch && normalizeName(patch.type) !== current.type) throw new KJValidationError('Object type is immutable');
        if ('ownerId' in patch && patch.ownerId !== current.ownerId) throw new KJValidationError('Use reparentObject to change ownership');
        const before = clone(current);
        const base = clone(current);
        const copiedPatch = clone(patch);
        const mergedPayload = copiedPatch.payload ? {
            ...base.payload,
            ...copiedPatch.payload
        } : base.payload;
        if (current.type === 'ARC' && copiedPatch.payload) retireArcTips(base.payload, mergedPayload);
        const next = {
            ...base,
            ...copiedPatch,
            id,
            handle: current.handle,
            kind: current.kind,
            type: current.type,
            ownerId: current.ownerId,
            payload: current.kind === 'entity' && isStandardEntityType(current.type) ? normalizeStandardEntityPayload(current.type, mergedPayload) : mergedPayload,
            extension: copiedPatch.extension ? {
                ...base.extension,
                ...copiedPatch.extension
            } : base.extension
        };
        replaceRecord(this.#state, next);
        if (this.#tableNames.size && (current.kind === 'table-record' || current.kind === 'block-record') && normalizeName(current.name) !== normalizeName(next.name)) this.#tableNames.clear();
        this.#ownedObjects.add(id);
        (this.#editedIds ??= new Set()).add(id);
        this.#record('object.update', {
            id,
            before,
            after: next
        });
        return clone(next);
    }
    reparentObject(id, ownerId) {
        this.#assertOpen();
        id = String(id);
        ownerId = ownerId == null ? null : String(ownerId);
        const object = this.#mutableObject(id);
        if (ownerId && !this.#state.objects[ownerId]) throw new KJValidationError(`Owner does not exist: ${ownerId}`);
        if (!this.#compoundMutation && ownerId !== object.ownerId) {
            if (object.type === 'SEQEND' || object.payload.parentInsertId != null) throw new KJValidationError('Reparent attached records through their INSERT');
            if (object.type === 'INSERT' && this.#compoundChildren(object).length) return this.#withCompoundMutation(()=>{
                for (const childId of object.payload.attributeIds ?? [])this.reparentObject(childId, ownerId);
                return this.reparentObject(id, ownerId);
            });
        }
        const previousOwnerId = object.ownerId;
        if (object.kind === 'entity') {
            if (this.#state.objects[ownerId ?? '']?.kind !== 'block-record') throw new KJValidationError('Entity owner must be a block record');
            const previous = previousOwnerId ? this.#mutableObject(previousOwnerId) : null;
            if (previous?.payload?.entityIds) previous.payload.entityIds = previous.payload.entityIds.filter((value)=>value !== id);
            const next = this.#mutableObject(ownerId ?? '');
            this.#appendEntity(next, id);
        }
        object.ownerId = ownerId;
        (this.#editedIds ??= new Set()).add(id);
        this.#record('object.reparent', {
            id,
            previousOwnerId,
            ownerId
        });
        return clone(object);
    }
    eraseObject(id, { hard = false } = {}) {
        this.#assertOpen();
        id = String(id);
        const object = this.#state.objects[id];
        if (!object) return null;
        if (!this.#compoundMutation && hard) {
            if (object.payload.parentInsertId != null || object.type === 'SEQEND') throw new KJValidationError('Purge attached records through their INSERT');
            if (object.type === 'INSERT' && this.#compoundChildren(object).length) return this.#withCompoundMutation(()=>{
                for (const childId of this.#compoundChildren(object))this.eraseObject(childId, {
                    hard: true
                });
                return this.eraseObject(id, {
                    hard: true
                });
            });
        }
        if (!hard) return this.updateObject(id, {
            erased: true
        });
        const owned = Object.values(this.#state.objects).filter((value)=>value.ownerId === id);
        if (owned.length) throw new KJValidationError(`Cannot purge object with owned children: ${id}`);
        for (const table of Object.values(this.#state.tables)){
            if (table.recordIds.includes(id) || table.currentId === id) throw new KJValidationError(`Cannot purge registered table record: ${id}`);
        }
        if (object.kind === 'entity') {
            const owner = object.ownerId ? this.#mutableObject(object.ownerId) : null;
            if (owner?.payload?.entityIds) owner.payload.entityIds = owner.payload.entityIds.filter((value)=>value !== id);
        }
        delete this.#state.objects[id];
        this.#handles?.delete(object.handle);
        (this.#editedIds ??= new Set()).add(id);
        this.#record('object.purge', {
            object
        });
        return clone(object);
    }
    restoreObject(id) {
        return this.updateObject(id, {
            erased: false
        });
    }
    setHeader(name, value) {
        this.#assertOpen();
        const key = String(name);
        if (key === 'handseed') throw new KJValidationError('HANDSEED is managed by the document');
        const previous = clone(this.#state.header[key]);
        this.#state.header[key] = clone(value);
        this.#record('header.set', {
            name: key,
            previous,
            value
        });
        return clone(value);
    }
    setSystemVariable(name, value) {
        this.#assertOpen();
        const key = normalizeName(name);
        if (!key) throw new KJValidationError('System variable name is required');
        const previous = clone(this.#state.header.systemVariables[key]);
        this.#state.header.systemVariables[key] = clone(value);
        this.#record('system-variable.set', {
            name: key,
            previous,
            value
        });
        return clone(value);
    }
    upsertTableRecord(tableName, record = {}) {
        this.#assertOpen();
        if (!KJ_TABLE_NAMES.includes(tableName)) throw new KJValidationError(`Unknown table: ${tableName}`);
        const table = this.#state.tables[tableName];
        const name = String(record.name ?? '').trim();
        if (!name) throw new KJValidationError('Table record name is required');
        const key = normalizeName(name);
        let index = this.#tableNames.get(tableName);
        if (!index && table.recordIds.length >= 32) {
            index = new Map();
            for (const id of table.recordIds){
                const registered = normalizeName(this.#state.objects[id]?.name);
                if (!index.has(registered)) index.set(registered, id);
            }
            this.#tableNames.set(tableName, index);
        }
        const existingId = index ? index.get(key) : table.recordIds.find((id)=>normalizeName(this.#state.objects[id]?.name) === key);
        if (existingId) return this.updateObject(existingId, {
            name,
            payload: record.payload ?? record
        });
        const kind = tableName === 'blockRecords' ? 'block-record' : 'table-record';
        const created = this.createObject({
            ...record,
            kind,
            type: record.type ?? TABLE_TYPE[tableName],
            name,
            payload: record.payload ?? record
        });
        table.recordIds.push(created.id);
        index?.set(key, created.id);
        if (!table.currentId) table.currentId = created.id;
        this.#record('table.record.add', {
            tableName,
            id: created.id
        });
        return created;
    }
    setCurrentTableRecord(tableName, id) {
        this.#assertOpen();
        if (!KJ_TABLE_NAMES.includes(tableName)) throw new KJValidationError(`Unknown table: ${tableName}`);
        id = String(id);
        const table = this.#state.tables[tableName];
        if (!table.recordIds.includes(id)) throw new KJValidationError(`Object is not registered in ${tableName}: ${id}`);
        const previous = table.currentId;
        table.currentId = id;
        this.#record('table.current.set', {
            tableName,
            previous,
            id
        });
        return clone(this.#state.objects[id]);
    }
    removeTableRecord(tableName, id) {
        this.#assertOpen();
        if (!KJ_TABLE_NAMES.includes(tableName)) throw new KJValidationError(`Unknown table: ${tableName}`);
        id = String(id);
        const table = this.#state.tables[tableName];
        if (!table.recordIds.includes(id)) throw new KJValidationError(`Object is not registered in ${tableName}: ${id}`);
        if (table.currentId === id) throw new KJValidationError(`Cannot remove the current ${tableName} record`);
        if (tableName === 'layers') {
            const record = this.#state.objects[id];
            if (normalizeName(record?.name) === '0') throw new KJValidationError('Layer 0 cannot be removed');
            const usedBy = Object.values(this.#state.objects).find((object)=>object.kind === 'entity' && !object.erased && object.payload?.layerId === id);
            if (usedBy) throw new KJValidationError(`Layer is used by entity ${usedBy.id}`);
        }
        table.recordIds = table.recordIds.filter((value)=>value !== id);
        this.#tableNames.delete(tableName);
        const removed = this.eraseObject(id, {
            hard: true
        });
        this.#record('table.record.remove', {
            tableName,
            id
        });
        return removed;
    }
    setActiveLayout(id) {
        this.#assertOpen();
        id = String(id);
        if (!this.#state.spaces.layoutIds.includes(id)) throw new KJValidationError(`Layout is not registered: ${id}`);
        const previous = this.#state.spaces.activeLayoutId;
        this.#state.spaces.activeLayoutId = id;
        this.#record('layout.active.set', {
            previous,
            id
        });
        return clone(this.#state.objects[id]);
    }
    createLayout(options = {}) {
        this.#assertOpen();
        const rawExplicitIds = [
            options.id,
            options.blockRecordId
        ].filter((value)=>value !== undefined);
        if (rawExplicitIds.some((id)=>typeof id !== 'string')) throw new KJValidationError('Explicit layout IDs must be strings');
        const explicitIds = rawExplicitIds;
        if (explicitIds.some((id)=>!id.trim() || id !== id.trim() || id.length > 256 || /[\u0000-\u001f\u007f]/.test(id) || [
                '__proto__',
                'constructor',
                'prototype'
            ].includes(id))) throw new KJValidationError('Explicit layout IDs must be bounded nonempty data strings');
        if (new Set(explicitIds).size !== explicitIds.length) throw new KJValidationError('Layout and paper-space block IDs must be distinct');
        const conflictingId = explicitIds.find((id)=>this.#state.objects[id]);
        if (conflictingId) throw new KJValidationError(`Duplicate object id: ${conflictingId}`);
        const name = String(options.name ?? '').trim();
        if (!name) throw new KJValidationError('Layout name is required');
        if (this.#state.spaces.layoutIds.some((id)=>String(this.#state.objects[id]?.name).toUpperCase() === name.toUpperCase())) throw new KJValidationError(`Layout already exists: ${name}`);
        const blockName = `*PAPER_SPACE_${this.#state.spaces.paperSpaceIds.length + 1}`;
        const block = this.upsertTableRecord('blockRecords', {
            ...options.blockRecordId === undefined ? {} : {
                id: options.blockRecordId
            },
            name: blockName,
            type: 'BLOCK_RECORD',
            payload: {
                entityIds: [],
                isSpace: true
            }
        });
        const paper = options.paper && typeof options.paper === 'object' && !Array.isArray(options.paper) ? options.paper : {};
        const paperWidth = Number(options.dxfPlotSettings?.paperWidth ?? paper.width ?? 420);
        const paperHeight = Number(options.dxfPlotSettings?.paperHeight ?? paper.height ?? 297);
        const dxfLayoutGeometry = options.dxfLayoutGeometry ?? {
            limits: paperLimitsFromPlotSettings({
                ...options.dxfPlotSettings,
                paperWidth,
                paperHeight
            }),
            extents: null
        };
        const layout = this.createObject({
            ...options.id === undefined ? {} : {
                id: options.id
            },
            kind: 'layout',
            type: 'LAYOUT',
            ownerId: this.#state.namedObjectsDictionaryId,
            name,
            payload: {
                blockRecordId: block.id,
                tabOrder: this.#state.spaces.layoutIds.length,
                paper: clone(options.paper ?? {
                    width: 420,
                    height: 297,
                    unit: 'mm'
                }),
                dxfLayoutGeometry: clone(dxfLayoutGeometry),
                ...options.dxfPlotSettings === undefined ? {} : {
                    dxfPlotSettings: clone(options.dxfPlotSettings)
                },
                viewportIds: []
            }
        });
        this.#state.spaces.paperSpaceIds.push(block.id);
        this.#state.spaces.layoutIds.push(layout.id);
        const dictionary = this.#mutableObject(this.#state.namedObjectsDictionaryId);
        dictionary.payload.entries ??= {};
        dictionary.payload.entries.ACAD_LAYOUT ??= [];
        if (!Array.isArray(dictionary.payload.entries.ACAD_LAYOUT)) dictionary.payload.entries.ACAD_LAYOUT = [
            dictionary.payload.entries.ACAD_LAYOUT
        ];
        dictionary.payload.entries.ACAD_LAYOUT.push(layout.id);
        this.#record('layout.create', {
            layoutId: layout.id,
            blockRecordId: block.id
        });
        return clone(layout);
    }
    putResource(collection, id, descriptor) {
        this.#assertOpen();
        if (!Object.hasOwn(this.#state.resources, collection)) throw new KJValidationError(`Unknown resource collection: ${collection}`);
        id = String(id);
        const previous = clone(this.#state.resources[collection][id]);
        this.#state.resources[collection][id] = clone(descriptor);
        this.#record('resource.put', {
            collection,
            id,
            previous,
            descriptor
        });
        return clone(descriptor);
    }
    removeResource(collection, id) {
        this.#assertOpen();
        if (!Object.hasOwn(this.#state.resources, collection)) throw new KJValidationError(`Unknown resource collection: ${collection}`);
        id = String(id);
        const previous = clone(this.#state.resources[collection][id]);
        if (previous === undefined) return null;
        delete this.#state.resources[collection][id];
        this.#record('resource.remove', {
            collection,
            id,
            previous
        });
        return previous;
    }
    addDictionaryEntry(dictionaryId, key, targetId) {
        this.#assertOpen();
        const dictionary = this.#state.objects[String(dictionaryId)];
        if (dictionary?.kind !== 'dictionary') throw new KJValidationError(`Not a dictionary: ${dictionaryId}`);
        if (!this.#state.objects[String(targetId)]) throw new KJValidationError(`Dictionary target does not exist: ${targetId}`);
        const writableDictionary = this.#mutableObject(String(dictionaryId));
        writableDictionary.payload.entries ??= {};
        const normalizedKey = normalizeName(key);
        const previous = clone(writableDictionary.payload.entries[normalizedKey]);
        writableDictionary.payload.entries[normalizedKey] = String(targetId);
        this.#record('dictionary.entry.set', {
            dictionaryId,
            key: normalizedKey,
            previous,
            targetId
        });
        return clone(writableDictionary);
    }
    removeDictionaryEntry(dictionaryId, key) {
        this.#assertOpen();
        const dictionary = this.#state.objects[String(dictionaryId)];
        if (dictionary?.kind !== 'dictionary') throw new KJValidationError(`Not a dictionary: ${dictionaryId}`);
        const writableDictionary = this.#mutableObject(String(dictionaryId));
        const normalizedKey = normalizeName(key);
        const previous = clone(writableDictionary.payload.entries?.[normalizedKey]);
        if (writableDictionary.payload.entries) delete writableDictionary.payload.entries[normalizedKey];
        this.#record('dictionary.entry.remove', {
            dictionaryId,
            key: normalizedKey,
            previous
        });
        return previous;
    }
    setXData(id, applicationName, values) {
        this.#assertOpen();
        const object = this.#state.objects[String(id)];
        if (!object) throw new KJValidationError(`Object does not exist: ${id}`);
        const writableObject = this.#mutableObject(String(id));
        const application = normalizeName(applicationName);
        const previous = clone(writableObject.extension.xdata[application]);
        writableObject.extension.xdata[application] = clone(values);
        this.#record('xdata.set', {
            id,
            application,
            previous,
            values
        });
        return clone(writableObject);
    }
    putOpaquePayload(id, payload) {
        this.#assertOpen();
        id = String(id);
        const previous = clone(this.#state.opaquePayloads[id]);
        this.#state.opaquePayloads[id] = clone(payload);
        this.#record('opaque.put', {
            id,
            previous,
            payload
        });
        return clone(payload);
    }
}
