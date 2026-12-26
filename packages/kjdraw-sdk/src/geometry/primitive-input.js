// Generated from primitive-input.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
import { DEFAULT_TOLERANCE, KJTolerance } from './tolerance.js';
export function primitiveTolerance(value) {
    if (value == null || value === DEFAULT_TOLERANCE) return DEFAULT_TOLERANCE;
    return new KJTolerance(value);
}
export function primitivePoint(value, label = 'point') {
    const p = value;
    const x = Array.isArray(value) ? value[0] : p?.x;
    const y = Array.isArray(value) ? value[1] : p?.y;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
        throw new KJValidationError(`${label} must contain finite x/y coordinates`);
    }
    return [
        x,
        y
    ];
}
const binary64 = new DataView(new ArrayBuffer(8));
export function dyadic(value) {
    if (Number.isSafeInteger(value)) return [
        BigInt(value),
        0
    ];
    if (!Number.isFinite(value)) throw new KJValidationError('Expected a finite binary64 value');
    binary64.setFloat64(0, Math.abs(value));
    const top = binary64.getUint32(0), low = binary64.getUint32(4);
    const exponent = top >>> 20;
    const high = top & 0xfffff | (exponent ? 0x100000 : 0);
    const zeros = low ? 31 - Math.clz32(low & -low) : 63 - Math.clz32(high & -high);
    const mantissa = BigInt(high * 2 ** 32 + low) >> BigInt(zeros);
    return [
        value < 0 ? -mantissa : mantissa,
        (exponent || 1) - 1075 + zeros
    ];
}
export function exactGrid(tolerance, ...values) {
    const parts = values.map(dyadic);
    const floor = dyadic(Math.max(tolerance.absolute, tolerance.relative));
    const ratio = dyadic(tolerance.relative);
    const scale = Math.min(0, floor[1], ratio[1], ...parts.map(([, e])=>e));
    const lift = ([m, e])=>m << BigInt(e - scale);
    const one = 1n << BigInt(-scale);
    const margin = lift(floor), relative = lift(ratio);
    const grid = parts.map(lift);
    const zeroDet = (det, lengthProductSquared)=>(det < 0n ? -det : det) <= margin * one || (det * one) ** 2n <= relative ** 2n * lengthProductSquared;
    return {
        grid,
        scale,
        one,
        margin,
        relative,
        zeroDet
    };
}
export function exactOrientation(a, b, c, tolerance) {
    const { grid, zeroDet } = exactGrid(tolerance, ...a, ...b, ...c);
    const [ax, ay, bx, by, cx, cy] = grid;
    const abx = bx - ax, aby = by - ay, acx = cx - ax, acy = cy - ay;
    const det = abx * acy - aby * acx;
    const product = (abx * abx + aby * aby) * (acx * acx + acy * acy);
    return zeroDet(det, product) ? 0 : det > 0n ? 1 : -1;
}
