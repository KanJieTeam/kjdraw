// Generated from mirror.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
import { roundedRatio } from './dyadic-ratio.js';
import { dyadic, exactGrid } from './primitive-input.js';
import { DEFAULT_TOLERANCE } from './tolerance.js';
import { vec2 } from './vector2.js';
function reflection(matrix, project) {
    if (!Number.isFinite(matrix[4]) || !Number.isFinite(matrix[5])) {
        throw new KJValidationError('Mirror translation exceeds binary64 range', {
            status: 'refused',
            code: 'precision_exhausted'
        });
    }
    function place(source, result) {
        const refused = ()=>({
                status: 'refused',
                code: 'precision_exhausted',
                handles: [
                    source.handle
                ]
            });
        function point(key) {
            const out = result[key];
            if (project) {
                const [x, y] = project(...vec2(source.payload[key]));
                out[0] = x;
                out[1] = y;
            }
            if (!Number.isFinite(out[0]) || !Number.isFinite(out[1])) {
                throw new KJValidationError('Mirror point exceeds binary64 range', refused());
            }
            return out;
        }
        if (source.type === 'LINE') {
            const a = point('start'), b = point('end');
            if (a[0] === b[0] && a[1] === b[1] && (a[2] ?? 0) === (b[2] ?? 0)) {
                const p = vec2(source.payload.start), q = vec2(source.payload.end);
                if (p[0] !== q[0] || p[1] !== q[1]) {
                    throw new KJValidationError('Mirror would collapse distinct LINE endpoints', refused());
                }
            }
        } else if (source.type === 'CIRCLE' || source.type === 'ARC') {
            point('center');
            result.radius = source.payload.radius;
        }
    }
    return {
        matrix,
        place
    };
}
export function lineReflection(start, end) {
    const p = vec2(start, 'mirror line start'), q = vec2(end, 'mirror line end');
    const threshold = DEFAULT_TOLERANCE.distanceFor(1);
    if (p[1] === q[1] && Math.abs(q[0] - p[0]) > threshold) return reflection([
        1,
        0,
        0,
        -1,
        0,
        2 * p[1] || 0
    ]);
    if (p[0] === q[0] && Math.abs(q[1] - p[1]) > threshold) return reflection([
        -1,
        0,
        0,
        1,
        2 * p[0] || 0,
        0
    ]);
    const { grid: [x, y, u, v], scale, margin } = exactGrid(DEFAULT_TOLERANCE, ...p, ...q);
    const nx = v - y, ny = x - u;
    const xx = nx * nx, yy = ny * ny, denominator = xx + yy;
    if (denominator <= margin * margin) throw new KJValidationError('Cannot normalize a zero-length vector');
    const h = nx * x + ny * y;
    const A = yy - xx, B = -2n * nx * ny, E = 2n * nx * h, F = 2n * ny * h;
    const a = roundedRatio(A, denominator, 0), b = roundedRatio(B, denominator, 0);
    const matrix = [
        a,
        b,
        b,
        A === 0n ? 0 : -a,
        roundedRatio(E, denominator, scale),
        roundedRatio(F, denominator, scale)
    ];
    return reflection(matrix, (px, py)=>{
        const [mx, ex] = dyadic(px), [my, ey] = dyadic(py);
        const unit = Math.min(scale, ex, ey), shift = BigInt(scale - unit);
        const X = mx << BigInt(ex - unit), Y = my << BigInt(ey - unit);
        return [
            roundedRatio(A * X + B * Y + (E << shift), denominator, unit),
            roundedRatio(B * X - A * Y + (F << shift), denominator, unit)
        ];
    });
}
