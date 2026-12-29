// Generated from dxf-worker-client.ts by scripts/build-typescript.mjs. Do not edit directly.
import { DxfLinePages } from './import-scheduler.js';
import { KJDocument } from './document.js';
import { KJValidationError } from './errors.js';
export const dxfBatchReader = Symbol('KJDraw DXF batch reader');
export async function readDxfInWorker(source, limits, options) {
    const { signal } = options;
    const aborted = ()=>new KJValidationError('DXF read aborted');
    if (signal?.aborted) throw aborted();
    let worker;
    try {
        worker = new Worker(new URL('./dxf-reader.worker.js', import.meta.url), {
            type: 'module',
            name: 'KJDraw DXF'
        });
    } catch  {
        if (options.dxfWorker === true) throw new KJValidationError('DXF module Worker is unavailable');
        return null;
    }
    let terminated = false;
    const terminate = ()=>{
        if (!terminated) worker.terminate();
        terminated = true;
    };
    let resolve;
    let reject;
    const receive = ()=>new Promise((accept, fail)=>{
            resolve = accept;
            reject = fail;
        });
    const cancel = ()=>reject(aborted());
    worker.onerror = (event)=>{
        event.preventDefault();
        reject(new KJValidationError(event.message || 'DXF Worker failed'));
    };
    worker.onmessageerror = ()=>reject(new KJValidationError('Invalid DXF Worker message'));
    worker.onmessage = ({ data })=>{
        try {
            if (data.type === 'progress') options.onProgress?.(Object.freeze(data.progress));
            else if (data.type === 'preview') options.onDxfPreview?.(data.segments);
            else if (data.type === 'error') reject(new KJValidationError(data.message));
            else resolve(data);
        } catch (error) {
            reject(error);
        }
    };
    async function* pages() {
        while(true){
            if (signal?.aborted) throw aborted();
            const response = receive();
            worker.postMessage('next');
            const page = await response;
            if (page.type === 'done') {
                terminate();
                return;
            }
            if (page.type !== 'page') throw new KJValidationError('Expected a DXF object page');
            yield page.json;
        }
    }
    signal?.addEventListener('abort', cancel, {
        once: true
    });
    const timer = setTimeout(()=>reject(new KJValidationError('DXF Worker startup timed out')), 15000);
    try {
        try {
            const ready = await receive();
            if (ready.type !== 'ready') throw new KJValidationError('Invalid DXF Worker handshake');
        } catch (error) {
            if (signal?.aborted || options.dxfWorker === true) throw error;
            return null;
        } finally{
            clearTimeout(timer);
        }
        const result = receive();
        const openStream = options[dxfBatchReader];
        worker.postMessage({
            source,
            limits,
            compact: !openStream,
            preview: Boolean(options.onDxfPreview)
        });
        const metadata = await result;
        if (!openStream && metadata.type === 'lines') {
            terminate();
            return await KJDocument.openObjectPages(metadata.metadata, metadata.count, new DxfLinePages(metadata), signal);
        }
        if (metadata.type !== 'metadata') throw new KJValidationError('Expected DXF Worker metadata');
        if (openStream) {
            const session = await openStream({
                metadata: metadata.json,
                objectCount: metadata.count,
                batches: pages(),
                ...signal ? {
                    signal
                } : {}
            });
            return await KJDocument.fromCoreSession(session, metadata.json, signal);
        }
        return await KJDocument.openObjectPages(metadata.json, metadata.count, pages(), signal);
    } finally{
        signal?.removeEventListener('abort', cancel);
        terminate();
    }
}
