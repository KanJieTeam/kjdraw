// Generated from dimension-drive.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
function reject(message) {
    throw new KJValidationError('Dimension drive: ' + message);
}
function point(value) {
    if (!Array.isArray(value) || value.length < 2 || !Number.isFinite(value[0]) || !Number.isFinite(value[1]) || (value[2] ?? 0) !== 0) reject('expected planar geometry');
    return [
        value[0],
        value[1]
    ];
}
const diff = (a, b)=>[
        a[0] - b[0],
        a[1] - b[1]
    ];
const dot = (a, b)=>a[0] * b[0] + a[1] * b[1];
const length = (p)=>Math.hypot(...p);
function direction(p) {
    const l = length(p);
    if (!Number.isFinite(l) || l <= 1e-9) reject('degenerate direction');
    return [
        p[0] / l,
        p[1] / l
    ];
}
const normal = (a)=>[
        -a[1],
        a[0]
    ];
function checkDistance(a, b, scale = b) {
    const tolerance = Math.min(1e-8, Math.abs(scale) * 1e-8);
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > tolerance) reject('initial geometry does not satisfy requested constraint');
}
export function dimensionDriveDefinition(document, options) {
    const source = document.getObject(options.driverId);
    if (!source || source.erased || source.kind !== 'entity' || ![
        'LINE',
        'CIRCLE'
    ].includes(source.type)) reject('pick a line or circle');
    const line = source.type === 'LINE';
    const start = point(line ? source.payload.start : source.payload.center);
    const axis = line ? diff(point(source.payload.end), start) : null;
    const size = axis ? length(axis) : Number(source.payload.radius);
    const name = options.name ?? (line ? 'length' : 'radius');
    const min = options.min ?? 1e-6, max = options.max ?? 1e9;
    if (![
        size,
        min,
        max
    ].every(Number.isFinite) || min <= 0 || size < min || size > max || min >= max) reject('invalid driving dimension or bounds');
    const bindings = [];
    const bind = (entityId, path, coefficient, constant)=>{
        bindings.push({
            entityId,
            path,
            expression: {
                constant,
                terms: [
                    {
                        parameter: name,
                        coefficient
                    }
                ]
            }
        });
    };
    const anchored = (id, path, vector, origin)=>{
        bind(id, path + '.0', vector[0], origin[0]);
        bind(id, path + '.1', vector[1], origin[1]);
    };
    const bindXY = (id, path, vector, at)=>{
        bind(id, path + '.0', vector[0], at[0] - vector[0] * size);
        bind(id, path + '.1', vector[1], at[1] - vector[1] * size);
    };
    if (axis) anchored(source.id, 'end', direction(axis), start);
    else bind(source.id, 'radius', 1, 0);
    const seen = new Set([
        source.id
    ]);
    for (const { id, relationship } of options.dependents ?? []){
        if (seen.has(id) || seen.size >= 64) reject('duplicate or excessive targets');
        seen.add(id);
        const item = document.getObject(id);
        if (!item || item.erased || item.kind !== 'entity') reject('missing follower');
        const p = item.payload;
        if (axis && item.type === 'LINE' && (relationship === 'parallel' || relationship === 'perpendicular')) {
            const delta = diff(point(p.end), point(p.start));
            const u = direction(axis);
            const basis = relationship === 'parallel' ? u : normal(u);
            if (Math.abs(dot(direction(delta), normal(basis))) > 1e-10) reject('line directions conflict');
            const ratio = dot(delta, basis) / size;
            anchored(id, 'end', [
                ratio * basis[0],
                ratio * basis[1]
            ], point(p.start));
        } else if (axis && item.type === 'DIMENSION' && relationship === 'alignedDimension') {
            const pts = p.definitionPoints;
            if (!Array.isArray(pts) || p.dimensionType !== 'ALIGNED') reject('expected aligned dimension');
            checkDistance(length(diff(point(pts[1]), start)), 0, size);
            checkDistance(length(diff(point(pts[2]), point(source.payload.end))), 0, size);
            anchored(id, 'definitionPoints.2', direction(axis), start);
        } else if (!axis && item.type === 'CIRCLE' && relationship === 'concentric') {
            checkDistance(length(diff(point(p.center), start)), 0, size);
            bind(id, 'radius', 1, Number(p.radius) - size);
        } else if (!axis && item.type === 'CIRCLE' && relationship === 'externalTangent') {
            const delta = diff(point(p.center), start);
            checkDistance(length(delta), size + Number(p.radius), Math.min(size, Number(p.radius)));
            bindXY(id, 'center', direction(delta), point(p.center));
        } else if (!axis && item.type === 'LINE' && relationship === 'lineTangent') {
            const first = point(p.start), last = point(p.end);
            const u = direction(diff(last, first)), n = normal(u);
            const distance = dot(diff(first, start), n);
            checkDistance(Math.abs(distance), size);
            if (dot(diff(start, first), u) < 0 || dot(diff(start, last), u) > 0) reject('tangent point outside the segment');
            const vector = [
                Math.sign(distance) * n[0],
                Math.sign(distance) * n[1]
            ];
            bindXY(id, 'start', vector, first);
            bindXY(id, 'end', vector, last);
        } else reject('unsupported driver and follower pair');
    }
    return {
        parameters: [
            {
                name,
                value: size,
                min,
                max
            }
        ],
        derived: [],
        requirements: [],
        bindings
    };
}
