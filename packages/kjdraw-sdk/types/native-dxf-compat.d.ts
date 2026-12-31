interface Range {
    start: number;
    end: number;
}
interface Tag {
    code: number;
    value: string;
}
/** UTF-16 source offsets exclude the SECTION, section name and ENDSEC tags. */
export interface NativeDxfObjects extends Range {
    maxHandle: bigint;
    /** Optional, deliberately partial clipping projection. Never rewrite OBJECTS from this list. */
    tags: Tag[];
}
export interface NativeDxfObjectOptions {
    reserveHandles?: boolean;
    projection?: boolean;
    signal?: AbortSignal;
}
/** Locate a raw OBJECTS body for lossless removal and reinsertion, including an empty placeholder. */
export declare function locateNativeDxfObjects(source: string, options?: NativeDxfObjectOptions): Promise<NativeDxfObjects | null>;
export interface NativeMultiLeaderErasePlan {
    readonly ranges: readonly Readonly<Range>[];
}
/** Return only proven standalone model-space multileaders. Malformed streams offer no editing targets. */
export declare function nativeMultiLeaderErasePlans(source: string): Map<string, NativeMultiLeaderErasePlan>;
/** Recheck the exact input and all requested handles before cutting any source spans. */
export declare function eraseNativeMultiLeaders(source: string, ids: Iterable<string>): string;
export {};
