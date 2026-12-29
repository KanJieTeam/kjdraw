export interface KJDXFTextEdit {
    readonly handle: string;
    /** Exact group 1 value, including leading and trailing spaces. */
    readonly expectedText: string;
    readonly text: string;
}
export interface KJDXFTextPatch {
    readonly edits: readonly KJDXFTextEdit[];
    readonly version: string;
    readonly sourceSha256: string;
    readonly outputSha256: string;
    readonly sourceBytes: number;
    readonly outputBytes: number;
}
/** Preview direct TEXT replacements on original DXF bytes without serializing the drawing. */
export declare function previewDXFTextPatch(source: Uint8Array, edits: readonly KJDXFTextEdit[]): Promise<KJDXFTextPatch>;
/** Recheck the reviewed file and return a new byte array. The caller owns approval and persistence. */
export declare function applyDXFTextPatch(source: Uint8Array, plan: KJDXFTextPatch): Promise<Uint8Array>;
