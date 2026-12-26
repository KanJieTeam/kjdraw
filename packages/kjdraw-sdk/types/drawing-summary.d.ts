import type { KJDrawEditor } from './editor.js';
/** Mount a read-only summary of all non-erased entities, including block contents.
 * The host retains its other children. Dispose explicitly or with the editor. */
export declare function createDrawingSummary(host: HTMLElement, editor: KJDrawEditor, options?: {
    locale?: 'en' | 'zh-CN';
    theme?: 'light' | 'dark';
}): {
    refresh(): void;
    dispose(): void;
};
