import type { KJPlanarContour, KJPlanarContourRequest } from '../planar-contours.js';
export interface KJPlanarBooleanCertificate {
    readonly status: 'verified_exact' | 'unverified';
    readonly reason?: string;
    readonly slabs: number;
    readonly checksPassed: readonly string[];
    readonly omitted: readonly string[];
    /** Exact filled area in squared drawing units, coefficient times two to exponent, times pi when marked. */
    readonly area?: {
        readonly coefficient: string;
        readonly exponent: number;
        readonly multiplier?: 'pi';
    };
    readonly symmetricDifferenceAreaBound?: 0;
}
/**
 * Certify equality of regularized planar regions for binary64
 * line and arc rings. Independent of native clipping, arc predicates and area metadata.
 * Invalid or unsupported geometry never receives a positive certificate.
 */
export declare function checkExactBoolean(input: KJPlanarContourRequest, contours: readonly KJPlanarContour[]): KJPlanarBooleanCertificate;
