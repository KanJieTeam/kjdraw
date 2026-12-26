// Generated from bulged-area.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
import { dyadic } from './primitive-input.js';
import { roundedRatio } from './dyadic-ratio.js';
function series(n, d, unit, area) {
    const num = n * n, den = d * d;
    let power = area ? unit : unit * n / d;
    let sum = 0n, error = 2n;
    for(let j = 1n; power; j += 2n){
        const divisor = area ? (2n - j) * j * (j + 2n) : j;
        const term = power / divisor;
        sum += j % 4n === 1n ? term : -term;
        error += 3n;
        power = power * num / den;
    }
    return [
        sum - error,
        sum + error
    ];
}
const filterUnit = 1n << 84n;
const anchors = [];
const coefficients = [];
export function areaAnchor(k) {
    const cached = anchors[k];
    if (cached) return cached;
    const unit = 1n << 128n;
    if (!coefficients.length) {
        coefficients.push(unit / 3n, unit / 15n);
        for(let n = 1; n < 96; n++){
            const m = BigInt(2 * n + 4);
            coefficients.push(coefficients[n] * m / (m + 1n));
        }
    }
    const a = Array(14).fill(0n), j = BigInt(k);
    for(let n = 96; n >= 0; n--){
        for(let i = 13; i > 0; i--)a[i] = a[i - 1] + (j * a[i] >> 6n);
        a[0] = coefficients[n] + (j * a[0] >> 6n);
    }
    const translated = a.map((value)=>value >> 44n);
    anchors[k] = translated;
    return translated;
}
function filter(u, v) {
    const t = filterUnit * u / (u + v);
    if (!t) return filterUnit / 3n;
    const k = t + (1n << 77n) >> 78n;
    const z = t - (k << 78n);
    const a = areaAnchor(Number(k));
    let value = a[13];
    for(let i = 12; i >= 0; i--)value = a[i] + (value * z >> 84n);
    return value;
}
export function areaCoefficient(b, unit) {
    const [m, e] = dyadic(b);
    const n = m << BigInt(Math.max(0, e)), d = 1n << BigInt(Math.max(0, -e));
    if (unit === filterUnit && b <= 1) {
        const h = filter(n * n, d * d);
        return [
            m * (h - 7n),
            m * (h + 7n),
            e
        ];
    }
    if (b <= 0.5) {
        const [lo, hi] = series(n, d, unit, true);
        return [
            m * lo,
            m * hi,
            e
        ];
    }
    const [p, q] = quarterPi(unit);
    if (unit === filterUnit) {
        const u = n * n, v = d * d;
        const h = filter(v, u), sum = u + v;
        const circle = sum * sum, den = 4n * u * v, adjust = 4n * n * v * d;
        return [
            (p * circle - adjust * (h + 7n)) / den,
            (q * circle - adjust * (h - 7n) + den - 1n) / den,
            0
        ];
    }
    let low, high;
    if (b >= 2) {
        const [lo, hi] = series(d, n, unit, false);
        low = 2n * p - hi;
        high = 2n * q - lo;
    } else {
        const [lo, hi] = series(n >= d ? n - d : d - n, n + d, unit, false);
        low = p + (n >= d ? lo : -hi);
        high = q + (n >= d ? hi : -lo);
    }
    const u = n * n, v = d * d;
    const factor = (u + v) ** 2n, sub = n * d * (v - u) * unit, den = 8n * u * v;
    return [
        (factor * low - sub) / den,
        (factor * high - sub + den - 1n) / den,
        0
    ];
}
export const precisionBits = [
    84,
    96,
    192,
    384,
    768,
    1536,
    3072,
    6144
];
const piBounds = new Map();
export function quarterPi(unit) {
    const cached = piBounds.get(unit);
    if (cached) return cached;
    const [a, b] = series(1n, 5n, unit, false);
    const [c, d] = series(1n, 239n, unit, false);
    const pi = [
        4n * a - d,
        4n * b - c
    ];
    piBounds.set(unit, pi);
    return pi;
}
export function bulgedArea(points, bulges) {
    let grid = 0;
    for (const [x, y] of points){
        if (!Number.isInteger(x)) grid = Math.min(grid, dyadic(x)[1]);
        if (!Number.isInteger(y)) grid = Math.min(grid, dyadic(y)[1]);
    }
    function scale(value) {
        if (!grid) return BigInt(value);
        const [m, e] = dyadic(value);
        return m << BigInt(e - grid);
    }
    const weights = new Map();
    let twice = 0n;
    let x = scale(points[0][0]), y = scale(points[0][1]);
    for(let i = 0; i < points.length; i++){
        const point = points[(i + 1) % points.length];
        const u = scale(point[0]), v = scale(point[1]);
        twice += x * v - y * u;
        const b = bulges[i];
        if (!Number.isFinite(b)) throw new KJValidationError('Expected a finite arc bulge');
        if (b) {
            const dx = u - x, dy = v - y;
            const chord2 = dx * dx + dy * dy, key = Math.abs(b);
            weights.set(key, (weights.get(key) ?? 0n) + (b < 0 ? -chord2 : chord2));
        }
        x = u;
        y = v;
    }
    for (const bits of precisionBits){
        const unit = 1n << BigInt(bits);
        let low = twice * (unit >> 1n), high = low, floor = 0;
        for (const [b, w] of weights){
            if (!w) continue;
            const [lo, hi, exponent] = areaCoefficient(b, unit);
            if (exponent < floor) {
                low <<= BigInt(floor - exponent);
                high <<= BigInt(floor - exponent);
                floor = exponent;
            }
            const weight = w << BigInt(exponent - floor);
            low += weight * (weight < 0 ? hi : lo);
            high += weight * (weight < 0 ? lo : hi);
        }
        const scale = 2 * grid + floor - bits;
        const lower = roundedRatio(low, 1n, scale), upper = roundedRatio(high, 1n, scale);
        if (Object.is(lower, upper)) {
            if (!Number.isFinite(lower)) throw new KJValidationError('Signed area exceeds binary64 range');
            return lower;
        }
    }
    throw new KJValidationError('Cannot certify the rounded arc area within the precision budget');
}
