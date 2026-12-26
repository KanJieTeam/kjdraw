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
    /** For all differing cells, upper distances to the combined input
     * boundaries and to the output boundary. Each value is its coefficient
     * times 2^exponent in drawing units. Neither is a Hausdorff bound. */
    readonly differenceBand?: {
        readonly sourceCoefficient: string;
        readonly outputCoefficient: string;
        readonly exponent: number;
    };
    /** Outward bounds for area of differing open cells. Multiply each integer
     * coefficient by 2^exponent. A bound does not certify topology or equality. */
    readonly differenceArea?: {
        readonly lowerCoefficient: string;
        readonly upperCoefficient: string;
        readonly exponent: number;
        readonly cells: number;
    };
}
export declare function dyadic(value: number): [bigint, number];
/**
 * Certify equality of regularized planar regions for binary64
 * line and arc rings. Independent of native clipping, arc predicates and area metadata.
 * Invalid or unsupported geometry never receives a positive certificate.
 */
export declare function checkExactBoolean(input: KJPlanarContourRequest, contours: readonly KJPlanarContour[]): KJPlanarBooleanCertificate;
