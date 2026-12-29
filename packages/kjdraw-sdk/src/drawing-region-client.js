// Generated from drawing-region-client.ts by scripts/build-typescript.mjs. Do not edit directly.
import { analyzeSelection } from './drawing-region-analysis.js';
import { yieldImportTask } from './import-scheduler.js';
function large(doc, ids) {
    if (ids.length >= 64) return true;
    let count = 0;
    for (const id of ids){
        const vertices = doc.getObject(id)?.payload.vertices;
        count += Array.isArray(vertices) ? vertices.length : 1;
        if (count >= 64) return true;
    }
    return false;
}
export async function inspectRegions(doc, request, signal, useWorker, backend = {}) {
    signal.throwIfAborted();
    if (!(useWorker ?? large(doc, request.ids))) return analyzeSelection(doc, request, backend);
    let worker;
    let ready = false;
    try {
        worker = new Worker(new URL('./drawing-region.worker.js', import.meta.url), {
            type: 'module',
            name: 'KJDraw regions'
        });
        return await runWorker(worker);
    } catch (error) {
        signal.throwIfAborted();
        if (ready || useWorker) throw error;
        return analyzeSelection(doc, request, backend);
    } finally{
        worker?.terminate();
    }
    async function runWorker(target) {
        let finished = false;
        const post = (message)=>target.postMessage(message);
        async function send() {
            for(let i = 0; i < request.ids.length; i += 128){
                if (finished || signal.aborted) return;
                if (doc.revision !== request.expectedRevision) throw new Error('Drawing changed during inspection');
                const entities = request.ids.slice(i, i + 128).map((id)=>{
                    const record = doc.getObject(id);
                    if (!record || record.id !== id) throw new Error('Curve is missing or erased');
                    const { type, kind, ownerId, payload, erased } = record;
                    const raw = record.source;
                    const source = type === 'ARC' && raw?.format === 'DXF' ? {
                        format: raw.format,
                        arcDegrees: raw.arcDegrees
                    } : null;
                    return {
                        id,
                        type,
                        kind,
                        ownerId,
                        payload,
                        erased,
                        source
                    };
                });
                post({
                    type: 'rows',
                    entities
                });
                if (i + 128 < request.ids.length) await yieldImportTask();
            }
            const options = backend.wasmUrl instanceof URL ? {
                ...backend,
                wasmUrl: backend.wasmUrl.href
            } : backend;
            post({
                type: 'run',
                id: doc.id,
                units: doc.header.units,
                revision: request.expectedRevision,
                backend: options
            });
        }
        let abort;
        try {
            return await new Promise((resolve, reject)=>{
                abort = ()=>reject(signal.reason);
                signal.addEventListener('abort', abort, {
                    once: true
                });
                target.onerror = (event)=>{
                    event.preventDefault();
                    reject(new Error(event.message || 'Region worker failed'));
                };
                target.onmessageerror = ()=>reject(new Error('Invalid region worker message'));
                target.onmessage = ({ data })=>{
                    if (data.type === 'ready' && !ready) {
                        ready = true;
                        void send().catch(reject);
                    } else if (data.type === 'error') reject(new Error(data.reason));
                    else if (ready && (data.type === 'report' || data.type === 'counts')) resolve(data);
                    else reject(new Error('Unexpected region worker message'));
                };
            });
        } finally{
            finished = true;
            signal.removeEventListener('abort', abort);
        }
    }
}
