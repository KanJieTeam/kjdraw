// Generated from measure.ts by scripts/build-typescript.mjs. Do not edit directly.
import { dyadic } from './primitive-input.js';
import { roundedRatio } from './dyadic-ratio.js';
import { KJValidationError } from '../errors.js';
import { invokeGeometryBackend } from './backend.js';
import { ellipseArcLength2, ellipseRadii, splineLength2 } from './curves.js';
import { normalizeAngle } from './tolerance.js';
import { distance2, vec2 } from './vector2.js';
function vertexPoint(vertex) {
    if (Array.isArray(vertex)) return vec2(vertex, 'polyline vertex');
    return vec2(vertex.point, 'polyline vertex');
}
function vertexBulge(vertex) {
    return Array.isArray(vertex) ? 0 : Number(vertex.bulge ?? 0);
}
function polylineVertices(value) {
    return Array.isArray(value) ? value : [];
}
export function bulgeSegmentMetrics(start, end, bulge = 0) {
    const resolvedStart = vec2(start);
    const resolvedEnd = vec2(end);
    const resolvedBulge = Number(bulge);
    const chord = distance2(resolvedStart, resolvedEnd);
    if (!Number.isFinite(resolvedBulge) || Math.abs(resolvedBulge) < 1e-15 || chord === 0) {
        return {
            chord,
            radius: Infinity,
            sweep: 0,
            length: chord,
            segmentArea: 0
        };
    }
    const sweep = 4 * Math.atan(resolvedBulge);
    const radius = chord * (1 + resolvedBulge * resolvedBulge) / (4 * Math.abs(resolvedBulge));
    return {
        chord,
        radius,
        sweep,
        length: Math.abs(sweep) * radius,
        segmentArea: 0.5 * radius * radius * (sweep - Math.sin(sweep))
    };
}
function polylineLengthReference2(vertices, { closed = false } = {}) {
    if (!Array.isArray(vertices) || vertices.length < 2) return 0;
    let length = 0;
    const count = closed ? vertices.length : vertices.length - 1;
    for(let index = 0; index < count; index += 1){
        const current = vertices[index];
        const next = vertices[(index + 1) % vertices.length];
        length += bulgeSegmentMetrics(vertexPoint(current), vertexPoint(next), vertexBulge(current)).length;
    }
    return length;
}
export function polylineLength2(vertices, { closed = false } = {}) {
    if (!Array.isArray(vertices) || vertices.length < 2) return 0;
    if (vertices.some((vertex)=>Math.abs(vertexBulge(vertex)) >= 1e-15)) {
        return polylineLengthReference2(vertices, {
            closed
        });
    }
    const points = vertices.map(vertexPoint);
    return invokeGeometryBackend('polylineLength2', [
        points,
        {
            closed
        }
    ], ()=>polylineLengthReference2(vertices, {
            closed
        }));
}
function exactPolygonArea(points) {
    let sum = 0n, scale = 0;
    function add(product, exponent) {
        if (!product) return;
        if (!sum) scale = exponent;
        if (exponent < scale) {
            sum <<= BigInt(scale - exponent);
            scale = exponent;
        }
        sum += product << BigInt(exponent - scale);
    }
    const last = points[points.length - 1];
    let [x, ex] = dyadic(last[0]), [y, ey] = dyadic(last[1]);
    for (const point of points){
        const [u, eu] = dyadic(point[0]), [v, ev] = dyadic(point[1]);
        add(x * v, ex + ev);
        add(-y * u, ey + eu);
        x = u;
        y = v;
        ex = eu;
        ey = ev;
    }
    const area = roundedRatio(sum, 1n, scale - 1);
    if (!Number.isFinite(area)) throw new KJValidationError('Signed area exceeds binary64 range');
    return area;
}
function polygonArea(points) {
    if (points.length < 3) return 0;
    const [x, y] = points[0];
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return exactPolygonArea(points);
    let dx = 0, dy = 0, sum = 0;
    for(let i = 1; i < points.length; i++){
        const [u, v] = points[i];
        const a = u - x, b = v - y;
        const left = dx * b, right = dy * a;
        const term = left - right;
        sum += term;
        if (!Number.isSafeInteger(u) || !Number.isSafeInteger(v) || !Number.isSafeInteger(a) || !Number.isSafeInteger(b) || !Number.isSafeInteger(left) || !Number.isSafeInteger(right) || !Number.isSafeInteger(term) || !Number.isSafeInteger(sum)) return exactPolygonArea(points);
        dx = a;
        dy = b;
    }
    return sum / 2;
}
export function polylineArea2(vertices) {
    if (!Array.isArray(vertices) || vertices.length < 2) return 0;
    const points = vertices.map(vertexPoint);
    if (!vertices.some((vertex)=>Math.abs(vertexBulge(vertex)) >= 1e-15)) {
        return invokeGeometryBackend('polylineArea2', [
            points
        ], ()=>polygonArea(points));
    }
    let area = polygonArea(points);
    for(let i = 0; i < vertices.length; i++){
        const bulge = vertexBulge(vertices[i]);
        if (Math.abs(bulge) >= 1e-15) {
            area += bulgeSegmentMetrics(points[i], points[(i + 1) % points.length], bulge).segmentArea;
        }
    }
    return area;
}
export function arcSweep(payload) {
    const start = Number(payload.startAngle ?? 0);
    const end = Number(payload.endAngle ?? 0);
    let sweep = normalizeAngle(end - start);
    if (payload.clockwise && sweep > 0) sweep -= Math.PI * 2;
    if (!payload.clockwise && sweep < 0) sweep += Math.PI * 2;
    if (payload.fullCircle) sweep = payload.clockwise ? -Math.PI * 2 : Math.PI * 2;
    return sweep;
}
export function entityLength2(object) {
    const type = String(object?.type ?? '').toUpperCase();
    const payload = object?.payload ?? object ?? {};
    switch(type){
        case 'LINE':
            return {
                value: distance2(payload.start, payload.end),
                approximate: false
            };
        case 'RAY':
        case 'XLINE':
            return {
                value: Infinity,
                approximate: false
            };
        case 'CIRCLE':
            return {
                value: Math.PI * 2 * Number(payload.radius),
                approximate: false
            };
        case 'ARC':
            return {
                value: Math.abs(arcSweep(payload)) * Number(payload.radius),
                approximate: false
            };
        case 'LWPOLYLINE':
        case 'POLYLINE':
            return {
                value: polylineLength2(polylineVertices(payload.vertices ?? payload.points), {
                    closed: Boolean(payload.closed)
                }),
                approximate: false
            };
        case 'SOLID':
        case 'TRACE':
            return {
                value: polylineLength2(polylineVertices(payload.vertices), {
                    closed: true
                }),
                approximate: false
            };
        case 'SPLINE':
            return {
                value: splineLength2(payload),
                approximate: true,
                algorithm: 'adaptive-rational-bspline'
            };
        case 'ELLIPSE':
            return {
                value: ellipseArcLength2(payload),
                approximate: true,
                algorithm: 'adaptive-quadrature'
            };
        default:
            throw new KJValidationError(`Length is not defined for ${type || 'unknown entity'}`);
    }
}
export function entityArea2(object) {
    const type = String(object?.type ?? '').toUpperCase();
    const payload = object?.payload ?? object ?? {};
    switch(type){
        case 'CIRCLE':
            return {
                value: Math.PI * Number(payload.radius) ** 2,
                signed: false,
                approximate: false
            };
        case 'ELLIPSE':
            {
                const { major, minor } = ellipseRadii(payload);
                const start = Number(payload.startParameter ?? 0);
                const end = Number(payload.endParameter ?? Math.PI * 2);
                if (Math.abs(Math.abs(end - start) - Math.PI * 2) > 1e-10) {
                    throw new KJValidationError('Area requires a complete ellipse');
                }
                return {
                    value: Math.PI * major * minor,
                    signed: false,
                    approximate: false
                };
            }
        case 'LWPOLYLINE':
        case 'POLYLINE':
            {
                if (!payload.closed) throw new KJValidationError('Area requires a closed polyline');
                const value = polylineArea2(polylineVertices(payload.vertices ?? payload.points));
                return {
                    value,
                    signed: true,
                    approximate: false
                };
            }
        case 'SOLID':
        case 'TRACE':
            return {
                value: polylineArea2(polylineVertices(payload.vertices)),
                signed: true,
                approximate: false
            };
        default:
            throw new KJValidationError(`Area is not defined for ${type || 'unknown entity'}`);
    }
}
