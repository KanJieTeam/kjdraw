// Generated from import-scheduler.ts by scripts/build-typescript.mjs. Do not edit directly.
export function yieldImportTask() {
    if (typeof window === 'undefined' || typeof MessageChannel === 'undefined') {
        return new Promise((resolve)=>setTimeout(resolve, 0));
    }
    return new Promise((resolve)=>{
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ()=>{
            port1.close();
            port2.close();
            resolve();
        };
        port2.postMessage(null);
    });
}
