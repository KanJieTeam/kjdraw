import type { KJDocument } from './document.js';
/** Export a single model-space CAD layer as a GeoPackage 1.3 feature table.
 * EPSG 4326 uses longitude/latitude degrees and 3857 uses metres. Input
 * coordinates must already be in that CRS. No reprojection is performed. */
export declare function exportBrowserGeoPackage(doc: KJDocument, layerName: string, epsg: number): Uint8Array;
