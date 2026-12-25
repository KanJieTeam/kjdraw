import { type KJPlanarContourGeometry, type KJPlanarContourRequest, type KJPlanarReadbackReport, type KJContourBackendOptions } from './planar-contours.js';
export interface KJCheckedContourExport {
    readonly format: 'DXF' | 'KJD';
    readonly units: string;
    readonly data: string;
    readonly geometry: KJPlanarContourGeometry;
    readonly readback: KJPlanarReadbackReport;
}
/** Return a standalone drawing only after reopening and checking all
 * oriented XY cycles, multiplicities, bulges and canonical drawing units. */
export declare function exportCheckedPlanarContours(input: KJPlanarContourRequest, format: 'DXF' | 'KJD', units: string, options?: KJContourBackendOptions): Promise<KJCheckedContourExport>;
