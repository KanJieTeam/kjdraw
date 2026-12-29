import type { KJCanvasRenderer } from './canvas-renderer.js';
export declare function sceneCursor(point: readonly [number, number], renderer: KJCanvasRenderer): [number, number];
export declare function takeSnapScene(cursor: object): KJCanvasRenderer | undefined;
