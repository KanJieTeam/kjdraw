// Generated from drawing-recovery.ts by scripts/build-typescript.mjs. Do not edit directly.
import { yieldImportTask } from './import-scheduler.js';
import { createKJDFileAdapter, KJD_DEFAULT_READ_LIMITS } from './kjd-adapter.js';
const store = 'drafts';
function checkKey(key) {
    if (typeof key !== 'string' || !key.trim() || key.length > 512) throw new RangeError('Expected a stable recovery key');
}
async function access(key, change) {
    checkKey(key);
    const db = await new Promise((resolve, reject)=>{
        const request = indexedDB.open('kjdraw-drawing-recovery-v1', 1);
        request.onupgradeneeded = ()=>request.result.createObjectStore(store);
        request.onsuccess = ()=>resolve(request.result);
        request.onerror = ()=>reject(request.error);
    });
    try {
        change?.signal?.throwIfAborted();
        return await new Promise((resolve, reject)=>{
            const tx = db.transaction(store, change ? 'readwrite' : 'readonly');
            const bucket = tx.objectStore(store);
            const read = bucket.get(key);
            let current;
            let failure;
            const cancel = ()=>{
                try {
                    tx.abort();
                } catch  {}
            };
            const cleanup = ()=>change?.signal?.removeEventListener('abort', cancel);
            change?.signal?.addEventListener('abort', cancel, {
                once: true
            });
            tx.oncomplete = ()=>{
                cleanup();
                resolve(current);
            };
            tx.onabort = ()=>{
                cleanup();
                reject(failure ?? change?.signal?.reason ?? tx.error ?? new Error('Recovery transaction aborted'));
            };
            read.onsuccess = ()=>{
                current = read.result;
                if (!change) return;
                try {
                    if (current === undefined ? change.expected !== null : !change.expected || current.token !== change.expected || change.draft && change.draft.documentId !== current.documentId) {
                        throw new DOMException('A recovery copy exists or has changed', 'InvalidStateError');
                    }
                    if (change.draft) bucket.put(change.draft, key);
                    else bucket.delete(key);
                } catch (error) {
                    failure = error;
                    tx.abort();
                }
            };
        });
    } finally{
        db.close();
    }
}
async function token(data) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b)=>b.toString(16).padStart(2, '0')).join('');
}
export async function readDrawingRecovery(key) {
    const draft = await access(key);
    if (!draft) return null;
    if (!(draft.data instanceof Uint8Array) || draft.data.length > KJD_DEFAULT_READ_LIMITS.maxBytes || typeof draft.token !== 'string' || await token(new Uint8Array(draft.data)) !== draft.token.split('.').at(-1)) throw new Error('Invalid drawing recovery copy');
    const drawing = await createKJDFileAdapter().read(draft.data, {});
    if (drawing.id !== draft.documentId || drawing.revision !== draft.revision) throw new Error('Recovery revision mismatch');
    return {
        drawing,
        token: draft.token,
        savedAt: draft.savedAt
    };
}
export async function discardDrawingRecovery(key, expectedToken) {
    if (!expectedToken) throw new Error('Expected a recovery token');
    await access(key, {
        expected: expectedToken
    });
}
export function createDrawingRecovery(drawing, options) {
    const { key, delayMs = 1200, onStatus } = options;
    checkKey(key);
    if (!Number.isSafeInteger(delayMs) || delayMs < 0 || delayMs > 2147483647) throw new RangeError('Invalid recovery delay');
    let expected = options.resumeToken ?? null;
    const controller = new AbortController();
    let disposed = false, generation = 0, saved = -1;
    let timer;
    let state = 'idle';
    let queue = Promise.resolve();
    function status(next, error) {
        if (disposed) return;
        state = next;
        try {
            onStatus?.(state, error);
        } catch  {}
    }
    async function save() {
        controller.signal.throwIfAborted();
        if (saved === generation) return;
        const target = generation;
        status('saving');
        try {
            controller.signal.throwIfAborted();
            const source = drawing.objectBatches(512, true);
            if (source.objectCount > KJD_DEFAULT_READ_LIMITS.maxObjects) throw new RangeError('Drawing exceeds the recovery object limit');
            const metadata = JSON.stringify(source.metadata);
            const encoder = new TextEncoder();
            const pieces = [];
            let size = 0;
            const add = (value)=>{
                const part = encoder.encode(value);
                size += part.byteLength;
                if (size > KJD_DEFAULT_READ_LIMITS.maxBytes) throw new RangeError('Drawing exceeds the recovery byte limit');
                pieces.push(part);
            };
            add(metadata.slice(0, -1) + ',"objects":{');
            let comma = '', deadline = performance.now() + 8;
            for (const page of source.batches){
                if (typeof page !== 'string') throw new Error('Expected serialized object pages');
                add(comma + page.slice(1, -1));
                comma = ',';
                if (performance.now() >= deadline) {
                    await yieldImportTask();
                    controller.signal.throwIfAborted();
                    if (target !== generation) return;
                    deadline = performance.now() + 8;
                }
            }
            add('}}');
            const data = new Uint8Array(size);
            let offset = 0;
            for (const part of pieces){
                data.set(part, offset);
                offset += part.byteLength;
            }
            const digest = await token(data);
            controller.signal.throwIfAborted();
            if (target !== generation) return;
            const draft = {
                data,
                token: crypto.randomUUID() + '.' + digest,
                revision: drawing.revision,
                documentId: drawing.id,
                savedAt: new Date().toISOString()
            };
            await access(key, {
                expected,
                draft,
                signal: controller.signal
            });
            expected = draft.token;
            saved = target;
            if (generation === target) status('saved');
        } catch (error) {
            status(error instanceof DOMException && error.name === 'InvalidStateError' ? 'conflict' : 'error', error);
            throw error;
        }
    }
    function flush() {
        if (disposed) return Promise.reject(new Error('Recovery controller disposed'));
        clearTimeout(timer);
        const pending = queue.then(async ()=>{
            await save();
            while(saved !== generation)await save();
        });
        queue = pending.catch(()=>{});
        return pending;
    }
    const off = drawing.on('document:change', ()=>{
        generation++;
        clearTimeout(timer);
        timer = setTimeout(()=>{
            void flush().catch(()=>{});
        }, delayMs);
        status('pending');
    });
    return {
        get state () {
            return state;
        },
        flush,
        dispose () {
            disposed = true;
            controller.abort();
            clearTimeout(timer);
            off();
        }
    };
}
