import type { KJDrawEditor } from './editor.js';
export interface KJEntityBrowserOptions {
    locale?: 'en' | 'zh-CN';
    theme?: 'light' | 'dark';
}
/** Browse the active space and select visible entities without changing geometry.
 * The host owns its editor. Disposal of either unmounts only this component. */
export declare function createEntityBrowser(host: HTMLElement, editor: KJDrawEditor, options?: KJEntityBrowserOptions): {
    refresh: () => void;
    dispose: () => void;
};
