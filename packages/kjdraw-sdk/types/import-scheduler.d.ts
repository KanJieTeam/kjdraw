export declare function dxfImportTransaction(signal?: AbortSignal): Readonly<{
    source: "adapter:dxf-ascii";
    signal: AbortSignal | undefined;
}>;
export declare function isDxfImport(options: object): options is {
    signal: AbortSignal | undefined;
};
export declare function yieldImportTask(): Promise<void>;
