// Generated from arc-transform.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
import { arcRadians, exactDegrees, resolveArcDegrees, sourceArcDegrees } from './arc-angle-units.js';
import { directedArc } from './arc-measure.js';
function axisSign(matrix) {
    const scale = Number(matrix[0]);
    if (Number(matrix[1]) !== 0 || Number(matrix[2]) !== 0 || scale <= 0) return 0;
    return Number(matrix[3]) === scale ? 1 : Number(matrix[3]) === -scale ? -1 : 0;
}
export function withArcTips(entity, inPlace) {
    const p = entity.payload;
    if (entity.type !== 'ARC' || !entity.source || inPlace && axisSign(inPlace) === 1) return p;
    return {
        ...sourceArcDegrees(entity.source, Number(p.startAngle), Number(p.endAngle)),
        ...p
    };
}
export function retireArcTips(previous, updated) {
    for (const key of [
        'startAngle',
        'endAngle'
    ]){
        const field = key + 'Degrees', prior = previous[field];
        if (typeof prior === 'number' && updated[field] === prior && arcRadians(prior) === previous[key] && updated[key] !== previous[key]) delete updated[field];
    }
}
function centered(x, period) {
    const r = x % period;
    return r >= period / 2 ? r - period : r < -period / 2 ? r + period : r;
}
function quadrantTip(matrix, d) {
    const [a, b, c, e] = matrix.map(Number);
    let offset, sign;
    if (b === 0 && c === 0 && a !== 0 && Math.abs(a) === Math.abs(e)) {
        offset = a < 0 ? 180 : 0;
        sign = a === e ? 1 : -1;
    } else if (a === 0 && e === 0 && b !== 0 && Math.abs(b) === Math.abs(c)) {
        offset = b > 0 ? 90 : -90;
        sign = b === c ? -1 : 1;
    } else return undefined;
    const x = sign * d;
    if (x + offset >= 180) offset -= 360;
    else if (x + offset < -180) offset += 360;
    const sum = x + offset;
    const z = sum - x;
    return x - (sum - z) + (offset - z) === 0 ? sum : undefined;
}
export function transformArcTips(p, result, matrix, transformAngle) {
    const sign = axisSign(matrix);
    const a = Number(p.startAngle), b = Number(p.endAngle);
    const degrees = resolveArcDegrees(undefined, p, a, b);
    if (sign) {
        result.startAngle = sign * a;
        result.endAngle = sign * b;
        if (degrees.startAngleDegrees !== undefined) result.startAngleDegrees = sign * degrees.startAngleDegrees;
        if (degrees.endAngleDegrees !== undefined) result.endAngleDegrees = sign * degrees.endAngleDegrees;
        return result;
    }
    function tip(angle, original) {
        const exact = original ?? exactDegrees(angle);
        const phase = exact === undefined ? undefined : centered(exact, 360);
        const d = phase === undefined ? undefined : quadrantTip(matrix, phase);
        const radians = phase === undefined ? centered(angle, 2 * Math.PI) : arcRadians(phase);
        return {
            degrees: d,
            angle: d === undefined ? transformAngle(matrix, radians) : arcRadians(d)
        };
    }
    const start = tip(a, degrees.startAngleDegrees), end = tip(b, degrees.endAngleDegrees);
    if (a === b && (start.degrees === undefined || end.degrees === undefined) && degrees.startAngleDegrees !== degrees.endAngleDegrees) {
        throw new KJValidationError('ARC transform would collapse distinct endpoints');
    }
    result.startAngle = start.angle;
    result.endAngle = end.angle;
    if (start.degrees !== undefined) result.startAngleDegrees = start.degrees;
    else delete result.startAngleDegrees;
    if (end.degrees !== undefined) result.endAngleDegrees = end.degrees;
    else delete result.endAngleDegrees;
    const scale = 2 ** 64;
    const before = directedArc(a, b, !!p.clockwise, scale, degrees.startAngleDegrees, degrees.endAngleDegrees);
    const after = directedArc(start.angle, end.angle, !!result.clockwise, scale, start.degrees, end.degrees);
    if (before === 0 !== (after === 0)) {
        throw new KJValidationError('ARC transform would collapse distinct endpoints or split a coincident pair');
    }
    if (Math.abs(before - after) > scale * Math.PI) {
        throw new KJValidationError('ARC transform would switch the sweep by more than half a turn');
    }
    return result;
}
