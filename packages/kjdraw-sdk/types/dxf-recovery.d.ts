import type { KJDocument } from './document.js';
export declare const missingLinksKey = "dxf:missing-references:v1";
export declare function rememberRecoverySource(doc: KJDocument, text: string): void;
export declare function hasRecoverySource(doc: KJDocument): boolean;
export declare function writeRecoveryCopy(doc: KJDocument, version: unknown, damaged: boolean): string;
