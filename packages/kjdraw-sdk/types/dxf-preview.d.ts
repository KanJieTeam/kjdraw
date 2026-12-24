import { type KJCanvasTheme } from './canvas-renderer.js';
export declare function createDxfPreview(canvas: HTMLCanvasElement, theme?: KJCanvasTheme): {
    push: (segments: Float64Array) => void;
    dispose: () => void;
};
