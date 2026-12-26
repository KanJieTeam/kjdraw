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
function coefficient(b, unit, quarterPi) {
    const [m, e] = dyadic(b);
    const n = m << BigInt(Math.max(0, e)), d = 1n << BigInt(Math.max(0, -e));
    if (b <= 0.5) {
        const [lo, hi] = series(n, d, unit, true);
        return [
            m * lo,
            m * hi,
            e
        ];
    }
    const [p, q] = quarterPi();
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
export function bulgedArea(points, bulges) {
    let grid = 0;
    const coordinates = points.map(([x, y])=>{
        const [a, i] = dyadic(x), [b, j] = dyadic(y);
        grid = Math.min(grid, i, j);
        return [
            a,
            i,
            b,
            j
        ];
    });
    const scaled = coordinates.map(([x, i, y, j])=>[
            x << BigInt(i - grid),
            y << BigInt(j - grid)
        ]);
    const weights = new Map();
    let twice = 0n;
    for(let i = 0; i < scaled.length; i++){
        const [x, y] = scaled[i], [u, v] = scaled[(i + 1) % scaled.length];
        twice += x * v - y * u;
        const b = bulges[i], key = Math.abs(b);
        if (!Number.isFinite(b)) throw new KJValidationError('Expected a finite arc bulge');
        if (!b) continue;
        const chord2 = (x - u) ** 2n + (y - v) ** 2n;
        weights.set(key, (weights.get(key) ?? 0n) + (b < 0 ? -chord2 : chord2));
    }
    for(let bits = 96; bits <= 6144; bits *= 2){
        const unit = 1n << BigInt(bits);
        let pi;
        function quarterPi() {
            if (!pi) {
                const [a, b] = series(1n, 5n, unit, false);
                const [c, d] = series(1n, 239n, unit, false);
                pi = [
                    4n * a - d,
                    4n * b - c
                ];
            }
            return pi;
        }
        let low = twice * (unit >> 1n), high = low, floor = 0;
        for (const [b, w] of weights){
            if (!w) continue;
            const [lo, hi, exponent] = coefficient(b, unit, quarterPi);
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
