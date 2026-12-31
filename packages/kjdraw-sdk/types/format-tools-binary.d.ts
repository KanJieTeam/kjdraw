type Bytes = ArrayBuffer | Uint8Array;
export declare function isBinaryDXF(source: Bytes): boolean;
/** Convert typed binary tags to the SDK's line-based group stream. R12 has byte-sized group codes. */
export declare function decodeBinaryDXF(source: Bytes, limits?: {
    maxBytes?: number;
    maxTags?: number;
}): string;
export declare function encodeBinaryDXF(ascii: string): Uint8Array;
export {};
