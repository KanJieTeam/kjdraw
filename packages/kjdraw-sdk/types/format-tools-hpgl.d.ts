import { KJDocument } from './document.js';
/** Parse vector plotter commands locally. Unknown opcodes are reported and their data skipped. */
export declare function readHPGL(input: string | ArrayBuffer | Uint8Array): Promise<{
    document: KJDocument;
    warnings: string[];
}>;
