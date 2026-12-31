export * from './plan-tools-topology.js';
export * from './plan-tools-constraints.js';
export * from './plan-tools-solve.js';
import type { KJDocument } from './document.js';
import type { KJNetworkOptions } from './planar-contours.js';
export interface KJPlanPanelOptions {
    root: HTMLElement;
    getDocument: () => KJDocument | null;
    canEdit?: () => boolean;
    onApplied?: () => void;
    selection?: readonly string[];
    backend?: KJNetworkOptions;
    operation?: number;
    locale?: 'zh-CN' | 'en';
    theme?: 'dark' | 'light';
    signal?: AbortSignal;
}
export declare function openPlanToolsPanel(options: KJPlanPanelOptions): HTMLDialogElement;
