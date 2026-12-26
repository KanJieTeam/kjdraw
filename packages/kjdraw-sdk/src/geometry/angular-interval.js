// Generated from angular-interval.ts by scripts/build-typescript.mjs. Do not edit directly.
const quarterPi = new Map();
function ceil(n, d) {
    return (n + d - 1n) / d;
}
function reciprocalAtan(q, S) {
    let lo = 0n, hi = 0n, power = q;
    for(let j = 1n;; j += 2n){
        const term = S / (j * power);
        if ((j & 2n) === 0n) {
            lo += term;
            hi += term + 1n;
        } else {
            lo -= term + 1n;
            hi -= term;
        }
        if (!term) return {
            lo,
            hi
        };
        power *= q * q;
    }
}
function piOverFour(bits, S) {
    const cached = quarterPi.get(bits);
    if (cached) return cached;
    const a = reciprocalAtan(5n, S), b = reciprocalAtan(239n, S);
    const result = {
        lo: 4n * a.lo - b.hi,
        hi: 4n * a.hi - b.lo
    };
    quarterPi.set(bits, result);
    return result;
}
function series(first, degree, square, shift) {
    let { lo, hi } = first;
    let a = lo, b = hi, subtract = true;
    for(let j = degree + 1n;; j += 2n){
        const d = j * (j + 1n);
        a = (a * square.lo >> shift) / d;
        const p = b * square.hi;
        b = p ? 1n + (p - 1n >> shift) / d : 0n;
        if (b <= 1n) return subtract ? {
            lo: lo - b,
            hi
        } : {
            lo,
            hi: hi + b
        };
        if (subtract) {
            lo -= b;
            hi -= a;
        } else {
            lo += a;
            hi += b;
        }
        subtract = !subtract;
    }
}
export function halfAngleInterval(num, den, bits) {
    if (typeof num !== 'bigint' || typeof den !== 'bigint' || den <= 0n || num < 0n || num > den) throw new RangeError('Expected a rational number in [0, 1] with positive denominator');
    if (!Number.isInteger(bits) || bits < 1 || bits > 6144) throw new RangeError('Expected 1 to 6144 fractional bits');
    if (num === 0n) return {
        lo: 0n,
        hi: 0n
    };
    const scale = 1n << BigInt(bits);
    if (num === den) return {
        lo: scale,
        hi: scale
    };
    let bucket = 96;
    while(bucket < bits)bucket *= 2;
    const work = bucket + 64, shift = BigInt(work), S = 1n << shift;
    const pi = piOverFour(work, S);
    const x = {
        lo: pi.lo * num / den,
        hi: ceil(pi.hi * num, den)
    };
    const square = {
        lo: x.lo * x.lo / S,
        hi: ceil(x.hi * x.hi, S)
    };
    const sin = series(x, 1n, square, shift);
    const cos = series({
        lo: S,
        hi: S
    }, 0n, square, shift);
    if (cos.lo <= 0n) throw new RangeError('Cosine lower bound is not positive');
    const lo = sin.lo <= 0n ? 0n : sin.lo * scale / cos.hi;
    const hi = sin.hi >= cos.lo ? scale : ceil(sin.hi * scale, cos.lo);
    if (hi < lo || hi - lo > 4n) throw new RangeError('Angular enclosure exceeded its width budget');
    return {
        lo,
        hi
    };
}
