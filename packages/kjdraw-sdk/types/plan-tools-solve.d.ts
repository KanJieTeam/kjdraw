import type { KJReadonlyObjectRecord, KJObjectPayload } from './schema.js';
export interface KJPlanConstraint {
    id: string;
    kind: 'equalLength' | 'equalAngle' | 'equalRadius' | 'symmetric' | 'parallel' | 'perpendicular' | 'coincident' | 'join' | 'horizontal' | 'vertical' | 'length' | 'radius' | 'angle' | 'distance' | 'fix';
    /** Angles use directed degrees, equalAngle compares line pairs AB and CD.
     * Symmetry reflects the first two points/centres/segment midpoints around line C.
     * Join connects the end of A to the start of B. */
    entities: string[];
    value?: number;
}
export interface KJPlanSolution {
    converged: boolean;
    residual: number;
    updates: {
        id: string;
        payload: KJObjectPayload;
    }[];
    redundant: string[];
    conflicts: string[];
    release: string[];
    degreesOfFreedom: number;
}
/** Damped simultaneous least squares in local coordinates. A line's independent
 * length and direction keep the angular residual well defined near a quadrant. */
export declare function solvePlanConstraints(entities: readonly KJReadonlyObjectRecord[], constraints: readonly KJPlanConstraint[], fixed?: readonly string[]): KJPlanSolution;
