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
    return adaptiveHalfAngleInterval(num, den, bits);
}
export function adaptiveHalfAngleInterval(num, den, bits) {
    if (typeof num !== 'bigint' || typeof den !== 'bigint' || den <= 0n || num < 0n || num > den) throw new RangeError('Expected a rational number in [0, 1] with positive denominator');
    if (!Number.isInteger(bits) || bits < 1 || bits > 24576) throw new RangeError('Expected 1 to 24576 fractional bits');
    return witnessHalfAngleInterval(num, den, bits);
}
export function witnessHalfAngleInterval(num, den, bits) {
    if (typeof num !== 'bigint' || typeof den !== 'bigint' || den <= 0n || num < 0n || num > den) throw new RangeError('Expected a rational number in [0, 1] with positive denominator');
    if (!Number.isInteger(bits) || bits < 1 || bits > 49152) throw new RangeError('Expected 1 to 49152 fractional bits');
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
function splitAtan(q, work, S) {
    const square = q * q;
    function block(i, j) {
        if (j === i + 1) {
            const p = BigInt(2 * i + 1), d = (p + 2n) * square;
            return [
                -p,
                d,
                d
            ];
        }
        const m = Math.floor((i + j) / 2);
        const [p, d, t] = block(i, m), [a, b, c] = block(m, j);
        return [
            p * a,
            d * b,
            t * b + p * c
        ];
    }
    const [, d, t] = block(0, Math.ceil(work / (q === 5n ? 4 : 14)));
    const floor = S * t / (d * q);
    return {
        lo: floor - 1n,
        hi: floor + 2n
    };
}
let lastContactPi;
export function contactHalfAngleInterval(num, den, bits) {
    if (typeof num !== 'bigint' || typeof den !== 'bigint' || den <= 0n || num < 0n || num > den) throw new RangeError('Expected a rational number in [0, 1] with positive denominator');
    if (!Number.isInteger(bits) || bits <= 49152 || bits > 393216) throw new RangeError('Expected 49153 to 393216 contact bits');
    if (!num) return {
        lo: 0n,
        hi: 0n
    };
    const D = 1n << BigInt(bits);
    if (num === den) return {
        lo: D,
        hi: D
    };
    const k = Math.ceil(Math.sqrt(bits)), work = bits + 3 * k + 128;
    const shift = BigInt(work), S = 1n << shift;
    if (lastContactPi?.work !== work) {
        const a = splitAtan(5n, work, S), b = splitAtan(239n, work, S);
        lastContactPi = {
            work,
            pi: {
                lo: 4n * a.lo - b.hi,
                hi: 4n * a.hi - b.lo
            }
        };
    }
    const { pi } = lastContactPi, d = den << BigInt(k);
    const x = {
        lo: pi.lo * num / d,
        hi: ceil(pi.hi * num, d)
    };
    const up = (p)=>p + S - 1n >> shift;
    const square = {
        lo: x.lo * x.lo >> shift,
        hi: up(x.hi * x.hi)
    };
    const sin = series(x, 1n, square, shift);
    const cos = series({
        lo: S,
        hi: S
    }, 0n, square, shift);
    let sl = sin.lo < 0n ? 0n : sin.lo, sh = sin.hi, cl = cos.lo, ch = cos.hi > S ? S : cos.hi;
    for(let i = 0; i < k; i++){
        if (cl <= 0n) throw new RangeError('Cosine lower bound is not positive');
        sl = 2n * sl * cl >> shift;
        sh = up(2n * sh * ch);
        cl = (2n * cl * cl >> shift) - S;
        ch = up(2n * ch * ch) - S;
        if (sh > S) sh = S;
    }
    if (cl <= 0n) throw new RangeError('Cosine lower bound is not positive');
    const lo = sl * D / ch, hi = sh >= cl ? D : ceil(sh * D, cl);
    if (hi < lo || hi - lo > 4n) throw new RangeError('Angular enclosure exceeded its width budget');
    return {
        lo,
        hi
    };
}
