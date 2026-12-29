import type { KJCanvasCamera, KJCanvasRenderer } from './canvas-renderer.js';
type Navigation = {
    enable: () => void;
    draw: (refresh: () => void) => void;
    finish: () => void;
};
export declare const navigation: WeakMap<KJCanvasRenderer, Navigation>;
/** One overscanned frame. Always sample the original, never the previous
 * resampling. Outside its coverage, paint a new one instead of exposing edges. */
export declare class NavigationBuffer {
    #private;
    constructor(renderer: KJCanvasRenderer, draw: Navigation['draw']);
    reset(): void;
    rememberFit(): void;
    cancel(): void;
    finish(): void;
    paint(ratio: number, previous: KJCanvasCamera | null, background: string, render: (context: CanvasRenderingContext2D, margin: number, source: KJCanvasCamera | null) => void, refresh: () => void): boolean;
}
export {};
