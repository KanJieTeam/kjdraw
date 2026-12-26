// Generated from dyadic-ratio.ts by scripts/build-typescript.mjs. Do not edit directly.
const abs = (x)=>x < 0n ? -x : x;
const exponentView = new DataView(new ArrayBuffer(8));
const chunkLimit = 1n << 1023n;
function bitLength(x) {
    let bits = 0;
    while(x >= chunkLimit){
        x >>= 1023n;
        bits += 1023;
    }
    exponentView.setFloat64(0, Number(x));
    const e = (exponentView.getUint32(0) >>> 20) - 1023;
    return bits + e + (x >> BigInt(e) ? 1 : 0);
}
export function roundedRatio(n, d, scale, dBits = bitLength(d), delta = 0n) {
    if (!n) return delta ? NaN : 0;
    const negative = n < 0n;
    let magnitude = negative ? -n : n;
    if (delta && negative !== delta < 0n) {
        magnitude -= abs(delta);
        if (magnitude <= 0n) return NaN;
    }
    let exponent = bitLength(magnitude) - dBits;
    if (magnitude << BigInt(-exponent) < d) exponent--;
    const unit = Math.max(-1074, scale + exponent - 52);
    const shift = scale - unit;
    const top = shift > 0 ? magnitude << BigInt(shift) : magnitude;
    const bottom = shift < 0 ? d << BigInt(-shift) : d;
    const quotient = top / bottom;
    const twiceRemainder = top - quotient * bottom << 1n;
    const up = twiceRemainder > bottom || twiceRemainder === bottom && quotient & 1n;
    if (delta) {
        const twiceWidth = abs(delta) << BigInt(1 + Math.max(0, shift));
        if (twiceRemainder + twiceWidth >= (up ? 3n * bottom : bottom)) return NaN;
    }
    const rounded = Number(up ? quotient + 1n : quotient) * 2 ** unit;
    return negative ? -rounded : rounded;
}
const min = (a, b)=>a < b ? a : b;
const square = (x)=>x * x;
export function floorRoot(n) {
    if (n < 2n) return n;
    let root = 1n << BigInt(Math.ceil(bitLength(n) / 2));
    for(;;){
        const step = root - n / root + 1n >> 1n;
        if (step <= 0n) return root;
        root -= step;
    }
}
function extendRoot(n, prefix, bits) {
    while(bits){
        const k = min(bits, BigInt(bitLength(prefix)));
        bits -= k;
        const head = n >> 2n * bits;
        const seed = prefix << k;
        const next = seed + head / seed >> 1n;
        prefix = square(next) > head ? next - 1n : next;
    }
    return prefix;
}
const largeDiscriminant = 1n << 512n;
export function quadraticRounder(discriminant, denominator) {
    const dBits = bitLength(denominator);
    let drop = discriminant >= largeDiscriminant ? BigInt(Math.ceil(bitLength(discriminant) / 2) - 96) : 0n;
    let extra = 0n;
    let lower = floorRoot(discriminant >> 2n * drop);
    let exact = square(lower) << 2n * drop === discriminant;
    return (a, b, scale)=>{
        if (!b || !discriminant) return roundedRatio(a, denominator, scale, dBits);
        for(;;){
            const numerator = (a << extra) + (b * lower << drop);
            const delta = exact ? 0n : b << drop;
            const rounded = roundedRatio(numerator, denominator, scale - Number(extra), dBits, delta);
            if (!Number.isNaN(rounded)) return rounded;
            const bits = drop || extra || 64n;
            if (drop) drop = 0n;
            else extra += bits;
            lower = extendRoot(discriminant << 2n * extra, lower, bits);
            exact = !extra && square(lower) === discriminant;
        }
    };
}
