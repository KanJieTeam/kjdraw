export declare function createChunkHash(): {
    update: (bytes: Uint8Array) => void;
    finish: () => string;
};
export declare function hashChunks(chunks: Iterable<string>): string;
