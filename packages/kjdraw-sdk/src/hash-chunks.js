// Generated from hash-chunks.ts by scripts/build-typescript.mjs. Do not edit directly.
export function createChunkHash() {
    let high = 0xcbf29ce4 | 0, low = 0x84222325 | 0;
    function update(bytes) {
        let hi = high, lo = low;
        for(let i = 0; i < bytes.length; i++){
            lo ^= bytes[i];
            const carry = Math.imul(lo >>> 16, 435) + (Math.imul(lo & 65535, 435) >>> 16) >>> 16;
            hi = Math.imul(hi, 435) + (lo << 8) + carry | 0;
            lo = Math.imul(lo, 435);
        }
        high = hi;
        low = lo;
    }
    const finish = ()=>(high >>> 0).toString(16).padStart(8, '0') + (low >>> 0).toString(16).padStart(8, '0');
    return {
        update,
        finish
    };
}
export function hashChunks(chunks) {
    const hash = createChunkHash(), encoder = new TextEncoder();
    for (const chunk of chunks)hash.update(encoder.encode(chunk));
    return hash.finish();
}
