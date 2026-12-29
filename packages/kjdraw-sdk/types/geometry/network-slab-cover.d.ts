import type { KJNetworkSource, KJNetworkCurve } from './algebraic-boundary.js';
export declare function beyond(c: KJNetworkSource, axis: 0 | 1, cut: number, side: 1 | -1): boolean;
type Axis = 0 | 1;
type XY = KJNetworkCurve['start'];
type Fence = {
    source: number;
    low: boolean;
    cut: number;
};
type Seam = {
    ports: {
        at: XY;
        source: number;
    }[];
};
export declare function slabCover(curves: readonly KJNetworkSource[], axis: Axis, cuts: readonly number[], overlay: boolean): {
    visit: (k: number, rows: readonly KJNetworkSource[], ids: readonly number[], fences: readonly Fence[], halves?: ReadonlyMap<number, boolean>, lower?: Seam, upper?: Seam) => void;
    finish: () => void;
};
export {};
