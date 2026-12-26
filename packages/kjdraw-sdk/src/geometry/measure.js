// Generated from measure.ts by scripts/build-typescript.mjs. Do not edit directly.
import { bulgedArea } from './bulged-area.js';
import { dyadic } from './primitive-input.js';
import { roundedRatio } from './dyadic-ratio.js';
import { KJValidationError } from '../errors.js';
import { invokeGeometryBackend } from './backend.js';
import { ellipseArcLength2, ellipseRadii, splineLength2 } from './curves.js';
import { arcRadians, sourceArcDegrees } from './arc-angle-units.js';
import { arcMeasurements, bulgedLength, circleMeasure, directedArc } from './arc-measure.js';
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
    const fields = arcMeasurements(resolvedStart, resolvedEnd, resolvedBulge);
    const segmentArea = resolvedBulge === 0 || fields.chord === 0 ? 0 : bulgedArea([
        resolvedStart,
        resolvedEnd
    ], [
        resolvedBulge,
        0
    ]);
    return {
        ...fields,
        segmentArea
    };
}
function polylineLengthReference2(vertices, { closed = false } = {}) {
    if (!Array.isArray(vertices) || vertices.length < 2) return 0;
    let length = 0;
    const count = closed ? vertices.length : vertices.length - 1;
    for(let index = 0; index < count; index += 1){
        const current = vertices[index];
        const next = vertices[(index + 1) % vertices.length];
        length += distance2(vertexPoint(current), vertexPoint(next));
    }
    return length;
}
export function polylineLength2(vertices, { closed = false } = {}) {
    if (!Array.isArray(vertices) || vertices.length < 2) return 0;
    if (vertices.some((vertex)=>vertexBulge(vertex) !== 0)) {
        return bulgedLength(vertices.map(vertexPoint), vertices.map(vertexBulge), closed);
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
    if (!vertices.some((vertex)=>vertexBulge(vertex) !== 0)) {
        return invokeGeometryBackend('polylineArea2', [
            points
        ], ()=>polygonArea(points));
    }
    return bulgedArea(points, vertices.map(vertexBulge));
}
function measureArc(payload, source, radius) {
    const start = Number(payload.startAngle ?? 0), end = Number(payload.endAngle ?? 0);
    const original = sourceArcDegrees(source, start, end);
    function degree(name, radians) {
        if (source?.format === 'DXF') return original[name];
        if (!Object.hasOwn(payload, name)) return undefined;
        const d = payload[name];
        if (typeof d !== 'number' || !Number.isFinite(d) || arcRadians(d) !== radians) {
            throw new KJValidationError('ARC degrees disagree with SDK radians');
        }
        return d;
    }
    return directedArc(start, end, !!payload.clockwise, radius, degree('startAngleDegrees', start), degree('endAngleDegrees', end));
}
export function arcSweep(payload) {
    if (payload.fullCircle) return payload.clockwise ? -Math.PI * 2 : Math.PI * 2;
    return measureArc(payload, payload.source);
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
                value: circleMeasure(Number(payload.radius), false),
                approximate: false
            };
        case 'ARC':
            return {
                value: payload.fullCircle ? circleMeasure(Number(payload.radius), false) : measureArc(payload, object?.source, Number(payload.radius)),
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
                value: circleMeasure(Number(payload.radius), true),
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
