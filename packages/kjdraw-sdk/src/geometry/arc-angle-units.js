// Generated from arc-angle-units.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
export function arcRadians(degrees) {
    const scaled = degrees * Math.PI;
    return Number.isFinite(scaled) ? scaled / 180 : degrees % 360 * Math.PI / 180;
}
export function sourceArcDegrees(source, start, end) {
    const s = source;
    const pair = s?.format === 'DXF' ? s.arcDegrees : undefined;
    if (!Array.isArray(pair) || pair.length !== 2) return {};
    const [a, b] = pair;
    return {
        ...Number.isFinite(a) && arcRadians(a) === start ? {
            startAngleDegrees: a
        } : {},
        ...Number.isFinite(b) && arcRadians(b) === end ? {
            endAngleDegrees: b
        } : {}
    };
}
export function resolveArcDegrees(source, payload, start, end) {
    const result = sourceArcDegrees(source, start, end);
    for (const key of [
        'startAngleDegrees',
        'endAngleDegrees'
    ]){
        if (!Object.hasOwn(payload, key)) continue;
        const d = payload[key];
        const radians = key === 'startAngleDegrees' ? start : end;
        if (typeof d !== 'number' || !Number.isFinite(d) || arcRadians(d) !== radians) {
            throw new KJValidationError('ARC degrees disagree with SDK radians');
        }
        result[key] = d;
    }
    return result;
}
const oddFactor = Math.PI / 5 * 2 ** 48;
const bits = new DataView(new ArrayBuffer(8));
export function exactDegrees(radians) {
    bits.setFloat64(0, radians);
    const hi = bits.getUint32(0) & 0x7fffffff;
    const m = ((hi & 0xfffff) + (hi < 0x100000 ? 0 : 0x100000)) * 2 ** 32 + bits.getUint32(4);
    if (m % oddFactor !== 0) return undefined;
    const degrees = radians / (Math.PI / 5) * 36;
    return Number.isFinite(degrees) ? degrees : radians % (2 * Math.PI) / (Math.PI / 5) * 36;
}
export function arcDegrees(radians) {
    const exact = exactDegrees(radians);
    if (exact !== undefined) return exact;
    const angle = radians * 180 / Math.PI;
    if (!Number.isFinite(angle)) return radians % (2 * Math.PI) * 180 / Math.PI;
    const decoded = arcRadians(angle);
    if (decoded === radians) return angle;
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, angle);
    const step = decoded < radians === angle > 0 ? 1n : -1n;
    view.setBigUint64(0, view.getBigUint64(0) + step);
    const adjacent = view.getFloat64(0);
    return arcRadians(adjacent) === radians ? adjacent : angle;
}
