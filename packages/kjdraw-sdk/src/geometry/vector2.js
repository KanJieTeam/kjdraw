// Generated from vector2.ts by scripts/build-typescript.mjs. Do not edit directly.
import { quadraticRounder, roundedRatio } from './dyadic-ratio.js';
import { exactGrid, primitiveTolerance } from './primitive-input.js';
import { KJValidationError } from '../errors.js';
import { DEFAULT_TOLERANCE } from './tolerance.js';
export function vec2(value, label = 'point') {
    const record = value !== null && typeof value === 'object' ? value : null;
    const x = Array.isArray(value) ? value[0] : record?.x;
    const y = Array.isArray(value) ? value[1] : record?.y;
    const result = [
        Number(x),
        Number(y)
    ];
    if (!result.every(Number.isFinite)) {
        throw new KJValidationError(`${label} must contain finite x/y coordinates`, {
            value
        });
    }
    return result;
}
export function add2(a, b) {
    const left = vec2(a);
    const right = vec2(b);
    return [
        left[0] + right[0],
        left[1] + right[1]
    ];
}
export function subtract2(a, b) {
    const left = vec2(a);
    const right = vec2(b);
    return [
        left[0] - right[0],
        left[1] - right[1]
    ];
}
export function multiply2(a, scalar) {
    const vector = vec2(a);
    const factor = Number(scalar);
    return [
        vector[0] * factor,
        vector[1] * factor
    ];
}
export function dot2(a, b) {
    const left = vec2(a);
    const right = vec2(b);
    return left[0] * right[0] + left[1] * right[1];
}
export function cross2(a, b) {
    const left = vec2(a);
    const right = vec2(b);
    return left[0] * right[1] - left[1] * right[0];
}
export const lengthSquared2 = (value)=>dot2(value, value);
export const length2 = (value)=>{
    const [x, y] = vec2(value);
    return Math.hypot(x, y);
};
export const distanceSquared2 = (a, b)=>lengthSquared2(subtract2(a, b));
export function distance2(a, b) {
    const [x, y] = subtract2(a, b);
    const squared = x * x + y * y;
    return Number.isFinite(squared) && squared >= 2 ** -1022 ? Math.sqrt(squared) : Math.hypot(x, y);
}
export const perpendicular2 = (value)=>{
    const vector = vec2(value);
    return [
        -vector[1],
        vector[0]
    ];
};
export const midpoint2 = (a, b)=>{
    const [x, y] = vec2(a), [u, v] = vec2(b);
    const sx = x + u, sy = y + v;
    return [
        Number.isFinite(sx) ? sx / 2 : x / 2 + u / 2,
        Number.isFinite(sy) ? sy / 2 : y / 2 + v / 2
    ];
};
export function normalize2(value, tolerance = DEFAULT_TOLERANCE) {
    const vector = vec2(value, 'vector');
    const magnitude = length2(vector);
    if (tolerance.zero(magnitude)) throw new KJValidationError('Cannot normalize a zero-length vector');
    return [
        vector[0] / magnitude,
        vector[1] / magnitude
    ];
}
export function angle2(value) {
    const vector = vec2(value, 'vector');
    return Math.atan2(vector[1], vector[0]);
}
export function signedAngle2(from, to) {
    const normalizedFrom = normalize2(from);
    const normalizedTo = normalize2(to);
    return Math.atan2(cross2(normalizedFrom, normalizedTo), dot2(normalizedFrom, normalizedTo));
}
export function lerp2(a, b, t) {
    const start = vec2(a);
    const end = vec2(b);
    const parameter = Number(t);
    return [
        start[0] + (end[0] - start[0]) * parameter,
        start[1] + (end[1] - start[1]) * parameter
    ];
}
export function equal2(a, b, tolerance = DEFAULT_TOLERANCE) {
    const left = vec2(a);
    const right = vec2(b);
    return distance2(left, right) <= tolerance.distanceFor(...left, ...right);
}
export function projectParameter2(point, origin, direction, tolerance = DEFAULT_TOLERANCE) {
    const resolvedPoint = vec2(point);
    const resolvedOrigin = vec2(origin);
    const resolvedDirection = vec2(direction, 'direction');
    const { grid, margin, one } = exactGrid(primitiveTolerance(tolerance), ...resolvedPoint, ...resolvedOrigin, ...resolvedDirection);
    const [px, py, x, y, dx, dy] = grid;
    const denominator = dx * dx + dy * dy;
    if (denominator <= margin * one) throw new KJValidationError('Projection direction cannot be zero');
    const value = roundedRatio((px - x) * dx + (py - y) * dy, denominator, 0);
    if (!Number.isFinite(value)) throw new KJValidationError('Projection parameter exceeds binary64 range');
    return value;
}
export function closestPointOnSegment2(point, start, end, tolerance = DEFAULT_TOLERANCE) {
    const resolvedStart = vec2(start);
    const resolvedEnd = vec2(end);
    const p = vec2(point);
    const { grid, margin, one, scale } = exactGrid(primitiveTolerance(tolerance), ...p, ...resolvedStart, ...resolvedEnd);
    const [px, py, x, y, u, v] = grid;
    const dx = u - x, dy = v - y;
    const d = dx * dx + dy * dy;
    const n = (px - x) * dx + (py - y) * dy;
    if (d <= margin * one || n <= 0n || n >= d) {
        const endWins = d > margin * one && n >= d;
        const rx = px - (endWins ? u : x), ry = py - (endWins ? v : y);
        const distance = quadraticRounder(rx * rx + ry * ry, 1n)(0n, 1n, scale);
        return {
            point: endWins ? resolvedEnd : resolvedStart,
            parameter: endWins ? 1 : 0,
            distance
        };
    }
    const cx = x * d + n * dx, cy = y * d + n * dy;
    const cross = dx * (py - y) - dy * (px - x);
    const distance = quadraticRounder(d, d)(0n, cross < 0n ? -cross : cross, scale);
    return {
        point: [
            roundedRatio(cx, d, scale),
            roundedRatio(cy, d, scale)
        ],
        parameter: roundedRatio(n, d, 0),
        distance
    };
}
