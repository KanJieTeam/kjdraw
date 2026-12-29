// Generated from import-scheduler.ts by scripts/build-typescript.mjs. Do not edit directly.
const imports = new WeakSet();
export const attachDxfAttributes = Symbol('DXF INSERT attachment');
export function dxfImportTransaction(signal) {
    const options = Object.freeze({
        source: 'adapter:dxf-ascii',
        signal
    });
    imports.add(options);
    return options;
}
export function isDxfImport(options) {
    return imports.has(options);
}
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
export const collectLinePages = Symbol('DXF independent model lines');
export class DxfLinePages {
    packet;
    constructor(packet){
        this.packet = packet;
    }
    async *[Symbol.asyncIterator]() {
        yield this.packet.objects;
    }
}
