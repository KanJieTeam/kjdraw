export * from './format-tools-binary.js';
export * from './format-tools-shx.js';
export * from './format-tools-hpgl.js';
export * from './format-tools-transfer.js';
export * from './format-tools-text.js';
import type { KJDocument } from './document.js';
export interface KJFormatToolsOptions {
    root: HTMLElement | ShadowRoot;
    getDocument(): KJDocument | null;
    getSelection(): readonly string[];
    locale: 'zh-CN' | 'en';
    signal: AbortSignal;
    canEdit(): boolean;
    onApplied(): void;
    operation: number;
}
export declare function openFormatTools(options: KJFormatToolsOptions): HTMLDialogElement;
