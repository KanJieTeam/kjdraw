import { type BaseRevisionReview } from './base-review.js';
import type { KJDocument } from './document.js';
export interface KJBaseReviewPanelOptions {
    root: HTMLElement;
    getDocument: () => KJDocument | null;
    previous?: KJDocument;
    locale?: 'zh-CN' | 'en';
    theme?: 'dark' | 'light';
    signal?: AbortSignal;
    /** Omit to make this a read-only viewer. */
    onClouds?: (review: BaseRevisionReview, signal: AbortSignal, indices: number[]) => Promise<void>;
    onApply?: (review: BaseRevisionReview, ids: string[], signal: AbortSignal) => Promise<void>;
}
/** The active document is the incoming base. Open an older DXF locally for reference. */
export declare function openBaseReviewPanel(options: KJBaseReviewPanelOptions): HTMLDialogElement;
