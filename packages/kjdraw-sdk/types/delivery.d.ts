import type { KJDocument } from './document.js';
type XY = readonly [number, number];
export interface SurveyPair {
    source: XY;
    target: XY;
    disabled?: boolean;
}
export declare function parseSurveyPairs(value: string): SurveyPair[];
/** Least-squares planar similarity. Residuals and RMS use target units. No outlier is silently removed. */
export declare function fitControlPoints(input: readonly SurveyPair[]): {
    scale: number;
    rotation: number;
    map: ([x, y]: XY) => XY;
    residuals: {
        rx: number;
        ry: number;
        error: number;
        used: boolean;
    }[];
    rms: number;
};
export type DrawingWindow = readonly [number, number, number, number];
export interface AtlasFrame {
    name: string;
    bounds: DrawingWindow;
}
export declare function plotWindows(doc: KJDocument, frameLayer?: string): AtlasFrame[];
export interface TileOptions {
    widthMm: number;
    heightMm: number;
    mmPerUnit: number;
    overlapMm?: number;
}
export declare function tileDrawing(bounds: DrawingWindow, o: TileOptions): AtlasFrame[];
/** Print at actual size, without page headers, scaling or browser margins. */
export declare function exportDrawingAtlas(doc: KJDocument, frames: readonly AtlasFrame[], o?: {
    widthMm?: number;
    heightMm?: number;
    mmPerUnit?: number;
    signal?: AbortSignal;
}): Promise<{
    sheets: {
        name: string;
        svg: string;
        report: import("./svg-export.js").KJSvgExportReport;
        paper: {
            widthMm: number;
            heightMm: number;
            millimetersPerDrawingUnit: number;
        };
    }[];
    html: string;
}>;
/** Offline HTML contains visible vector geometry. Never share a snapshot without reviewing its contents. */
export declare function exportOfflineDrawing(doc: KJDocument, window?: DrawingWindow): Promise<{
    html: string;
    report: import("./svg-export.js").KJSvgExportReport;
}>;
export {};
