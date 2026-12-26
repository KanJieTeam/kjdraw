// Generated from arc-transform.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
import { arcRadians, resolveArcDegrees, sourceArcDegrees } from './arc-angle-units.js';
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
    result.startAngle = transformAngle(matrix, a);
    result.endAngle = transformAngle(matrix, b);
    delete result.startAngleDegrees;
    delete result.endAngleDegrees;
    const scale = 2 ** 64;
    const before = directedArc(a, b, !!p.clockwise, scale, degrees.startAngleDegrees, degrees.endAngleDegrees);
    const after = directedArc(Number(result.startAngle), Number(result.endAngle), !!result.clockwise, scale);
    if (before === 0 !== (after === 0)) {
        throw new KJValidationError('ARC transform would collapse distinct endpoints or split a coincident pair');
    }
    if (Math.abs(before - after) > scale * Math.PI) {
        throw new KJValidationError('ARC transform would switch the sweep by more than half a turn');
    }
    return result;
}
