import type { KJReadonlyObjectRecord } from '../schema.js';
/** Read-only projection. A proxy must remain a proxy in the document, including
 * its unrecognized tags. Reject ambiguous coordinates and unsupported OCS. */
export declare function tracePreview(entity: KJReadonlyObjectRecord): KJReadonlyObjectRecord | null;
