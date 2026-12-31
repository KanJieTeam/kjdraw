import type { KJDocument } from './document.js';
import type { KJDesignDefinition } from './design-relations.js';
/** Fixed direction, signed side and centre are taken from native geometry at bind time. */
export interface KJDimensionDrive {
    driverId: string;
    name?: string;
    min?: number;
    max?: number;
    dependents?: readonly {
        id: string;
        relationship: 'parallel' | 'perpendicular' | 'concentric' | 'externalTangent' | 'lineTangent' | 'alignedDimension';
    }[];
}
/** Compile one directed constraint group into persistent KJD design bindings.
 * A line changes length along its original axis. A circle changes radius at a fixed centre.
 * Parallel/perpendicular followers keep their start and length ratio. Concentric rings
 * keep their radial clearance. Tangent followers keep their size and original side.
 */
export declare function dimensionDriveDefinition(document: KJDocument, options: KJDimensionDrive): KJDesignDefinition;
