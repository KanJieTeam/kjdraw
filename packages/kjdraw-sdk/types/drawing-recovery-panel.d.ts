import type { KJDrawEditor } from './editor.js';
/** Local opt-in for the current drawing. A saved copy is never loaded over live edits. */
export declare function createDrawingRecoveryPanel(host: HTMLElement, editor: KJDrawEditor, options: {
    key: string;
    delayMs?: number;
}): {
    dispose: () => void;
    flush: () => Promise<void>;
};
