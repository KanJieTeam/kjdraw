// Generated from hash-chunks.ts by scripts/build-typescript.mjs. Do not edit directly.
export function createChunkHash() {
    let high = 0xcbf29ce4, low = 0x84222325;
    function update(bytes) {
        for (const byte of bytes){
            low = (low ^ byte) >>> 0;
            const carry = Math.floor(low * 435 / 0x100000000);
            high = Math.imul(high, 435) + (low << 8) + carry >>> 0;
            low = Math.imul(low, 435) >>> 0;
        }
    }
    const finish = ()=>high.toString(16).padStart(8, '0') + low.toString(16).padStart(8, '0');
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
