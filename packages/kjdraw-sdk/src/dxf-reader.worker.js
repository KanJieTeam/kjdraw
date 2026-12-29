// Generated from dxf-reader.worker.ts by scripts/build-typescript.mjs. Do not edit directly.
import { collectLinePages } from './import-scheduler.js';
import { createDXFFileAdapter } from './dxf-adapter.js';
const scope = globalThis;
let pages;
let pending;
function preparePage() {
    if (!pages) return;
    try {
        const page = pages.next();
        if (page.done) {
            pages = undefined;
            pending = {
                type: 'done'
            };
        } else {
            pending = {
                type: 'page',
                json: typeof page.value === 'string' ? page.value : JSON.stringify(page.value)
            };
        }
    } catch (error) {
        pages = undefined;
        pending = {
            type: 'error',
            message: error instanceof Error ? error.message : String(error)
        };
    }
}
scope.onmessage = async ({ data })=>{
    try {
        if (data === 'next') {
            if (!pending) throw new Error('DXF Worker has no pending import');
            scope.postMessage(pending);
            pending = undefined;
            preparePage();
            return;
        }
        let transferred = false;
        const sendLines = (packet)=>{
            scope.postMessage(packet, packet.coordinates.map((values)=>values.buffer));
            transferred = true;
        };
        const document = await createDXFFileAdapter().read(data.source, {
            dxfWorker: false,
            ...data.compact ? {
                [collectLinePages]: sendLines
            } : {},
            limits: data.limits,
            onProgress: (progress)=>scope.postMessage({
                    type: 'progress',
                    progress
                }),
            ...data.preview ? {
                onDxfPreview: (segments)=>scope.postMessage({
                        type: 'preview',
                        segments
                    }, [
                        segments.buffer
                    ])
            } : {}
        });
        if (transferred) return;
        const { metadata, objectCount, batches } = document.objectBatches(512, true);
        pages = batches[Symbol.iterator]();
        scope.postMessage({
            type: 'metadata',
            json: JSON.stringify(metadata),
            count: objectCount
        });
        preparePage();
    } catch (error) {
        scope.postMessage({
            type: 'error',
            message: error instanceof Error ? error.message : String(error)
        });
    }
};
scope.postMessage({
    type: 'ready'
});
