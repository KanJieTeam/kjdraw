import type { ExportCurve, Primitive } from './arc-export-index.js';
export type Cell = (degrees: number) => number;
export type ContactOrder = (radians: number) => Cell | undefined;
type Settled = ReadonlyMap<string, readonly [number, number]>;
export declare function arcContactOrder(target: ExportCurve, candidates: Primitive[], settled?: Settled): ContactOrder | undefined;
export declare function unitSweep(radians: number, degrees: number): {
    left: number;
    right: number;
    low: number;
    high: number;
};
export {};
