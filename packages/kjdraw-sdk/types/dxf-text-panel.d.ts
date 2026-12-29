/** Mount a local TEXT replacement panel. This never changes the active editor or writes to the original file. */
export declare function createDXFTextPanel(host: HTMLElement, options?: {
    locale?: 'en' | 'zh-CN';
    theme?: 'light' | 'dark';
}): {
    reset: () => void;
    setOptions: (next: {
        locale?: 'en' | 'zh-CN';
        theme?: 'light' | 'dark';
    }) => void;
    dispose: () => void;
};
