/** Enclose 2^bits tan(pi num / (4 den)) for 0 <= num <= den, den > 0.
 * Width is at most four output units. No floating-point trigonometry. */
export declare function halfAngleInterval(num: bigint, den: bigint, bits: number): {
    lo: bigint;
    hi: bigint;
};
