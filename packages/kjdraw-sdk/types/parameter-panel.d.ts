import type { KJDocument } from './document.js';
import type { KJCommandArguments } from './commands.js';
type Action = 'DESIGNCREATE' | 'DESIGNUPDATE' | 'DESIGNDELETE';
export interface KJParameterPanelOptions {
    root: HTMLElement;
    getDocument: () => KJDocument | null;
    selection?: readonly string[];
    locale?: 'zh-CN' | 'en';
    theme?: 'light' | 'dark';
    signal?: AbortSignal;
    apply?: (command: Action, args: KJCommandArguments, revision: number) => Promise<unknown>;
}
export declare function openParameterPanel(options: KJParameterPanelOptions): HTMLDialogElement;
export {};
