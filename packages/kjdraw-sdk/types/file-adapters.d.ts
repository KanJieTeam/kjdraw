export type KJFileOperation = 'read' | 'write';
export interface KJFileFormatDescriptor {
    read: string[];
    write: string[];
    notes: string[];
}
export interface KJFileFormatDescriptorInput {
    read?: readonly (string | number)[];
    write?: readonly (string | number)[];
    notes?: readonly unknown[];
}
export type KJFileFormatMap = Record<string, KJFileFormatDescriptor>;
export type KJFileFormatMapInput = Record<string, KJFileFormatDescriptorInput>;
export interface KJFileAdapterContext extends Record<string, unknown> {
    format?: string;
    version?: string | number | null;
    adapter?: Readonly<KJFileAdapter>;
    adapterId?: string | null;
}
export interface KJFileAdapterOptions extends Record<string, unknown> {
    format?: string;
    version?: string | number | null;
    adapterId?: string | null;
    /** Auto uses a module Worker for browser DXF Blobs of at least 1 MiB. */
    dxfWorker?: 'auto' | boolean;
    /** Opt in on both read and write for coordinate-only changes to the original
     * DXF 2018 text. Retains a source snapshot in memory until the document is released. */
    dxfSourceEdits?: 'coordinates';
    /** Opt in to a separate recovery copy for a damaged DXF 2018 import.
     * Keeps unresolved links, supports limited coordinate edits and never rebuilds missing targets. */
    dxfMissingReferences?: 'preserve';
    /** Transient model-space segments in groups of x1, y1, x2, y2. */
    onDxfPreview?: (segments: Float64Array) => void;
    /** Cancels cooperative file readers before they commit a document. */
    signal?: AbortSignal;
    /** Bounded host progress without exposing file contents. */
    onProgress?: (progress: Readonly<KJFileReadProgress>) => void;
}
export interface KJFileReadProgress {
    phase: 'validate' | 'upload' | 'convert' | 'download' | 'source' | 'parse' | 'import';
    completed: number;
    total?: number;
    unit: 'bytes' | 'percent' | 'steps' | 'tags' | 'entities';
}
export interface KJFileAdapter<TRead = unknown, TWrite = unknown> {
    id: string;
    priority: number;
    vendor: string | null;
    formats: KJFileFormatMap;
    capabilities: Record<string, unknown>;
    preservation: Record<string, unknown>;
    sniff?: (source: unknown, options: KJFileAdapterOptions) => boolean | Promise<boolean>;
    read?: (source: unknown, options: KJFileAdapterContext) => TRead | Promise<TRead>;
    write?: (document: unknown, options: KJFileAdapterContext) => TWrite | Promise<TWrite>;
}
export interface KJFileAdapterDefinition<TRead = unknown, TWrite = unknown> extends Record<string, unknown> {
    id?: string;
    priority?: number;
    vendor?: string | null;
    formats?: KJFileFormatMapInput;
    capabilities?: Record<string, unknown>;
    preservation?: Record<string, unknown>;
    sniff?: (source: unknown, options: KJFileAdapterOptions) => boolean | Promise<boolean>;
    read?: (source: unknown, options: KJFileAdapterContext) => TRead | Promise<TRead>;
    write?: (document: unknown, options: KJFileAdapterContext) => TWrite | Promise<TWrite>;
}
export interface KJFileAdapterCapability {
    id: string;
    vendor: string | null;
    formats: KJFileFormatMap;
    capabilities: Record<string, unknown>;
    preservation: Record<string, unknown>;
}
export declare function defineFileAdapter<TRead = unknown, TWrite = unknown>(definition?: KJFileAdapterDefinition<TRead, TWrite>): Readonly<KJFileAdapter<TRead, TWrite>>;
export declare class KJFileAdapterRegistry {
    #private;
    register(definition: KJFileAdapterDefinition, { replace }?: {
        replace?: boolean;
    }): () => boolean;
    get(id: string): Readonly<KJFileAdapter> | null;
    list(): ReadonlyArray<Readonly<KJFileAdapter>>;
    find({ format, version, operation, adapterId }?: KJFileAdapterOptions & {
        operation?: KJFileOperation;
    }): Readonly<KJFileAdapter> | null;
    read(source: unknown, inputOptions?: KJFileAdapterOptions): Promise<unknown>;
    write(document: unknown, options?: KJFileAdapterOptions): Promise<unknown>;
    capabilityMatrix(): KJFileAdapterCapability[];
}
