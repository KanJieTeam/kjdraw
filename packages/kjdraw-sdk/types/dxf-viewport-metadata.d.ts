import type { KJDocumentState } from './schema.js';
import type { ReadonlyDeep } from './utils.js';
export declare const DXF_VIEWPORT_METADATA_KEY = "dxf:viewport-metadata:v1";
export declare const DXF_VIEWPORT_METADATA_UNSUPPORTED_KEY = "dxf:viewport-metadata-unsupported:v1";
interface Tag {
    code: number;
    value: string;
}
interface RecordData {
    type: string;
    tags: readonly Tag[];
}
export interface DxfLinkedVertex {
    id: string;
    index: number;
    tags: readonly Tag[];
}
interface Metadata {
    linkedVertices?: DxfLinkedVertex[];
    schema: 'kjdraw.dxf.viewport-metadata.v1';
    sourceVersion: string;
    rootHandle: string | null;
    rootEntries: {
        name: string;
        code: number;
        handle: string;
    }[];
    records: RecordData[];
    entityReferences: {
        handle: string;
        id: string;
    }[];
    viewports: {
        id: string;
        fingerprint: string;
    }[];
    dimensionAssociationEntities?: {
        id: string;
        fingerprint: string;
    }[];
}
export declare const DXF_ALIGNED_CONTEXT = "ACDB_ALDIMOBJECTCONTEXTDATA_CLASS";
/** Capture the complete graph reached by a viewport extension or a known native
 * DIMASSOC reactor. This is preservation, not a dimension/constraint solver.
 * Values are opaque data, never executable or geological facts. */
export declare function captureViewportMetadata(state: ReadonlyDeep<KJDocumentState>, objects: readonly RecordData[], viewports: readonly {
    id: string;
    record: RecordData;
}[], dimensionAssociationRoots?: readonly string[], dimensionAssociationOwners?: readonly string[], vertexLinks?: readonly DxfLinkedVertex[]): Metadata | null;
/** Validate stored metadata again after KJD reopen or caller edits. Refuse a
 * stale/erased target rather than writing dangling handles or stripping data. */
export declare function prepareViewportMetadata(state: KJDocumentState): Metadata | null;
export declare function viewportMetadataReferenceMap(state: KJDocumentState, metadata: Metadata, rootHandle: string): ReadonlyMap<string, string>;
export declare function isViewportMetadataReference(code: number): boolean;
export {};
