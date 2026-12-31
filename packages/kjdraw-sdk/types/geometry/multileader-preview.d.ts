import type { KJReadonlyObjectRecord } from '../schema.js';
/** Rendering-only decomposition of straight, planar MTEXT multileaders.
 * Keep every source tag, owner and identity on the original proxy. */
export declare function multiLeaderPreview(entity: KJReadonlyObjectRecord): readonly KJReadonlyObjectRecord[] | null;
