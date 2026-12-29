// Generated from document-content.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
import { createChunkHash } from './hash-chunks.js';
import { yieldImportTask } from './import-scheduler.js';
import { envelope, lookupRecord, registryKeys } from './object-registry.js';
import { canonicalize, canonicalStringify } from './utils.js';
function orderedIds(state) {
    const ids = registryKeys(state).sort();
    const integers = [];
    let write = 0;
    for (const id of ids){
        if (id.length <= 10 && String(Number(id) >>> 0) === id && id !== '4294967295') integers.push(id);
        else ids[write++] = id;
    }
    ids.length = write;
    return integers.length ? integers.sort((a, b)=>Number(a) - Number(b)).concat(ids) : ids;
}
function orderedJson(value) {
    if (value === null || typeof value !== 'object') return true;
    if (Array.isArray(value)) return value.every(orderedJson);
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    let previous = '';
    for (const name of Object.keys(value)){
        if (name < previous || !orderedJson(value[name])) return false;
        previous = name;
    }
    return true;
}
export function* documentParts(state, frozen) {
    const fields = envelope(state);
    const keys = [
        ...Object.keys(fields),
        'objects'
    ].sort();
    let comma = '{';
    for (const key of keys){
        const prefix = comma + JSON.stringify(key) + ':';
        if (key === 'objects') {
            const ids = orderedIds(state);
            yield [
                prefix + '{'
            ];
            for(let i = 0; i < ids.length; i += 512){
                const page = Object.create(null);
                for(let j = i; j < Math.min(i + 512, ids.length); j++){
                    const id = ids[j];
                    const record = lookupRecord(state, id);
                    page[id] = record.type === 'LINE' && (frozen?.get(record) === 'canonical' || orderedJson(record)) ? record : canonicalize(record);
                }
                yield [
                    (i ? ',' : '') + JSON.stringify(page).slice(1, -1)
                ];
            }
            yield [
                '}'
            ];
        } else {
            const value = canonicalStringify(fields[key]);
            if (value === undefined) continue;
            const fingerprint = key === 'revision' ? '0' : key === 'revisions' ? '[]' : key === 'metadata' ? canonicalStringify({
                ...state.metadata,
                modifiedAt: null
            }) : undefined;
            yield [
                prefix + value,
                fingerprint === undefined ? prefix + value : prefix + fingerprint
            ];
        }
        comma = ',';
    }
    yield [
        '}'
    ];
}
export function documentFingerprint(state, frozen) {
    const hash = createChunkHash(), encoder = new TextEncoder();
    for (const [value, identity] of documentParts(state, frozen))hash.update(encoder.encode(identity ?? value));
    return hash.finish();
}
export async function planContent(state, frozen) {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) throw new KJValidationError('Agent plan SHA-256 binding requires the Web Crypto API');
    const hash = createChunkHash(), encoder = new TextEncoder();
    const pages = [];
    let length = 0, deadline = performance.now() + 12;
    for (const [value, identity] of documentParts(state, frozen)){
        const data = encoder.encode(value);
        length += data.byteLength;
        if (length > 1024 ** 3) throw new KJValidationError('Agent document binding exceeds 1 GiB');
        pages.push(data);
        hash.update(identity && identity !== value ? encoder.encode(identity) : data);
        if (typeof window !== 'undefined' && performance.now() >= deadline) {
            await yieldImportTask();
            deadline = performance.now() + 12;
        }
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const page of pages){
        bytes.set(page, offset);
        offset += page.byteLength;
    }
    pages.length = 0;
    const digest = await subtle.digest('SHA-256', bytes);
    return {
        fingerprint: hash.finish(),
        digest: [
            ...new Uint8Array(digest)
        ].map((byte)=>byte.toString(16).padStart(2, '0')).join('')
    };
}
