export type RankTest = (n: bigint, d: bigint) => boolean;
export type RankClause = readonly (readonly [number, 'le' | 'ge', RankTest])[];
type Input = {
    D: bigint;
    rows: readonly {
        lo: RankTest;
        hi: RankTest;
    }[];
    chains: readonly (readonly number[])[];
    clauses: readonly RankClause[];
};
type Site = readonly [bigint, bigint];
export declare function solveContactRanks(input: Input): readonly Site[] | undefined;
export {};
