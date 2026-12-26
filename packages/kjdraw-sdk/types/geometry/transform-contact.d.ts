type Entity = {
    source?: unknown;
    type: string;
    handle: string;
    ownerId: string | null;
    payload: Readonly<Record<string, unknown>>;
};
export declare function checkCircleTransforms(results: readonly Entity[], original: (index: number) => Entity, matrix: readonly unknown[]): void;
export {};
