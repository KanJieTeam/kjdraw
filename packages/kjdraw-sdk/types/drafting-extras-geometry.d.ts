import type { KJReadonlyObjectRecord as Entity, KJObjectPayload } from './schema.js';
import type { KJDraftPoint as P } from './drafting.js';
export interface KJExtraSpec {
    type: string;
    payload: KJObjectPayload;
}
export interface KJExtraInput {
    tool: number;
    ids?: readonly string[];
    points?: readonly P[];
    /** All angles in this panel are in degrees. */
    angle?: number;
    spin?: number;
    length?: number;
    radius?: number;
    count?: number;
    scale?: boolean;
    split?: boolean;
    fromStart?: boolean;
    branch?: number;
    tolerance?: number;
    allBranches?: boolean;
    ellipse?: 'focus' | 'four' | 'inscribed';
    x?: string;
    y?: string;
    from?: number;
    to?: number;
    step?: number;
    module?: number;
}
export declare const rad: (v: number) => number;
export declare const angle: (v: P) => number;
export declare function check(ok: unknown, msg: string): asserts ok;
export declare function positive(n: number | undefined): number;
export declare function count(n: number | undefined, min?: number, max?: number): number;
export declare function xy(v: unknown): import("./geometry/vector2.js").Point2;
/** A common arc-length parameterization for ticks, break points and temporary snaps. */
export declare function divisionPath(e: Entity): {
    length: number;
    parameter: (p: readonly number[]) => number;
    at: (t: number) => import("./geometry/vector2.js").Point2;
    normal: (t: number) => P;
    part: (t: number, s: number) => KJExtraSpec;
};
export declare function divisionMarks(e: Entity, n: number, size: number, split: boolean): KJExtraSpec[];
export declare function styleOf(e: Entity): KJObjectPayload;
/** Standard full-depth external spur gear, 20° pressure angle.
 * The involute flanks and root/tip circles are sampled as editable vertices.
 * No cutter fillet or undercut compensation is assumed. */
export declare function createSpurGear(center: P, module: number, teeth: number): KJExtraSpec;
/** Return all distinct alternatives, one native entity per alternative. */
export declare function precisionCandidates(input: KJExtraInput, entities?: readonly Entity[]): KJExtraSpec[];
/** Opt-in command for hosts that use plugin scopes without the workbench UI. */
export declare function registerSpurGearPlugin(sdk: import('./sdk.js').KJDrawSDK): Readonly<import("./sdk.js").KJPluginScope>;
