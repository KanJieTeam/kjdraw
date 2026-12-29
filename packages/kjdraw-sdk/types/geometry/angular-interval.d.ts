/** Enclose 2^bits tan(pi num / (4 den)) for 0 <= num <= den, den > 0.
 * Width is at most four output units. No floating-point trigonometry. */
export declare function halfAngleInterval(num: bigint, den: bigint, bits: number): {
    lo: bigint;
    hi: bigint;
};
/** Extended grid for network endpoint isolation. The upper bound keeps
 * projected coordinates within the decimal graph replay budget. */
export declare function adaptiveHalfAngleInterval(num: bigint, den: bigint, bits: number): {
    lo: bigint;
    hi: bigint;
};
/** Internal comparison grid only. Never emit its doubled scale as a proxy. */
export declare function witnessHalfAngleInterval(num: bigint, den: bigint, bits: number): {
    lo: bigint;
    hi: bigint;
};
/** Internal contact comparison only. Never use this scale in the graph. */
export declare function contactHalfAngleInterval(num: bigint, den: bigint, bits: number): {
    lo: bigint;
    hi: bigint;
};
