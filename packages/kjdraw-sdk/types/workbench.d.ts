import { type KJDrawingInspectionOptions } from './drawing-inspection.js';
import { KJCanvasRenderer } from './canvas-renderer.js';
import type { KJDrawSDK, KJSDKCommandEnvelopeReceipt } from './sdk.js';
import { KJDocument } from './document.js';
import type { KJCommandArguments } from './commands.js';
import type { KJFileAdapterOptions } from './file-adapters.js';
import { type KJDrawingPrintHtml, type KJDrawingPrintOptions } from './print-export.js';
import { type KJDrawingPngExport, type KJDrawingPngOptions } from './drawing-image.js';
import { type KJWorkbenchLayout } from './layout.js';
import { type KJDraftTool } from './drafting.js';
export type { KJWorkbenchLayout } from './layout.js';
export type KJWorkbenchLocale = 'en' | 'zh-CN';
export type KJWorkbenchTheme = 'dark' | 'light';
export type KJWorkbenchTool = 'select' | 'fence' | 'pan' | KJDraftTool | 'text' | 'measure' | 'move' | 'copy';
export interface KJDrawWorkbenchOptions {
    sdk?: KJDrawSDK;
    document?: KJDocument | 'blank' | 'sample' | null;
    locale?: KJWorkbenchLocale;
    theme?: KJWorkbenchTheme;
    readonly?: boolean;
    grid?: boolean;
    showLayers?: boolean;
    showInspector?: boolean;
    toolbar?: boolean;
    layout?: KJWorkbenchLayout;
    title?: string;
    /** Browser-side ceiling checked before a selected file is read into memory. */
    maxFileBytes?: number;
    /** Opt into a request from the built-in file picker. Only true allows one
     * larger DXF read. The host byte ceiling and document authority still apply. */
    confirmLargeDxf?: (request: Readonly<{
        fileName: string;
        bytes: number;
        reason: 'size' | 'entity' | 'tag';
        signal: AbortSignal;
    }>) => boolean | Promise<boolean>;
    onChange?: (event: KJDrawWorkbenchChange) => void;
    onError?: (error: unknown) => void;
}
export interface KJDrawWorkbenchChange {
    document: KJDocument;
    revision: number;
    entityCount: number;
}
export interface KJWorkbenchOpenOptions extends KJFileAdapterOptions {
    fileName?: string;
    /** Authorize this DXF read only (64 MiB, 1M entities, 8M tags). Requires
     * a module Worker by default. Explicit lower limits still apply. The SDK
     * releases this import when its last editor switches or is disposed. */
    largeDxf?: boolean;
}
export interface KJWorkbenchSaveOptions extends KJFileAdapterOptions {
    fileName?: string;
    download?: boolean;
}
export type KJWorkbenchPrintOptions = Omit<KJDrawingPrintOptions, 'layoutId' | 'locale'> & {
    layoutId?: string;
};
export type KJWorkbenchPngOptions = Omit<KJDrawingPngOptions, 'layoutId'> & {
    layoutId?: string;
    fileName?: string;
    download?: boolean;
};
export interface KJWorkbenchSnapshot {
    locale: KJWorkbenchLocale;
    theme: KJWorkbenchTheme;
    layout: KJWorkbenchLayout;
    drawingLayoutId: string | null;
    spaceId: string | null;
    paperPreview: boolean;
    tool: KJWorkbenchTool;
    documentId: string | null;
    revision: number;
    entityCount: number;
    selectedIds: readonly string[];
    render: ReturnType<KJCanvasRenderer['render']>;
}
/** A framework-neutral reference CAD workbench that can be embedded with one call. */
export declare class KJDrawWorkbench {
    #private;
    readonly container: HTMLElement | ShadowRoot;
    readonly root: HTMLElement;
    readonly sdk: KJDrawSDK;
    readonly renderer: KJCanvasRenderer;
    readonly ready: Promise<this>;
    constructor(container: HTMLElement | ShadowRoot, options?: KJDrawWorkbenchOptions);
    get document(): KJDocument | null;
    get locale(): KJWorkbenchLocale;
    get theme(): KJWorkbenchTheme;
    get layout(): KJWorkbenchLayout;
    /** Null means model space; independent of the classic/compact/focus interface layout. */
    get drawingLayoutId(): string | null;
    get spaceId(): string | null;
    get paperPreview(): boolean;
    get tool(): KJWorkbenchTool;
    /** Switch the displayed model/paper space without changing document state or undo history.
     * Existing paper layouts are read-only previews; return to null (Model) to edit.
     */
    setDrawingLayout(layoutId: string | null): this;
    /** Change presentation without replacing the drawing or its undo history. */
    setOptions(options: Pick<KJDrawWorkbenchOptions, 'readonly' | 'grid' | 'toolbar' | 'showLayers' | 'showInspector' | 'title' | 'maxFileBytes' | 'layout'>): this;
    setLocale(locale: KJWorkbenchLocale): this;
    snapshot(): Readonly<KJWorkbenchSnapshot>;
    setTheme(theme: KJWorkbenchTheme): this;
    setLayout(value: KJWorkbenchLayout): this;
    setTool(tool: KJWorkbenchTool): this;
    setDocument(document: KJDocument): Promise<this>;
    open(source: unknown, options?: KJWorkbenchOpenOptions): Promise<KJDocument>;
    /** Compare an older base with the active model. Only checked notes can be inserted. */
    openBaseReview(previous?: KJDocument): HTMLDialogElement;
    /** Open drawing tools or a specific operation in the active model space. */
    openProfessionalTool(operation?: number): HTMLDialogElement;
    openParameters(): HTMLDialogElement;
    /** Inspect the current selection or drawing. Only explicit confirmation creates new contours. */
    openInspection({ view, operation, preview }?: Pick<KJDrawingInspectionOptions, 'view' | 'operation' | 'preview'>): HTMLDialogElement;
    execute<TResult = unknown>(command: string, args?: KJCommandArguments, options?: {
        expectedRevision?: number;
    }): Promise<KJSDKCommandEnvelopeReceipt<TResult>>;
    save(format?: 'KJD' | 'DXF' | 'SVG', options?: KJWorkbenchSaveOptions): Promise<unknown>;
    print(options?: KJWorkbenchPrintOptions): Promise<KJDrawingPrintHtml>;
    exportPng(options?: KJWorkbenchPngOptions): Promise<KJDrawingPngExport>;
    dispose(): void;
}
export declare function mountKJDrawWorkbench(container: HTMLElement | ShadowRoot, options?: KJDrawWorkbenchOptions): KJDrawWorkbench;
export declare function defineKJDrawWorkbenchElement(tagName?: string): CustomElementConstructor;
