import type { KJDocument } from './document.js';
export interface ToolDockOptions {
    root: HTMLElement;
    locale: 'zh-CN' | 'en';
    signal: AbortSignal;
    open: (n: number) => void;
    getDocument: () => KJDocument | null;
}
export declare function createToolDock(o: ToolDockOptions): {
    show: (n: number) => HTMLDialogElement;
    disconnect: () => void;
};
