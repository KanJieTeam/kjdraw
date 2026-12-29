export declare const attachDxfAttributes: unique symbol;
export declare function dxfImportTransaction(signal?: AbortSignal): Readonly<{
    source: "adapter:dxf-ascii";
    signal: AbortSignal | undefined;
}>;
export declare function isDxfImport(options: object): options is {
    signal: AbortSignal | undefined;
};
export declare function yieldImportTask(): Promise<void>;
export declare const collectLinePages: unique symbol;
export interface DxfLinePacket {
    type: 'lines';
    metadata: string;
    objects: string;
    count: number;
    prefix: string;
    startHandle: string;
    layers: string[];
    handles: string[] | null;
    coordinates: Float64Array[];
}
export declare class DxfLinePages {
    readonly packet: DxfLinePacket;
    constructor(packet: DxfLinePacket);
    [Symbol.asyncIterator](): AsyncGenerator<string, void, unknown>;
}
