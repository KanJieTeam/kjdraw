import type { KJDocument } from './document.js';
import { type KJContourBackendOptions, type KJPlanarContourEditRequest, type KJPlanarContourOperation } from './planar-contours.js';
export type KJInspectionView = 'network' | 'contours' | 'audit' | 'dxf';
/** Host bindings are sampled again before showing a result or committing it.
 * Omit apply for inspection only. Writable hosts enable local region fills
 * and supply the contour callback bound to the revision and geometry digest. */
export interface KJDrawingInspectionOptions {
    root: HTMLElement;
    getDocument: () => KJDocument | null;
    getSelection: () => readonly string[];
    locale?: 'en' | 'zh-CN';
    theme?: 'light' | 'dark';
    view?: KJInspectionView;
    operation?: KJPlanarContourOperation;
    /** Start the displayed check on open. Applying contours always requires confirmation. */
    preview?: boolean;
    /** Auto at 64 selected entities or estimated vertices. True requires a
     * module worker. False always computes on the host thread. */
    regionWorker?: boolean;
    backend?: KJContourBackendOptions;
    signal?: AbortSignal;
    apply?: (request: KJPlanarContourEditRequest) => Promise<unknown>;
}
/** Open a local drawing inspector in a host element. The caller owns the
 * drawing and selection. Closing the dialog removes its DOM and listeners. */
export declare function openDrawingInspection(options: KJDrawingInspectionOptions): HTMLDialogElement;
