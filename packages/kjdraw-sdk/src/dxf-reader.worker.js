// Generated from dxf-reader.worker.ts by scripts/build-typescript.mjs. Do not edit directly.
import { createDXFFileAdapter } from './dxf-adapter.js';
const scope = globalThis;
let pages;
scope.onmessage = async ({ data })=>{
    try {
        if (data === 'next') {
            if (!pages) throw new Error('DXF Worker has no pending import');
            const page = pages.next();
            if (page.done) {
                pages = undefined;
                scope.postMessage({
                    type: 'done'
                });
            } else scope.postMessage({
                type: 'page',
                json: page.value
            });
            return;
        }
        const document = await createDXFFileAdapter().read(data.source, {
            dxfWorker: false,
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
        const { metadata, objectCount, batches } = document.objectBatches(512, true);
        pages = function*() {
            for (const batch of batches)yield typeof batch === 'string' ? batch : JSON.stringify(batch);
        }();
        scope.postMessage({
            type: 'metadata',
            json: JSON.stringify(metadata),
            count: objectCount
        });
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
