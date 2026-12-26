type Point = readonly [bigint, bigint];
/** Check straight-line interpolation on one common integer grid.
 * The caller has already validated the source embedding. Only a proof
 * on the entire closed time interval returns undefined. */
export declare function checkRoundingTopology(source: readonly Point[], target: readonly Point[], edges: readonly {
    from: number;
    to: number;
}[]): string | undefined;
export {};
