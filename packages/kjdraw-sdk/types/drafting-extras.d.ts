import type { KJDrawWorkbench } from './workbench.js';
export * from './drafting-extras-edit.js';
export { createSpurGear, registerSpurGearPlugin, precisionCandidates, type KJExtraInput, type KJExtraSpec, } from './drafting-extras-geometry.js';
/** A separate picking surface keeps provisional geometry out of the active drawing and undo history. */
export declare function openDraftingExtras(host: KJDrawWorkbench, signal: AbortSignal, writable: () => boolean, initial?: number): HTMLDialogElement;
