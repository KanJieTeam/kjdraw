import type { KJDocumentState } from './schema.js';
export declare const DXF_GROUPS_KEY = "dxf:groups:v1";
interface Tag {
    code: number;
    value: string;
}
interface ObjectRecord {
    type: string;
    tags: readonly Tag[];
}
interface GroupGraph {
    root: string;
    code: number;
    dictionary: ObjectRecord;
    groups: ObjectRecord[];
    members: {
        handle: string;
        id: string;
    }[];
}
export declare function captureDxfGroups(objects: readonly ObjectRecord[], entityIds: ReadonlyMap<string, string>): GroupGraph | null;
export declare function prepareDxfGroups(state: KJDocumentState, allocate: () => string, reactorHandles: Map<string, string>, supported: boolean, root: string | null): {
    code: number;
    dictionary: string;
    records: ObjectRecord[];
} | null;
export {};
