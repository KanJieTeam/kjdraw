// Generated from drawing-region.worker.ts by scripts/build-typescript.mjs. Do not edit directly.
import { analyzeSelection } from './drawing-region-analysis.js';
const scope = globalThis;
const rows = new Map();
const ids = [];
scope.onmessage = async ({ data })=>{
    try {
        if (data.type === 'rows') {
            for (const entity of data.entities){
                rows.set(entity.id, entity);
                ids.push(entity.id);
            }
            return;
        }
        const { id, revision, units, backend } = data;
        const selected = {
            id,
            revision,
            header: {
                units
            },
            getObject: (key)=>rows.get(key) ?? null
        };
        const result = await analyzeSelection(selected, {
            ids,
            expectedRevision: revision
        }, backend);
        scope.postMessage(result);
    } catch (error) {
        scope.postMessage({
            type: 'error',
            reason: error instanceof Error ? error.message : String(error)
        });
    }
};
scope.postMessage({
    type: 'ready'
});
