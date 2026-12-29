import { type DxfLinePacket } from './import-scheduler.js';
import { KJDocument } from './document.js';
import type { KJFileAdapterOptions, KJFileReadProgress } from './file-adapters.js';
export declare const dxfBatchReader: unique symbol;
export type DxfWorkerMessage = DxfLinePacket | {
    type: 'ready' | 'done';
} | {
    type: 'progress';
    progress: KJFileReadProgress;
} | {
    type: 'preview';
    segments: Float64Array;
} | {
    type: 'metadata';
    json: string;
    count: number;
} | {
    type: 'page';
    json: string;
} | {
    type: 'error';
    message: string;
};
export interface DxfWorkerRequest {
    source: Blob;
    limits: {
        maxBytes: number;
        maxTags: number;
        maxEntities: number;
    };
    preview: boolean;
    compact?: boolean;
}
export declare function readDxfInWorker(source: Blob, limits: DxfWorkerRequest['limits'], options: KJFileAdapterOptions): Promise<KJDocument | null>;
