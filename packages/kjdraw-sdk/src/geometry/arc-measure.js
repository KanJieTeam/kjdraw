// Generated from arc-measure.ts by scripts/build-typescript.mjs. Do not edit directly.
import { filteredLength } from './length-filter.js';
import { KJValidationError } from '../errors.js';
import { areaCoefficient, precisionBits, quarterPi } from './bulged-area.js';
import { floorRoot, quadraticRounder, roundedRatio } from './dyadic-ratio.js';
import { dyadic } from './primitive-input.js';
export function directedArc(start, end, clockwise, radius, startDegrees, endDegrees) {
    const [t, e] = dyadic(2 * Math.PI);
    const den = startDegrees === undefined && endDegrees === undefined ? 1n : 360n;
    function endpoint(radians, degrees) {
        const [m, k] = dyadic(degrees ?? radians);
        return degrees === undefined ? [
            m * den,
            k
        ] : [
            m * t,
            k + e
        ];
    }
    const [a, i] = endpoint(start, startDegrees), [b, j] = endpoint(end, endDegrees);
    const grid = Math.min(i, j, e);
    const turn = t * den << BigInt(e - grid);
    let delta = ((b << BigInt(j - grid)) - (a << BigInt(i - grid))) % turn;
    if (clockwise && delta > 0n) delta -= turn;
    if (!clockwise && delta < 0n) delta += turn;
    if (radius === undefined) return roundedRatio(delta, den, grid);
    const [m, k] = dyadic(radius);
    return roundedRatio((delta < 0n ? -delta : delta) * m, den, grid + k);
}
export function circleMeasure(radius, area) {
    const [m, e] = dyadic(radius);
    const factor = area ? m * m : m;
    const scale = area ? 2 * e + 2 : e + 3;
    for (const bits of precisionBits){
        const [lo, hi] = quarterPi(1n << BigInt(bits));
        const value = roundedRatio(lo * factor, 1n, scale - bits);
        if (value === roundedRatio(hi * factor, 1n, scale - bits)) return value;
    }
    throw new KJValidationError('Cannot certify the rounded circle measurement');
}
export function arcMeasurements(start, end, bulge) {
    if (!Number.isFinite(bulge)) throw new KJValidationError('Expected a finite arc bulge');
    const [x, i] = dyadic(start[0]), [y, j] = dyadic(start[1]);
    const [u, k] = dyadic(end[0]), [v, l] = dyadic(end[1]);
    const grid = Math.min(i, j, k, l);
    const dx = (u << BigInt(k - grid)) - (x << BigInt(i - grid));
    const dy = (v << BigInt(l - grid)) - (y << BigInt(j - grid));
    const square = dx * dx + dy * dy;
    if (!bulge || !square) {
        const chord = quadraticRounder(square, 1n)(0n, 1n, grid);
        return {
            chord,
            radius: Infinity,
            sweep: 0,
            length: chord
        };
    }
    const b = Math.abs(bulge);
    const [m, e] = dyadic(b);
    const n = m << BigInt(Math.max(0, e)), d = 1n << BigInt(Math.max(0, -e));
    const sum = n * n + d * d, diff = d * d - n * n, four = 4n * n * d;
    const round = quadraticRounder(square, four);
    const chord = round(0n, four, grid), radius = round(0n, sum, grid);
    for (const bits of precisionBits){
        const [a, z, scale] = areaCoefficient(b, 1n << BigInt(bits));
        const shift = bits - scale;
        const offset = diff << BigInt(shift);
        const lo = offset + 2n * four * a, hi = offset + 2n * four * z;
        const lengthRound = quadraticRounder(square, sum);
        const length = lengthRound(0n, lo, grid - shift);
        if (length !== lengthRound(0n, hi, grid - shift)) continue;
        const sweep = roundedRatio(four * lo, sum * sum, -shift);
        if (sweep !== roundedRatio(four * hi, sum * sum, -shift)) continue;
        return {
            chord,
            radius,
            sweep: bulge < 0 ? -sweep : sweep,
            length
        };
    }
    throw new KJValidationError('Cannot certify the rounded arc measurements');
}
export function bulgedLength(points, bulges, closed) {
    if (!bulges || points.length >= 64) {
        const fast = filteredLength(points, bulges, closed);
        if (fast !== undefined) return fast;
    }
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
    const count = closed ? points.length : points.length - 1;
    for (const bits of precisionBits){
        const unit = 1n << BigInt(bits);
        let x = scale(points[0][0]), y = scale(points[0][1]);
        let low = 0n, high = 0n;
        let previousSquare = 0n, lower = 0n, upper = 0n;
        let previousBulge = 0, lo = unit, hi = unit;
        for(let i = 0; i < count; i++){
            const point = points[(i + 1) % points.length];
            const u = scale(point[0]), v = scale(point[1]);
            const dx = x - u, dy = y - v, square = dx * dx + dy * dy;
            x = u;
            y = v;
            const b = bulges ? Math.abs(bulges[i]) : 0;
            if (!Number.isFinite(b)) throw new KJValidationError('Expected a finite arc bulge');
            if (!square) continue;
            if (square !== previousSquare) {
                previousSquare = square;
                const target = square << BigInt(2 * bits);
                lower = floorRoot(target);
                upper = lower * lower === target ? lower : lower + 1n;
            }
            if (!b) {
                low += lower * unit;
                high += upper * unit;
                continue;
            }
            if (b !== previousBulge) {
                previousBulge = b;
                const [m, e] = dyadic(b);
                const n = m << BigInt(Math.max(0, e)), d = 1n << BigInt(Math.max(0, -e));
                const [a, z, shift] = areaCoefficient(b, unit);
                const offset = d * d - n * n << BigInt(bits - shift);
                const factor = 8n * n * d, den = d * d + n * n << BigInt(-shift);
                lo = (offset + factor * a) / den;
                hi = (offset + factor * z + den - 1n) / den;
            }
            low += lower * lo;
            high += upper * hi;
        }
        const result = roundedRatio(low, 1n, grid - 2 * bits);
        if (result === roundedRatio(high, 1n, grid - 2 * bits)) return result;
    }
    throw new KJValidationError('Cannot certify the rounded polyline length');
}
