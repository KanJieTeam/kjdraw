// Generated from snapping.ts by scripts/build-typescript.mjs. Do not edit directly.
import { takeSnapScene } from './snap-scene.js';
import { yieldImportTask } from './import-scheduler.js';
import { KJValidationError } from './errors.js';
import { add2, arcSweep, closestPointOnCircle2, closestPointOnSegment2, distance2, intersectCircleCircle2, intersectLineCircle2, intersectLineLine2, lengthSquared2, lerp2, midpoint2, multiply2, perpendicular2, projectParameter2, subtract2, vec2 } from './geometry/index.js';
import { normalizeSplineDefinition } from './geometry/curves.js';
export const KJ_SNAP_MODES = Object.freeze([
    'endpoint',
    'midpoint',
    'center',
    'quadrant',
    'insertion',
    'node',
    'nearest',
    'intersection',
    'perpendicular',
    'tangent'
]);
export const KJ_DEFAULT_SNAP_MODES = Object.freeze([
    'endpoint',
    'midpoint',
    'center',
    'quadrant',
    'intersection',
    'perpendicular',
    'tangent',
    'nearest'
]);
export const KJ_DEFAULT_SNAP_APERTURE = 10;
export function getDocumentSnapSettings(document) {
    if (!document?.snapshot) throw new KJValidationError('Snap settings require a KJDocument');
    const variables = document.header.systemVariables;
    const configuredModes = variables.OSMODE;
    if (configuredModes !== undefined && !Array.isArray(configuredModes)) throw new KJValidationError('OSMODE must be an array of snap modes');
    const rawModes = configuredModes === undefined ? KJ_DEFAULT_SNAP_MODES : configuredModes;
    const modes = [
        ...new Set(rawModes.map((value)=>String(value).toLowerCase()))
    ];
    for (const mode of modes)if (!KJ_SNAP_MODES.includes(mode)) throw new KJValidationError(`Unsupported snap mode: ${mode}`);
    const aperture = Number(variables.APERTURE ?? KJ_DEFAULT_SNAP_APERTURE);
    if (!(aperture > 0) || !Number.isFinite(aperture)) throw new KJValidationError('APERTURE must be a positive finite number');
    return Object.freeze({
        modes: Object.freeze(modes),
        aperture
    });
}
const TURN = Math.PI * 2;
const MAX_SNAP_SPLINE_DEGREE = 64;
const MAX_SPLINE_INTERSECTION_DEGREE = 16;
const MAX_SNAP_SPLINE_CONTROLS = 4096;
const MAX_SNAP_SPLINE_SPANS = 4096;
const MAX_SPLINE_INTERSECTION_WORK = 131072;
const point3 = (point)=>{
    const record = point;
    const value = Array.isArray(point) ? point : [
        record.x,
        record.y,
        record.z ?? 0
    ];
    return [
        Number(value[0]),
        Number(value[1]),
        Number(value[2] ?? 0)
    ];
};
const pointAt = (center, radius, angle)=>{
    const value = point3(center);
    return [
        value[0] + radius * Math.cos(angle),
        value[1] + radius * Math.sin(angle),
        value[2]
    ];
};
function ellipsePointAt(payload, parameter) {
    const center = point3(payload.center), major = point3(payload.majorAxis), ratio = Number(payload.ratio);
    if (![
        ...center,
        ...major,
        ratio,
        parameter
    ].every(Number.isFinite) || Math.hypot(major[0], major[1]) <= 1e-12 || ratio <= 0 || ratio > 1) throw new KJValidationError('ELLIPSE snap geometry is invalid');
    const x = Math.cos(parameter), y = Math.sin(parameter) * ratio;
    return [
        center[0] + major[0] * x - major[1] * y,
        center[1] + major[1] * x + major[0] * y,
        center[2]
    ];
}
function ellipseParameters(payload) {
    const start = Number(payload.startParameter ?? 0), end = Number(payload.endParameter ?? TURN), span = end - start;
    if (!Number.isFinite(start) || !Number.isFinite(end) || span <= 1e-12 || span > TURN + 1e-10) throw new KJValidationError('ELLIPSE snap parameters are invalid');
    return {
        start,
        span: Math.min(span, TURN),
        full: Math.abs(span - TURN) <= 1e-10
    };
}
function parameterOnEllipse(parameter, start, span, epsilon = 1e-10) {
    return positiveTurn(parameter - start) <= span + epsilon;
}
function nearestOnEllipse(cursor, payload) {
    const ellipse = ellipseParameters(payload), samples = Math.max(16, Math.ceil(32 * ellipse.span / TURN));
    const distanceAt = (offset)=>distance2(cursor, ellipsePointAt(payload, ellipse.start + offset));
    let bestIndex = 0, bestDistance = distanceAt(0);
    for(let index = 1; index <= samples; index += 1){
        const distance = distanceAt(ellipse.span * index / samples);
        if (distance < bestDistance) {
            bestDistance = distance;
            bestIndex = index;
        }
    }
    let lower = ellipse.span * Math.max(0, bestIndex - 1) / samples;
    let upper = ellipse.span * Math.min(samples, bestIndex + 1) / samples;
    const ratio = (Math.sqrt(5) - 1) / 2;
    let left = upper - (upper - lower) * ratio, right = lower + (upper - lower) * ratio;
    let leftDistance = distanceAt(left), rightDistance = distanceAt(right);
    for(let iteration = 0; iteration < 36; iteration += 1){
        if (leftDistance <= rightDistance) {
            upper = right;
            right = left;
            rightDistance = leftDistance;
            left = upper - (upper - lower) * ratio;
            leftDistance = distanceAt(left);
        } else {
            lower = left;
            left = right;
            leftDistance = rightDistance;
            right = lower + (upper - lower) * ratio;
            rightDistance = distanceAt(right);
        }
    }
    const candidates = [
        0,
        ellipse.span,
        (lower + upper) / 2
    ].map((offset)=>({
            offset,
            point: ellipsePointAt(payload, ellipse.start + offset),
            distance: distanceAt(offset)
        })).sort((a, b)=>a.distance - b.distance);
    const best = candidates[0];
    return {
        point: best.point,
        distance: best.distance,
        parameter: ellipse.start + best.offset
    };
}
function ellipseBoxDistance(cursor, payload) {
    const point = point3(cursor), center = point3(payload.center), major = point3(payload.majorAxis), ratio = Number(payload.ratio);
    const extentX = Math.hypot(major[0], major[1] * ratio), extentY = Math.hypot(major[1], major[0] * ratio);
    return Math.hypot(Math.max(0, Math.abs(point[0] - center[0]) - extentX), Math.max(0, Math.abs(point[1] - center[1]) - extentY));
}
function splineGeometry(payload) {
    const rawDegree = Number(payload.degree), controls = payload.controlPoints ?? [];
    if (!Number.isInteger(rawDegree) || rawDegree < 1 || rawDegree > MAX_SNAP_SPLINE_DEGREE) throw new KJValidationError(`SPLINE snap degree must be an integer from 1 to ${MAX_SNAP_SPLINE_DEGREE}`);
    if (!Array.isArray(controls) || controls.length < rawDegree + 1 || controls.length > MAX_SNAP_SPLINE_CONTROLS) throw new KJValidationError(`SPLINE snap requires degree + 1 to ${MAX_SNAP_SPLINE_CONTROLS} control points`);
    if (controls.some((point)=>point3(point).some((value)=>!Number.isFinite(value) || Math.abs(value) > 1e12))) throw new KJValidationError('SPLINE snap control points must be finite within ±1e12');
    const definition = normalizeSplineDefinition(payload);
    if (definition.knots.length > MAX_SNAP_SPLINE_CONTROLS + MAX_SNAP_SPLINE_DEGREE + 1) throw new KJValidationError('SPLINE snap knot vector exceeds its budget');
    const start = definition.knots[definition.degree], end = definition.knots[definition.controlPoints.length];
    const spans = definition.knots.slice(definition.degree, definition.controlPoints.length + 1).filter((value, index, values)=>index > 0 && value > values[index - 1]).length;
    if (spans < 1 || spans > MAX_SNAP_SPLINE_SPANS) throw new KJValidationError(`SPLINE snap requires 1–${MAX_SNAP_SPLINE_SPANS} nonempty knot spans`);
    const zDefinition = normalizeSplineDefinition({
        degree: definition.degree,
        knots: definition.knots,
        weights: definition.weights,
        controlPoints: controls.map((point)=>[
                point3(point)[2],
                0
            ])
    });
    return {
        definition,
        zDefinition,
        start,
        end
    };
}
function normalizedSplinePoint2(definition, parameter) {
    const { degree, controlPoints, knots, weights } = definition, n = controlPoints.length - 1;
    const start = knots[degree], end = knots[n + 1], resolved = Math.max(start, Math.min(end, parameter));
    if (!Number.isFinite(resolved)) throw new KJValidationError('SPLINE snap parameter must be finite');
    let span = n;
    if (resolved < end) {
        let lower = degree, upper = n + 1;
        while(upper - lower > 1){
            const middle = Math.floor((lower + upper) / 2);
            if (resolved < knots[middle]) upper = middle;
            else lower = middle;
        }
        span = lower;
    }
    const values = Array.from({
        length: degree + 1
    }, (_, index)=>{
        const controlIndex = span - degree + index, weight = weights[controlIndex] ?? 1, point = controlPoints[controlIndex];
        return [
            point[0] * weight,
            point[1] * weight,
            weight
        ];
    });
    for(let level = 1; level <= degree; level += 1)for(let index = degree; index >= level; index -= 1){
        const knotIndex = span - degree + index, denominator = knots[knotIndex + degree + 1 - level] - knots[knotIndex];
        const alpha = Math.abs(denominator) <= Number.EPSILON ? 0 : (resolved - knots[knotIndex]) / denominator;
        const previous = values[index - 1], current = values[index];
        values[index] = [
            previous[0] * (1 - alpha) + current[0] * alpha,
            previous[1] * (1 - alpha) + current[1] * alpha,
            previous[2] * (1 - alpha) + current[2] * alpha
        ];
    }
    const value = values[degree];
    if (!Number.isFinite(value[2]) || value[2] <= 0) throw new KJValidationError('SPLINE snap homogeneous weight is invalid');
    return [
        value[0] / value[2],
        value[1] / value[2]
    ];
}
function splinePointAt3(geometry, parameter) {
    const point = normalizedSplinePoint2(geometry.definition, parameter), z = normalizedSplinePoint2(geometry.zDefinition, parameter)[0];
    return [
        point[0],
        point[1],
        z
    ];
}
function nearestOnSpline(cursor, payload) {
    const geometry = splineGeometry(payload), knots = [
        ...new Set(geometry.definition.knots.filter((value)=>value >= geometry.start && value <= geometry.end))
    ];
    const distanceAt = (parameter)=>distance2(cursor, splinePointAt3(geometry, parameter));
    const candidates = [];
    const add = (parameter)=>{
        candidates.push({
            parameter,
            distance: distanceAt(parameter)
        });
    };
    for(let span = 1; span < knots.length; span += 1){
        const start = knots[span - 1], end = knots[span];
        if (!(end > start)) continue;
        const samples = 8, values = Array.from({
            length: samples + 1
        }, (_, index)=>{
            const parameter = start + (end - start) * index / samples;
            return {
                parameter,
                distance: distanceAt(parameter)
            };
        });
        add(start);
        add(end);
        for(let index = 0; index <= samples; index += 1){
            const current = values[index], previous = values[index - 1], next = values[index + 1];
            if (previous && current.distance > previous.distance || next && current.distance > next.distance) continue;
            let lower = values[Math.max(0, index - 1)].parameter, upper = values[Math.min(samples, index + 1)].parameter;
            const ratio = (Math.sqrt(5) - 1) / 2;
            let left = upper - (upper - lower) * ratio, right = lower + (upper - lower) * ratio;
            let leftDistance = distanceAt(left), rightDistance = distanceAt(right);
            for(let iteration = 0; iteration < 40; iteration += 1){
                if (leftDistance <= rightDistance) {
                    upper = right;
                    right = left;
                    rightDistance = leftDistance;
                    left = upper - (upper - lower) * ratio;
                    leftDistance = distanceAt(left);
                } else {
                    lower = left;
                    left = right;
                    leftDistance = rightDistance;
                    right = lower + (upper - lower) * ratio;
                    rightDistance = distanceAt(right);
                }
            }
            add((lower + upper) / 2);
        }
    }
    const best = candidates.sort((a, b)=>a.distance - b.distance)[0];
    if (!best) throw new KJValidationError('SPLINE snap domain is empty');
    return {
        point: splinePointAt3(geometry, best.parameter),
        distance: best.distance,
        parameter: best.parameter
    };
}
function splineBoxDistance(cursor, payload) {
    const point = point3(cursor), controls = (payload.controlPoints ?? []).map(point3);
    if (!controls.length) return Infinity;
    const minimumX = Math.min(...controls.map((value)=>value[0])), maximumX = Math.max(...controls.map((value)=>value[0]));
    const minimumY = Math.min(...controls.map((value)=>value[1])), maximumY = Math.max(...controls.map((value)=>value[1]));
    return Math.hypot(Math.max(0, minimumX - point[0], point[0] - maximumX), Math.max(0, minimumY - point[1], point[1] - maximumY));
}
function binomial(n, k) {
    k = Math.min(k, n - k);
    let result = 1;
    for(let index = 1; index <= k; index += 1)result = result * (n - k + index) / index;
    return result;
}
function bernsteinCoefficients(samples) {
    const degree = samples.length - 1;
    if (degree === 1) return [
        ...samples
    ];
    const matrix = samples.map((_, row)=>{
        const x = row / degree;
        return Array.from({
            length: degree + 1
        }, (_, column)=>binomial(degree, column) * x ** column * (1 - x) ** (degree - column));
    });
    const values = [
        ...samples
    ];
    for(let column = 0; column <= degree; column += 1){
        let pivot = column;
        for(let row = column + 1; row <= degree; row += 1)if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column])) pivot = row;
        if (Math.abs(matrix[pivot][column]) <= 1e-15) throw new KJValidationError('SPLINE intersection polynomial is numerically singular');
        [matrix[column], matrix[pivot]] = [
            matrix[pivot],
            matrix[column]
        ];
        [values[column], values[pivot]] = [
            values[pivot],
            values[column]
        ];
        const pivotRow = matrix[column], divisor = pivotRow[column];
        for(let index = column; index <= degree; index += 1)pivotRow[index] = pivotRow[index] / divisor;
        values[column] = values[column] / divisor;
        for(let row = 0; row <= degree; row += 1){
            if (row === column) continue;
            const factor = matrix[row][column];
            if (factor === 0) continue;
            const targetRow = matrix[row];
            for(let index = column; index <= degree; index += 1)targetRow[index] = targetRow[index] - factor * pivotRow[index];
            values[row] = values[row] - factor * values[column];
        }
    }
    return values;
}
function splitBezier(values) {
    const levels = [
        [
            ...values
        ]
    ];
    while(levels.at(-1).length > 1){
        const previous = levels.at(-1);
        levels.push(Array.from({
            length: previous.length - 1
        }, (_, index)=>(previous[index] + previous[index + 1]) / 2));
    }
    return [
        levels.map((level)=>level[0]),
        levels.map((level)=>level.at(-1)).reverse()
    ];
}
function bezierValue(values, parameter) {
    const work = [
        ...values
    ];
    for(let level = 1; level < values.length; level += 1)for(let index = 0; index < values.length - level; index += 1)work[index] = work[index] * (1 - parameter) + work[index + 1] * parameter;
    return work[0];
}
function splineSpanBernstein(definition, start, end) {
    const degree = definition.degree;
    return bernsteinCoefficients(Array.from({
        length: degree + 1
    }, (_, sample)=>normalizedSplinePoint2(definition, start + (end - start) * sample / degree)[0]));
}
function multiplyBernstein(first, second) {
    const leftDegree = first.length - 1, rightDegree = second.length - 1, degree = leftDegree + rightDegree;
    return Array.from({
        length: degree + 1
    }, (_, index)=>{
        let value = 0;
        for(let left = Math.max(0, index - rightDegree); left <= Math.min(leftDegree, index); left += 1){
            value += binomial(leftDegree, left) * binomial(rightDegree, index - left) / binomial(degree, index) * first[left] * second[index - left];
        }
        return value;
    });
}
function derivativeBernstein(values) {
    const degree = values.length - 1;
    return Array.from({
        length: degree
    }, (_, index)=>degree * (values[index + 1] - values[index]));
}
function isolateSplinePolynomial(coefficients, start, end, tolerance, budget, addRoot, addOverlap, depth = 0) {
    if (--budget.remaining < 0) throw new KJValidationError(`SPLINE intersection exceeds the ${MAX_SPLINE_INTERSECTION_WORK} interval work budget`);
    const minimum = Math.min(...coefficients), maximum = Math.max(...coefficients);
    if (minimum > tolerance || maximum < -tolerance) return;
    const firstZero = Math.abs(coefficients[0]) <= tolerance, lastZero = Math.abs(coefficients.at(-1)) <= tolerance;
    if (firstZero) addRoot(start);
    if (lastZero) addRoot(end);
    if (coefficients.every((value)=>Math.abs(value) <= tolerance)) {
        addOverlap(start, end);
        return;
    }
    if (minimum >= -tolerance || maximum <= tolerance) return;
    if (depth >= 52 || end - start <= 1e-13 * Math.max(1, Math.abs(start), Math.abs(end))) {
        addRoot((start + end) / 2);
        return;
    }
    const [left, right] = splitBezier(coefficients), middle = (start + end) / 2;
    isolateSplinePolynomial(left, start, middle, tolerance, budget, addRoot, addOverlap, depth + 1);
    isolateSplinePolynomial(right, middle, end, tolerance, budget, addRoot, addOverlap, depth + 1);
}
function splineLineIntersection(spline, line, budget) {
    const geometry = splineGeometry(spline.payload), lineStart = point3(line.start), lineEnd = point3(line.end);
    if (geometry.definition.degree > MAX_SPLINE_INTERSECTION_DEGREE) throw new KJValidationError(`SPLINE intersection degree must be an integer from 1 to ${MAX_SPLINE_INTERSECTION_DEGREE}`);
    const dx = lineEnd[0] - lineStart[0], dy = lineEnd[1] - lineStart[1], length = Math.hypot(dx, dy);
    if (!(length > 1e-12) || !Number.isFinite(length)) return {
        kind: 'none',
        points: []
    };
    const controls = spline.payload.controlPoints.map(point3), weights = geometry.definition.weights.length ? geometry.definition.weights : controls.map(()=>1);
    const largestWeight = Math.max(...weights);
    if (!Number.isFinite(largestWeight) || largestWeight <= 0) throw new KJValidationError('SPLINE intersection requires positive finite weights');
    if (Math.min(...weights) / largestWeight < 1e-12) throw new KJValidationError('SPLINE intersection weight ratio exceeds the 1e12 accuracy bound');
    const signed = (point)=>{
        const value = point3(point);
        return ((value[0] - lineStart[0]) * dy - (value[1] - lineStart[1]) * dx) / length;
    };
    const numerator = normalizeSplineDefinition({
        degree: geometry.definition.degree,
        knots: geometry.definition.knots,
        controlPoints: controls.map((point, index)=>[
                signed(point) * weights[index] / largestWeight,
                0
            ])
    });
    const coordinateScale = Math.max(1, length, ...controls.flatMap((point)=>[
            Math.abs(point[0] - lineStart[0]),
            Math.abs(point[1] - lineStart[1])
        ]));
    const absoluteScale = Math.max(1, ...controls.flatMap((point)=>[
            Math.abs(point[0]),
            Math.abs(point[1])
        ]), Math.abs(lineStart[0]), Math.abs(lineStart[1]));
    const distanceTolerance = Math.max(1e-9 * coordinateScale, Number.EPSILON * absoluteScale * 64);
    const coefficientTolerance = distanceTolerance * Math.max(1, ...weights.map((weight)=>weight / largestWeight));
    const lineParameter = (point)=>{
        const value = point3(point);
        return ((value[0] - lineStart[0]) * dx + (value[1] - lineStart[1]) * dy) / (length * length);
    };
    const accepted = (point)=>acceptsLineParameter(line, lineParameter(point), distanceTolerance / Math.max(1, length));
    const roots = [];
    let overlap = false;
    const addRoot = (parameter)=>{
        parameter = Math.max(geometry.start, Math.min(geometry.end, parameter));
        const point = splinePointAt3(geometry, parameter);
        if (Math.abs(signed(point)) > distanceTolerance * 4 || !accepted(point)) return;
        if (!roots.some((value)=>Math.abs(value - parameter) <= 1e-9 * Math.max(1, Math.abs(parameter), Math.abs(value)))) roots.push(parameter);
    };
    const addOverlap = (start, end)=>{
        const count = Math.max(3, (geometry.definition.degree + 1) * 2);
        const samples = Array.from({
            length: count
        }, (_, index)=>splinePointAt3(geometry, start + (end - start) * index / (count - 1)));
        if (samples.some(accepted)) overlap = true;
    };
    const knots = geometry.definition.knots, degree = geometry.definition.degree;
    for(let index = degree; index < geometry.definition.controlPoints.length; index += 1){
        const start = knots[index], end = knots[index + 1];
        if (!(end > start)) continue;
        const coefficients = splineSpanBernstein(numerator, start, end);
        for(let sample = 0; sample <= degree + 1; sample += 1){
            const local = (sample + .5) / (degree + 2), parameter = start + (end - start) * local;
            const exact = normalizedSplinePoint2(numerator, parameter)[0], reconstructed = bezierValue(coefficients, local);
            if (Math.abs(exact - reconstructed) > Math.max(coefficientTolerance * 8, Number.EPSILON * Math.max(1, Math.abs(exact)) * 2048)) throw new KJValidationError('SPLINE intersection polynomial did not meet its accuracy bound');
        }
        isolateSplinePolynomial(coefficients, start, end, coefficientTolerance, budget, addRoot, addOverlap);
    }
    if (overlap) return {
        kind: 'overlap',
        points: [],
        infinite: true
    };
    const points = roots.sort((a, b)=>a - b).map((parameter)=>splinePointAt3(geometry, parameter));
    return {
        kind: points.length ? 'point' : 'none',
        points
    };
}
function splineCircleIntersection(spline, circle, budget) {
    const geometry = splineGeometry(spline.payload);
    if (geometry.definition.degree > MAX_SPLINE_INTERSECTION_DEGREE) throw new KJValidationError(`SPLINE intersection degree must be an integer from 1 to ${MAX_SPLINE_INTERSECTION_DEGREE}`);
    const center = point3(circle.center), radius = Number(circle.radius), controls = spline.payload.controlPoints.map(point3);
    if (!Number.isFinite(radius) || radius <= 1e-12 || radius > 1e12) throw new KJValidationError('SPLINE circular intersection requires a bounded nondegenerate radius');
    const weights = geometry.definition.weights.length ? geometry.definition.weights : controls.map(()=>1), largestWeight = Math.max(...weights);
    if (!Number.isFinite(largestWeight) || largestWeight <= 0) throw new KJValidationError('SPLINE intersection requires positive finite weights');
    if (Math.min(...weights) / largestWeight < 1e-12) throw new KJValidationError('SPLINE intersection weight ratio exceeds the 1e12 accuracy bound');
    const weightValues = weights.map((weight)=>weight / largestWeight);
    const polynomial = (value)=>normalizeSplineDefinition({
            degree: geometry.definition.degree,
            knots: geometry.definition.knots,
            controlPoints: controls.map((point, index)=>[
                    value(point) * weightValues[index],
                    0
                ])
        });
    const xNumerator = polynomial((point)=>point[0] - center[0]), yNumerator = polynomial((point)=>point[1] - center[1]), denominator = polynomial(()=>1);
    const coordinateScale = Math.max(1, radius, ...controls.flatMap((point)=>[
            Math.abs(point[0] - center[0]),
            Math.abs(point[1] - center[1])
        ]));
    const absoluteScale = Math.max(1, Math.abs(center[0]), Math.abs(center[1]), ...controls.flatMap((point)=>[
            Math.abs(point[0]),
            Math.abs(point[1])
        ]));
    const distanceTolerance = Math.max(1e-9 * coordinateScale, Number.EPSILON * absoluteScale * 64);
    const roots = [];
    let overlap = false;
    const radialError = (point)=>{
        const value = point3(point);
        return Math.abs(Math.hypot(value[0] - center[0], value[1] - center[1]) - radius);
    };
    const accepted = (point)=>accepts(circle, point);
    const addRoot = (parameter)=>{
        parameter = Math.max(geometry.start, Math.min(geometry.end, parameter));
        const point = splinePointAt3(geometry, parameter);
        if (radialError(point) > distanceTolerance * 4 || !accepted(point)) return;
        if (!roots.some((value)=>Math.abs(value - parameter) <= 1e-9 * Math.max(1, Math.abs(parameter), Math.abs(value)))) roots.push(parameter);
    };
    const knots = geometry.definition.knots, degree = geometry.definition.degree;
    for(let index = degree; index < geometry.definition.controlPoints.length; index += 1){
        const start = knots[index], end = knots[index + 1];
        if (!(end > start)) continue;
        const x = splineSpanBernstein(xNumerator, start, end), y = splineSpanBernstein(yNumerator, start, end), w = splineSpanBernstein(denominator, start, end);
        for (const [definition, coefficients] of [
            [
                xNumerator,
                x
            ],
            [
                yNumerator,
                y
            ],
            [
                denominator,
                w
            ]
        ])for(let sample = 0; sample <= degree + 1; sample += 1){
            const local = (sample + .5) / (degree + 2), parameter = start + (end - start) * local;
            const exact = normalizedSplinePoint2(definition, parameter)[0], reconstructed = bezierValue(coefficients, local);
            if (Math.abs(exact - reconstructed) > Math.max(distanceTolerance * 1e-3, Number.EPSILON * Math.max(1, Math.abs(exact)) * 2048)) throw new KJValidationError('SPLINE circular intersection polynomial did not meet its accuracy bound');
        }
        const xx = multiplyBernstein(x, x), yy = multiplyBernstein(y, y), ww = multiplyBernstein(w, w);
        const equation = xx.map((value, position)=>value + yy[position] - radius * radius * ww[position]);
        const equationScale = Math.max(1, ...equation.map(Math.abs)), minimumWeight = Math.min(...w);
        if (!(minimumWeight > 0)) throw new KJValidationError('SPLINE circular intersection denominator is not strictly positive');
        const equationTolerance = Math.max(distanceTolerance * 2 * coordinateScale * minimumWeight * minimumWeight, Number.EPSILON * equationScale * 4096);
        isolateSplinePolynomial(equation, start, end, equationTolerance, budget, addRoot, (overlapStart, overlapEnd)=>{
            const count = Math.max(3, (degree + 1) * 2);
            for(let sample = 0; sample < count; sample += 1){
                const point = splinePointAt3(geometry, overlapStart + (overlapEnd - overlapStart) * sample / (count - 1));
                if (accepted(point) && radialError(point) <= distanceTolerance * 4) {
                    overlap = true;
                    break;
                }
            }
        });
    }
    if (overlap) return {
        kind: 'overlap',
        points: [],
        infinite: true
    };
    return {
        kind: roots.length ? 'point' : 'none',
        points: roots.sort((a, b)=>a - b).map((parameter)=>splinePointAt3(geometry, parameter))
    };
}
function splineEllipseIntersection(spline, ellipse, budget) {
    const geometry = splineGeometry(spline.payload);
    if (geometry.definition.degree > MAX_SPLINE_INTERSECTION_DEGREE) throw new KJValidationError(`SPLINE intersection degree must be an integer from 1 to ${MAX_SPLINE_INTERSECTION_DEGREE}`);
    const payload = ellipse.payload, center = point3(payload.center), major = point3(payload.majorAxis), ratio = Number(payload.ratio);
    const majorLength = Math.hypot(major[0], major[1]), minorLength = majorLength * ratio;
    if (![
        ...center,
        ...major,
        ratio,
        majorLength,
        minorLength
    ].every(Number.isFinite) || Math.max(...center.map(Math.abs), ...major.map(Math.abs)) > 1e12 || majorLength <= 1e-12 || majorLength > 1e12 || minorLength <= 1e-12 || ratio > 1) {
        throw new KJValidationError('SPLINE elliptical intersection requires finite axes within ±1e12 and bounded nondegenerate semiaxes');
    }
    const ellipseDomain = ellipseParameters(payload), controls = spline.payload.controlPoints.map(point3);
    const weights = geometry.definition.weights.length ? geometry.definition.weights : controls.map(()=>1), largestWeight = Math.max(...weights);
    if (!Number.isFinite(largestWeight) || largestWeight <= 0) throw new KJValidationError('SPLINE intersection requires positive finite weights');
    if (Math.min(...weights) / largestWeight < 1e-12) throw new KJValidationError('SPLINE intersection weight ratio exceeds the 1e12 accuracy bound');
    const weightValues = weights.map((weight)=>weight / largestWeight);
    const polynomial = (value)=>normalizeSplineDefinition({
            degree: geometry.definition.degree,
            knots: geometry.definition.knots,
            controlPoints: controls.map((point, index)=>[
                    value(point) * weightValues[index],
                    0
                ])
        });
    const localControls = controls.map((point)=>ellipseLocalCoordinates(payload, point));
    const uNumerator = polynomial((point)=>ellipseLocalCoordinates(payload, point)[0]);
    const vNumerator = polynomial((point)=>ellipseLocalCoordinates(payload, point)[1]);
    const denominator = polynomial(()=>1);
    const absoluteScale = Math.max(1, ...center.map(Math.abs), ...major.map(Math.abs), ...controls.flatMap((point)=>point.map(Math.abs)));
    const roundoffTolerance = Number.EPSILON * absoluteScale / minorLength * 64;
    if (!Number.isFinite(roundoffTolerance) || roundoffTolerance > 1e-6) throw new KJValidationError('SPLINE elliptical intersection coordinate precision exceeds its accuracy bound');
    const localTolerance = Math.max(1e-9, roundoffTolerance);
    const localScale = Math.max(1, ...localControls.flatMap((point)=>point.map(Math.abs)));
    const localError = (point)=>{
        const local = ellipseLocalCoordinates(payload, point);
        return Math.abs(Math.hypot(local[0], local[1]) - 1);
    };
    const accepted = (point)=>{
        const local = ellipseLocalCoordinates(payload, point);
        return ellipseDomain.full || parameterOnEllipse(Math.atan2(local[1], local[0]), ellipseDomain.start, ellipseDomain.span);
    };
    const roots = [];
    let overlap = false;
    const addRoot = (parameter)=>{
        parameter = Math.max(geometry.start, Math.min(geometry.end, parameter));
        const point = splinePointAt3(geometry, parameter);
        if (localError(point) > localTolerance * 4 || !accepted(point)) return;
        if (!roots.some((value)=>Math.abs(value - parameter) <= 1e-9 * Math.max(1, Math.abs(parameter), Math.abs(value)))) roots.push(parameter);
    };
    const knots = geometry.definition.knots, degree = geometry.definition.degree;
    for(let index = degree; index < geometry.definition.controlPoints.length; index += 1){
        const start = knots[index], end = knots[index + 1];
        if (!(end > start)) continue;
        const u = splineSpanBernstein(uNumerator, start, end), v = splineSpanBernstein(vNumerator, start, end), w = splineSpanBernstein(denominator, start, end);
        for (const [definition, coefficients] of [
            [
                uNumerator,
                u
            ],
            [
                vNumerator,
                v
            ],
            [
                denominator,
                w
            ]
        ])for(let sample = 0; sample <= degree + 1; sample += 1){
            const local = (sample + .5) / (degree + 2), parameter = start + (end - start) * local;
            const exact = normalizedSplinePoint2(definition, parameter)[0], reconstructed = bezierValue(coefficients, local);
            if (Math.abs(exact - reconstructed) > Math.max(localTolerance * 1e-3, Number.EPSILON * Math.max(1, Math.abs(exact)) * 2048)) throw new KJValidationError('SPLINE elliptical intersection polynomial did not meet its accuracy bound');
        }
        const uu = multiplyBernstein(u, u), vv = multiplyBernstein(v, v), ww = multiplyBernstein(w, w);
        const equation = uu.map((value, position)=>value + vv[position] - ww[position]);
        const equationScale = Math.max(1, ...equation.map(Math.abs)), minimumWeight = Math.min(...w);
        if (!(minimumWeight > 0)) throw new KJValidationError('SPLINE elliptical intersection denominator is not strictly positive');
        const equationTolerance = Math.max(localTolerance * 2 * localScale * minimumWeight * minimumWeight, Number.EPSILON * equationScale * 4096);
        isolateSplinePolynomial(equation, start, end, equationTolerance, budget, addRoot, (overlapStart, overlapEnd)=>{
            const count = Math.max(3, (degree + 1) * 2);
            for(let sample = 0; sample < count; sample += 1){
                const point = splinePointAt3(geometry, overlapStart + (overlapEnd - overlapStart) * sample / (count - 1));
                if (accepted(point) && localError(point) <= localTolerance * 4) {
                    overlap = true;
                    break;
                }
            }
        });
    }
    if (overlap) return {
        kind: 'overlap',
        points: [],
        infinite: true
    };
    return {
        kind: roots.length ? 'point' : 'none',
        points: roots.sort((a, b)=>a - b).map((parameter)=>splinePointAt3(geometry, parameter))
    };
}
function splineDefinitionsCoincide(first, second) {
    const left = first.definition, right = second.definition;
    if (left.degree !== right.degree || left.controlPoints.length !== right.controlPoints.length || left.knots.length !== right.knots.length) return false;
    const normalizeKnots = (definition)=>{
        const start = definition.knots[definition.degree], end = definition.knots[definition.controlPoints.length], span = end - start;
        return definition.knots.map((knot)=>(knot - start) / span);
    };
    const normalizeWeights = (definition)=>{
        const weights = definition.weights.length ? definition.weights : definition.controlPoints.map(()=>1), scale = Math.max(...weights);
        return weights.map((weight)=>weight / scale);
    };
    const leftKnots = normalizeKnots(left), rightKnots = normalizeKnots(right), leftWeights = normalizeWeights(left), rightWeights = normalizeWeights(right);
    const close = (a, b)=>Math.abs(a - b) <= Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b)) * 128;
    const samePoint = (a, b)=>a[0] === b[0] && a[1] === b[1];
    const forward = left.controlPoints.every((point, index)=>samePoint(point, right.controlPoints[index]) && close(leftWeights[index], rightWeights[index])) && leftKnots.every((knot, index)=>close(knot, rightKnots[index]));
    if (forward) return true;
    const lastControl = left.controlPoints.length - 1, lastKnot = leftKnots.length - 1;
    return left.controlPoints.every((point, index)=>samePoint(point, right.controlPoints[lastControl - index]) && close(leftWeights[index], rightWeights[lastControl - index])) && leftKnots.every((knot, index)=>close(knot, 1 - rightKnots[lastKnot - index]));
}
function splineBezierSegments(geometry, controls, weights, distanceTolerance) {
    const largestWeight = Math.max(...weights), weightValues = weights.map((weight)=>weight / largestWeight);
    const polynomial = (value)=>normalizeSplineDefinition({
            degree: geometry.definition.degree,
            knots: geometry.definition.knots,
            controlPoints: controls.map((point, index)=>[
                    value(point) * weightValues[index],
                    0
                ])
        });
    const xNumerator = polynomial((point)=>point[0]), yNumerator = polynomial((point)=>point[1]), denominator = polynomial(()=>1);
    const spans = [], knots = geometry.definition.knots, degree = geometry.definition.degree;
    for(let index = degree; index < geometry.definition.controlPoints.length; index += 1){
        const start = knots[index], end = knots[index + 1];
        if (!(end > start)) continue;
        const x = splineSpanBernstein(xNumerator, start, end), y = splineSpanBernstein(yNumerator, start, end), w = splineSpanBernstein(denominator, start, end);
        for (const [definition, coefficients] of [
            [
                xNumerator,
                x
            ],
            [
                yNumerator,
                y
            ],
            [
                denominator,
                w
            ]
        ])for(let sample = 0; sample <= degree + 1; sample += 1){
            const local = (sample + .5) / (degree + 2), parameter = start + (end - start) * local;
            const exact = normalizedSplinePoint2(definition, parameter)[0], reconstructed = bezierValue(coefficients, local);
            if (Math.abs(exact - reconstructed) > Math.max(distanceTolerance * 1e-3, Number.EPSILON * Math.max(1, Math.abs(exact)) * 2048)) throw new KJValidationError('SPLINE/SPLINE intersection polynomial did not meet its accuracy bound');
        }
        if (w.some((value)=>!Number.isFinite(value) || value <= 0)) throw new KJValidationError('SPLINE/SPLINE intersection denominator is not strictly positive');
        if (x.some((value, position)=>!Number.isFinite(value / w[position]) || Math.abs(value / w[position]) > 2e12) || y.some((value, position)=>!Number.isFinite(value / w[position]) || Math.abs(value / w[position]) > 2e12)) throw new KJValidationError('SPLINE/SPLINE intersection Bezier controls exceed their accuracy bound');
        spans.push({
            start,
            end,
            x,
            y,
            w
        });
    }
    return spans;
}
function splineBezierBounds(segment) {
    const xs = segment.x.map((value, index)=>value / segment.w[index]), ys = segment.y.map((value, index)=>value / segment.w[index]);
    return [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys)
    ];
}
function splineBezierFatLinesOverlap(first, second, tolerance) {
    const controls = (segment)=>segment.x.map((x, index)=>[
                x / segment.w[index],
                segment.y[index] / segment.w[index]
            ]);
    const compatible = (reference, candidate)=>{
        const referenceControls = controls(reference), candidateControls = controls(candidate);
        const start = referenceControls[0], end = referenceControls.at(-1), dx = end[0] - start[0], dy = end[1] - start[1], length = Math.hypot(dx, dy);
        if (length <= tolerance) return true;
        const signed = (point)=>((point[0] - start[0]) * dy - (point[1] - start[1]) * dx) / length;
        const referenceDistances = referenceControls.map(signed), candidateDistances = candidateControls.map(signed);
        const referenceMinimum = Math.min(...referenceDistances) - tolerance * 4, referenceMaximum = Math.max(...referenceDistances) + tolerance * 4;
        return Math.min(...candidateDistances) <= referenceMaximum && Math.max(...candidateDistances) >= referenceMinimum;
    };
    return compatible(first, second) && compatible(second, first);
}
function splitSplineBezier(segment) {
    const [leftX, rightX] = splitBezier(segment.x), [leftY, rightY] = splitBezier(segment.y), [leftW, rightW] = splitBezier(segment.w), middle = (segment.start + segment.end) / 2;
    return [
        {
            start: segment.start,
            end: middle,
            x: leftX,
            y: leftY,
            w: leftW
        },
        {
            start: middle,
            end: segment.end,
            x: rightX,
            y: rightY,
            w: rightW
        }
    ];
}
function consumeSplineIntersectionBudget(budget) {
    if (--budget.remaining < 0) throw new KJValidationError(`SPLINE intersection exceeds the ${MAX_SPLINE_INTERSECTION_WORK} interval work budget`);
}
function splineSplineIntersection(first, second, budget) {
    const leftGeometry = splineGeometry(first.payload), rightGeometry = splineGeometry(second.payload);
    for (const geometry of [
        leftGeometry,
        rightGeometry
    ])if (geometry.definition.degree > MAX_SPLINE_INTERSECTION_DEGREE) throw new KJValidationError(`SPLINE intersection degree must be an integer from 1 to ${MAX_SPLINE_INTERSECTION_DEGREE}`);
    const leftControls = first.payload.controlPoints.map(point3), rightControls = second.payload.controlPoints.map(point3);
    const leftWeights = leftGeometry.definition.weights.length ? leftGeometry.definition.weights : leftControls.map(()=>1);
    const rightWeights = rightGeometry.definition.weights.length ? rightGeometry.definition.weights : rightControls.map(()=>1);
    for (const weights of [
        leftWeights,
        rightWeights
    ]){
        const largest = Math.max(...weights), smallest = Math.min(...weights);
        if (!Number.isFinite(largest) || largest <= 0 || !Number.isFinite(smallest) || smallest <= 0) throw new KJValidationError('SPLINE intersection requires positive finite weights');
        if (smallest / largest < 1e-12) throw new KJValidationError('SPLINE intersection weight ratio exceeds the 1e12 accuracy bound');
    }
    const allControls = [
        ...leftControls,
        ...rightControls
    ], minimumX = Math.min(...allControls.map((point)=>point[0])), maximumX = Math.max(...allControls.map((point)=>point[0]));
    const minimumY = Math.min(...allControls.map((point)=>point[1])), maximumY = Math.max(...allControls.map((point)=>point[1]));
    const coordinateScale = Math.max(1, maximumX - minimumX, maximumY - minimumY), absoluteScale = Math.max(1, ...allControls.flatMap((point)=>[
            Math.abs(point[0]),
            Math.abs(point[1])
        ]));
    const distanceTolerance = Math.max(1e-9 * coordinateScale, Number.EPSILON * absoluteScale * 64);
    if (distanceTolerance > coordinateScale * 1e-6) throw new KJValidationError('SPLINE/SPLINE intersection coordinate precision exceeds its accuracy bound');
    const refinementSize = Math.max(distanceTolerance * 2, Math.sqrt(distanceTolerance * coordinateScale) / 4);
    const tangentNeighborhood = Math.sqrt(distanceTolerance * coordinateScale) * 8;
    const leftSpans = splineBezierSegments(leftGeometry, leftControls, leftWeights, distanceTolerance);
    const rightSpans = splineBezierSegments(rightGeometry, rightControls, rightWeights, distanceTolerance);
    const curveBounds = (spans)=>{
        const bounds = spans.map(splineBezierBounds);
        return [
            Math.min(...bounds.map((box)=>box[0])),
            Math.min(...bounds.map((box)=>box[1])),
            Math.max(...bounds.map((box)=>box[2])),
            Math.max(...bounds.map((box)=>box[3]))
        ];
    };
    for (const bounds of [
        curveBounds(leftSpans),
        curveBounds(rightSpans)
    ])if (Math.hypot(bounds[2] - bounds[0], bounds[3] - bounds[1]) <= distanceTolerance) {
        throw new KJValidationError('SPLINE/SPLINE intersection requires nondegenerate planar curves');
    }
    if (splineDefinitionsCoincide(leftGeometry, rightGeometry)) return {
        kind: 'overlap',
        points: [],
        infinite: true
    };
    const overlaps = (a, b)=>a[0] <= b[2] + distanceTolerance && a[2] + distanceTolerance >= b[0] && a[1] <= b[3] + distanceTolerance && a[3] + distanceTolerance >= b[1];
    const roots = [];
    const addRoot = (leftParameter, rightParameter)=>{
        const leftPoint = splinePointAt3(leftGeometry, leftParameter), rightPoint = splinePointAt3(rightGeometry, rightParameter);
        const residual = distance2(leftPoint, rightPoint);
        if (residual > distanceTolerance * 8) return;
        const point = leftPoint, duplicate = roots.findIndex((root)=>distance2(root.point, point) <= tangentNeighborhood);
        if (duplicate < 0) roots.push({
            left: leftParameter,
            right: rightParameter,
            point,
            residual
        });
        else if (residual < roots[duplicate].residual) roots[duplicate] = {
            left: leftParameter,
            right: rightParameter,
            point,
            residual
        };
    };
    const minimize = (lower, upper, distanceAt)=>{
        const ratio = (Math.sqrt(5) - 1) / 2;
        let left = upper - (upper - lower) * ratio, right = lower + (upper - lower) * ratio;
        let leftDistance = distanceAt(left), rightDistance = distanceAt(right);
        for(let iteration = 0; iteration < 24; iteration += 1){
            consumeSplineIntersectionBudget(budget);
            if (leftDistance <= rightDistance) {
                upper = right;
                right = left;
                rightDistance = leftDistance;
                left = upper - (upper - lower) * ratio;
                leftDistance = distanceAt(left);
            } else {
                lower = left;
                left = right;
                leftDistance = rightDistance;
                right = lower + (upper - lower) * ratio;
                rightDistance = distanceAt(right);
            }
        }
        const candidates = [
            lower,
            upper,
            (lower + upper) / 2
        ];
        return candidates.sort((a, b)=>distanceAt(a) - distanceAt(b))[0];
    };
    const refine = (left, right)=>{
        let leftParameter = (left.start + left.end) / 2, rightParameter = (right.start + right.end) / 2;
        for(let iteration = 0; iteration < 6; iteration += 1){
            rightParameter = minimize(right.start, right.end, (parameter)=>distance2(splinePointAt3(leftGeometry, leftParameter), splinePointAt3(rightGeometry, parameter)));
            leftParameter = minimize(left.start, left.end, (parameter)=>distance2(splinePointAt3(leftGeometry, parameter), splinePointAt3(rightGeometry, rightParameter)));
        }
        addRoot(leftParameter, rightParameter);
    };
    for (const leftSpan of leftSpans)for (const rightSpan of rightSpans){
        consumeSplineIntersectionBudget(budget);
        if (!overlaps(splineBezierBounds(leftSpan), splineBezierBounds(rightSpan))) continue;
        const pending = [
            [
                leftSpan,
                rightSpan,
                0
            ]
        ];
        while(pending.length){
            consumeSplineIntersectionBudget(budget);
            const [left, right, depth] = pending.pop(), leftBounds = splineBezierBounds(left), rightBounds = splineBezierBounds(right);
            if (!overlaps(leftBounds, rightBounds) || !splineBezierFatLinesOverlap(left, right, distanceTolerance)) continue;
            if (roots.some((root)=>root.point[0] >= leftBounds[0] - distanceTolerance * 8 && root.point[0] <= leftBounds[2] + distanceTolerance * 8 && root.point[1] >= leftBounds[1] - distanceTolerance * 8 && root.point[1] <= leftBounds[3] + distanceTolerance * 8 && root.point[0] >= rightBounds[0] - distanceTolerance * 8 && root.point[0] <= rightBounds[2] + distanceTolerance * 8 && root.point[1] >= rightBounds[1] - distanceTolerance * 8 && root.point[1] <= rightBounds[3] + distanceTolerance * 8)) continue;
            const leftSize = Math.hypot(leftBounds[2] - leftBounds[0], leftBounds[3] - leftBounds[1]);
            const rightSize = Math.hypot(rightBounds[2] - rightBounds[0], rightBounds[3] - rightBounds[1]);
            if (Math.max(leftSize, rightSize) <= refinementSize || depth >= 104) {
                refine(left, right);
                continue;
            }
            if (leftSize >= rightSize) for (const half of splitSplineBezier(left))pending.push([
                half,
                right,
                depth + 1
            ]);
            else for (const half of splitSplineBezier(right))pending.push([
                left,
                half,
                depth + 1
            ]);
        }
    }
    roots.sort((a, b)=>a.left - b.left || a.right - b.right);
    return {
        kind: roots.length ? 'point' : 'none',
        points: roots.map((root)=>root.point)
    };
}
function ellipseLocalCoordinates(payload, input) {
    const center = point3(payload.center), major = point3(payload.majorAxis), ratio = Number(payload.ratio);
    const minor = [
        -major[1] * ratio,
        major[0] * ratio,
        0
    ], determinant = major[0] * minor[1] - major[1] * minor[0];
    if (!Number.isFinite(determinant) || Math.abs(determinant) <= 1e-20) throw new KJValidationError('ELLIPSE snap geometry is invalid');
    const value = point3(input), dx = value[0] - center[0], dy = value[1] - center[1];
    return [
        (dx * minor[1] - dy * minor[0]) / determinant,
        (major[0] * dy - major[1] * dx) / determinant
    ];
}
function ellipseTangentCandidates(entity, cursor, reference, payload) {
    const local = ellipseLocalCoordinates(payload, reference), squared = local[0] * local[0] + local[1] * local[1];
    if (squared <= 1 + 1e-12 * Math.max(1, squared)) return [];
    const parameters = ellipseParameters(payload), centerAngle = Math.atan2(local[1], local[0]), offset = Math.acos(1 / Math.sqrt(squared));
    return [
        centerAngle + offset,
        centerAngle - offset
    ].flatMap((parameter)=>{
        if (!parameters.full && !parameterOnEllipse(parameter, parameters.start, parameters.span)) return [];
        const point = ellipsePointAt(payload, parameter);
        return [
            {
                mode: 'tangent',
                point,
                entityIds: [
                    entity.id
                ],
                distance: distance2(cursor, point),
                parameter
            }
        ];
    });
}
function ellipseParameterRoots(payload, evaluate, derivative) {
    const domain = ellipseParameters(payload), start = domain.start, end = start + domain.span;
    const samples = Math.max(64, Math.ceil(128 * domain.span / TURN)), roots = [];
    const normalize = (parameter)=>domain.full ? start + positiveTurn(parameter - start) : Math.max(start, Math.min(end, parameter));
    const add = (parameter)=>{
        parameter = normalize(parameter);
        if (Math.abs(evaluate(parameter)) > 1e-9) return;
        if (!roots.some((value)=>Math.min(positiveTurn(value - parameter), positiveTurn(parameter - value)) <= 1e-7)) roots.push(parameter);
    };
    const sampled = [
        {
            parameter: start,
            value: evaluate(start)
        }
    ];
    let previousParameter = start, previousValue = sampled[0].value;
    add(start);
    for(let index = 1; index <= samples; index += 1){
        const parameter = start + domain.span * index / samples, value = evaluate(parameter);
        sampled.push({
            parameter,
            value
        });
        if (value === 0) add(parameter);
        else if (previousValue !== 0 && value * previousValue < 0) {
            let lower = previousParameter, upper = parameter, lowerValue = previousValue;
            for(let iteration = 0; iteration < 52; iteration += 1){
                const middle = (lower + upper) / 2, middleValue = evaluate(middle);
                if (lowerValue * middleValue <= 0) upper = middle;
                else {
                    lower = middle;
                    lowerValue = middleValue;
                }
            }
            add((lower + upper) / 2);
        }
        previousParameter = parameter;
        previousValue = value;
    }
    const lastIndex = domain.full ? samples - 1 : samples;
    for(let index = 0; index <= lastIndex; index += 1){
        const current = sampled[index], previous = index > 0 ? sampled[index - 1] : domain.full ? sampled[samples - 1] : null;
        const next = index < samples ? sampled[index + 1] : null;
        if (previous && Math.abs(current.value) > Math.abs(previous.value) || next && Math.abs(current.value) > Math.abs(next.value)) continue;
        let parameter = current.parameter;
        for(let iteration = 0; iteration < 40; iteration += 1){
            const slope = derivative(parameter);
            if (Math.abs(slope) <= 1e-14) break;
            const next = normalize(parameter - evaluate(parameter) / slope);
            if (Math.abs(next - parameter) <= 1e-13) {
                parameter = next;
                break;
            }
            parameter = next;
        }
        add(parameter);
    }
    return roots.sort((a, b)=>a - b);
}
function ellipseNormalParameters(payload, reference) {
    const local = ellipseLocalCoordinates(payload, reference), ratioSquared = Number(payload.ratio) ** 2;
    if (Math.abs(ratioSquared - 1) <= 1e-14 && local[0] * local[0] + local[1] * local[1] <= 1e-24) return [];
    return ellipseParameterRoots(payload, (parameter)=>{
        const sine = Math.sin(parameter), cosine = Math.cos(parameter);
        return (ratioSquared - 1) * sine * cosine + local[0] * sine - ratioSquared * local[1] * cosine;
    }, (parameter)=>{
        const sine = Math.sin(parameter), cosine = Math.cos(parameter);
        return (ratioSquared - 1) * (cosine * cosine - sine * sine) + local[0] * cosine + ratioSquared * local[1] * sine;
    });
}
function ellipsePerpendicularCandidates(entity, cursor, reference, payload) {
    return ellipseNormalParameters(payload, reference).map((parameter)=>{
        const point = ellipsePointAt(payload, parameter);
        return {
            mode: 'perpendicular',
            point,
            entityIds: [
                entity.id
            ],
            distance: distance2(cursor, point),
            parameter
        };
    });
}
function splineRelationCandidates(entity, cursor, referenceInput, payload, mode) {
    const geometry = splineGeometry(payload), degree = geometry.definition.degree;
    if (degree > MAX_SPLINE_INTERSECTION_DEGREE) throw new KJValidationError(`SPLINE ${mode} degree must be an integer from 1 to ${MAX_SPLINE_INTERSECTION_DEGREE}`);
    const controls = payload.controlPoints.map(point3), reference = point3(referenceInput);
    if (reference.some((value)=>!Number.isFinite(value) || Math.abs(value) > 1e12)) throw new KJValidationError(`SPLINE ${mode} reference must be finite within ±1e12`);
    const weights = geometry.definition.weights.length ? geometry.definition.weights : controls.map(()=>1), largestWeight = Math.max(...weights), smallestWeight = Math.min(...weights);
    if (!Number.isFinite(largestWeight) || largestWeight <= 0 || !Number.isFinite(smallestWeight) || smallestWeight <= 0) throw new KJValidationError(`SPLINE ${mode} requires positive finite weights`);
    if (smallestWeight / largestWeight < 1e-12) throw new KJValidationError(`SPLINE ${mode} weight ratio exceeds the 1e12 accuracy bound`);
    const minimumX = Math.min(...controls.map((point)=>point[0])), maximumX = Math.max(...controls.map((point)=>point[0]));
    const minimumY = Math.min(...controls.map((point)=>point[1])), maximumY = Math.max(...controls.map((point)=>point[1]));
    const coordinateScale = Math.max(1, maximumX - minimumX, maximumY - minimumY, ...controls.map((point)=>distance2(point, reference)));
    const absoluteScale = Math.max(1, Math.abs(reference[0]), Math.abs(reference[1]), ...controls.flatMap((point)=>[
            Math.abs(point[0]),
            Math.abs(point[1])
        ]));
    const distanceTolerance = Math.max(1e-9 * coordinateScale, Number.EPSILON * absoluteScale * 64);
    if (distanceTolerance > coordinateScale * 1e-6) throw new KJValidationError(`SPLINE ${mode} coordinate precision exceeds its accuracy bound`);
    if (Math.hypot(maximumX - minimumX, maximumY - minimumY) <= distanceTolerance) return [];
    const normalizedWeights = weights.map((weight)=>weight / largestWeight);
    const polynomial = (value)=>normalizeSplineDefinition({
            degree,
            knots: geometry.definition.knots,
            controlPoints: controls.map((point, index)=>[
                    value(point) * normalizedWeights[index],
                    0
                ])
        });
    const aNumerator = polynomial((point)=>(point[0] - reference[0]) / coordinateScale);
    const bNumerator = polynomial((point)=>(point[1] - reference[1]) / coordinateScale);
    const denominator = polynomial(()=>1), roots = [];
    const budget = {
        remaining: MAX_SPLINE_INTERSECTION_WORK
    };
    let indeterminate = false;
    const knots = geometry.definition.knots;
    for(let index = degree; index < geometry.definition.controlPoints.length; index += 1){
        const start = knots[index], end = knots[index + 1];
        if (!(end > start)) continue;
        const a = splineSpanBernstein(aNumerator, start, end), b = splineSpanBernstein(bNumerator, start, end), w = splineSpanBernstein(denominator, start, end);
        for (const [definition, coefficients] of [
            [
                aNumerator,
                a
            ],
            [
                bNumerator,
                b
            ],
            [
                denominator,
                w
            ]
        ])for(let sample = 0; sample <= degree + 1; sample += 1){
            const local = (sample + .5) / (degree + 2), parameter = start + (end - start) * local;
            const exact = normalizedSplinePoint2(definition, parameter)[0], reconstructed = bezierValue(coefficients, local);
            if (Math.abs(exact - reconstructed) > Math.max(1e-12, Number.EPSILON * Math.max(1, Math.abs(exact)) * 2048)) throw new KJValidationError(`SPLINE ${mode} polynomial did not meet its accuracy bound`);
        }
        if (w.some((value)=>!Number.isFinite(value) || value <= 0)) throw new KJValidationError(`SPLINE ${mode} denominator is not strictly positive`);
        const da = derivativeBernstein(a), db = derivativeBernstein(b), dw = derivativeBernstein(w);
        let equation;
        if (mode === 'tangent') {
            const first = multiplyBernstein(a, db), second = multiplyBernstein(b, da);
            equation = first.map((value, position)=>value - second[position]);
        } else {
            const aa = multiplyBernstein(a, a), bb = multiplyBernstein(b, b), squared = aa.map((value, position)=>value + bb[position]);
            const derivative = derivativeBernstein(squared), first = multiplyBernstein(derivative, w), second = multiplyBernstein(squared, dw);
            equation = first.map((value, position)=>value - 2 * second[position]);
        }
        const equationScale = Math.max(1, ...equation.map(Math.abs)), minimumWeight = Math.min(...w);
        const equationTolerance = Math.max(1e-12 * minimumWeight ** (mode === 'tangent' ? 2 : 3), Number.EPSILON * equationScale * 4096);
        const addRoot = (parameter)=>{
            parameter = Math.max(start, Math.min(end, parameter));
            const local = (parameter - start) / (end - start), av = bezierValue(a, local), bv = bezierValue(b, local), weight = bezierValue(w, local);
            const dav = bezierValue(da, local), dbv = bezierValue(db, local), dwv = bezierValue(dw, local);
            const tx = dav * weight - av * dwv, ty = dbv * weight - bv * dwv;
            const scale = Math.hypot(av, bv) * Math.hypot(tx, ty);
            if (!Number.isFinite(scale) || scale <= 1e-20 || distance2(splinePointAt3(geometry, parameter), reference) <= distanceTolerance) return;
            const residual = Math.abs(mode === 'tangent' ? av * ty - bv * tx : av * tx + bv * ty) / scale;
            if (!Number.isFinite(residual) || residual > 1e-7) return;
            const point = splinePointAt3(geometry, parameter);
            if (!roots.some((root)=>Math.abs(root.parameter - parameter) <= 1e-9 * Math.max(1, Math.abs(parameter), Math.abs(root.parameter)) || distance2(root.point, point) <= distanceTolerance * 4)) roots.push({
                parameter,
                point
            });
        };
        isolateSplinePolynomial(equation, start, end, equationTolerance, budget, addRoot, ()=>{
            indeterminate = true;
        });
    }
    if (indeterminate) return [];
    roots.sort((a, b)=>a.parameter - b.parameter);
    return roots.map((root)=>({
            mode,
            point: root.point,
            entityIds: [
                entity.id
            ],
            distance: distance2(cursor, root.point),
            parameter: root.parameter
        }));
}
function positiveTurn(value) {
    value %= TURN;
    return value < 0 ? value + TURN : value;
}
function angleOnArc(angle, arc, epsilon = 1e-10) {
    const sweep = arc.sweep;
    return sweep >= 0 ? positiveTurn(angle - arc.startAngle) <= sweep + epsilon : positiveTurn(arc.startAngle - angle) <= -sweep + epsilon;
}
function bulgeArc(startInput, endInput, bulgeInput, entityId, segmentIndex) {
    const start = point3(startInput), end = point3(endInput), bulge = Number(bulgeInput ?? 0);
    if (!Number.isFinite(bulge) || Math.abs(bulge) <= 1e-15) return null;
    const chordVector = subtract2(end, start);
    const chord = Math.sqrt(lengthSquared2(chordVector));
    if (chord <= 1e-15) return null;
    const unit = multiply2(chordVector, 1 / chord);
    const centerOffset = chord * (1 - bulge * bulge) / (4 * bulge);
    const center2 = add2(midpoint2(start, end), multiply2(perpendicular2(unit), centerOffset));
    const center = [
        center2[0],
        center2[1],
        (start[2] + end[2]) / 2
    ];
    const sweep = 4 * Math.atan(bulge);
    return {
        kind: 'arc',
        center,
        radius: distance2(center, start),
        startAngle: Math.atan2(start[1] - center[1], start[0] - center[0]),
        sweep,
        entityId,
        segmentIndex
    };
}
function vertexPoint(vertex) {
    return Array.isArray(vertex) || !('point' in vertex) ? vertex : vertex.point;
}
function primitiveSegments(entity) {
    const payload = entity.payload, id = entity.id;
    switch(entity.type){
        case 'LINE':
            return [
                {
                    kind: 'line',
                    start: payload.start,
                    end: payload.end,
                    mode: 'segment',
                    entityId: id
                }
            ];
        case 'RAY':
            return [
                {
                    kind: 'line',
                    start: payload.origin,
                    end: add2(payload.origin, payload.direction),
                    mode: 'ray',
                    entityId: id
                }
            ];
        case 'XLINE':
            return [
                {
                    kind: 'line',
                    start: payload.origin,
                    end: add2(payload.origin, payload.direction),
                    mode: 'line',
                    entityId: id
                }
            ];
        case 'CIRCLE':
            return [
                {
                    kind: 'circle',
                    center: payload.center,
                    radius: payload.radius,
                    entityId: id
                }
            ];
        case 'ARC':
            return [
                {
                    kind: 'arc',
                    center: payload.center,
                    radius: payload.radius,
                    startAngle: payload.startAngle,
                    sweep: arcSweep(payload),
                    entityId: id
                }
            ];
        case 'LWPOLYLINE':
        case 'POLYLINE':
            {
                const vertices = payload.vertices ?? [], count = payload.closed ? vertices.length : vertices.length - 1;
                const result = [];
                for(let index = 0; index < count; index += 1){
                    const vertex = vertices[index], next = vertices[(index + 1) % vertices.length];
                    const start = vertexPoint(vertex), end = vertexPoint(next);
                    const bulge = Array.isArray(vertex) ? undefined : vertex.bulge;
                    result.push(bulgeArc(start, end, bulge, id, index) ?? {
                        kind: 'line',
                        start,
                        end,
                        mode: 'segment',
                        entityId: id,
                        segmentIndex: index
                    });
                }
                return result;
            }
        case 'SOLID':
        case 'TRACE':
            {
                const vertices = payload.vertices ?? [], result = [];
                for(let index = 0; index < vertices.length; index += 1)result.push({
                    kind: 'line',
                    start: vertexPoint(vertices[index]),
                    end: vertexPoint(vertices[(index + 1) % vertices.length]),
                    mode: 'segment',
                    entityId: id,
                    segmentIndex: index
                });
                return result;
            }
        default:
            return [];
    }
}
function arcEndpoints(arc) {
    return [
        pointAt(arc.center, arc.radius, arc.startAngle),
        pointAt(arc.center, arc.radius, arc.startAngle + arc.sweep)
    ];
}
function nearestOnLine(cursor, primitive) {
    if (primitive.mode === 'segment') return closestPointOnSegment2(cursor, primitive.start, primitive.end);
    const direction = subtract2(primitive.end, primitive.start);
    let parameter = projectParameter2(cursor, primitive.start, direction);
    if (primitive.mode === 'ray') parameter = Math.max(0, parameter);
    const point = add2(primitive.start, multiply2(direction, parameter));
    return {
        point,
        parameter,
        distance: distance2(cursor, point)
    };
}
function nearestOnPrimitive(cursor, primitive) {
    if (primitive.kind === 'line') return nearestOnLine(cursor, primitive);
    const radial = closestPointOnCircle2(cursor, primitive.center, primitive.radius);
    if (primitive.kind === 'circle' || angleOnArc(radial.angle, primitive)) return radial;
    const nearest = arcEndpoints(primitive).map((point)=>({
            point,
            distance: distance2(cursor, point)
        })).sort((a, b)=>a.distance - b.distance)[0];
    if (!nearest) throw new KJValidationError('Arc has no endpoints');
    return nearest;
}
function acceptsLineParameter(primitive, parameter, epsilon = 1e-12) {
    return primitive.mode === 'line' || primitive.mode === 'ray' && parameter >= -epsilon || primitive.mode === 'segment' && parameter >= -epsilon && parameter <= 1 + epsilon;
}
function perpendicularCandidates(entity, cursor, reference) {
    const result = [];
    for (const primitive of primitiveSegments(entity)){
        if (primitive.kind === 'line') {
            const direction = subtract2(primitive.end, primitive.start);
            if (lengthSquared2(direction) <= 1e-24) continue;
            const parameter = projectParameter2(reference, primitive.start, direction);
            if (!acceptsLineParameter(primitive, parameter)) continue;
            const point = point3(add2(primitive.start, multiply2(direction, parameter)));
            result.push({
                mode: 'perpendicular',
                point,
                entityIds: [
                    entity.id
                ],
                distance: distance2(cursor, point),
                ...primitive.segmentIndex === undefined ? {} : {
                    segmentIndex: primitive.segmentIndex
                },
                parameter
            });
            continue;
        }
        const center = point3(primitive.center), fromCenter = subtract2(reference, center), squaredDistance = lengthSquared2(fromCenter);
        if (squaredDistance <= 1e-24) continue;
        const scale = primitive.radius / Math.sqrt(squaredDistance);
        for (const sign of [
            1,
            -1
        ]){
            const point = point3(add2(center, multiply2(fromCenter, scale * sign)));
            if (!accepts(primitive, point)) continue;
            result.push({
                mode: 'perpendicular',
                point,
                entityIds: [
                    entity.id
                ],
                distance: distance2(cursor, point),
                ...primitive.segmentIndex === undefined ? {} : {
                    segmentIndex: primitive.segmentIndex
                },
                angle: Math.atan2(point[1] - center[1], point[0] - center[0])
            });
        }
    }
    return result;
}
function tangentCandidates(entity, cursor, reference) {
    const result = [];
    for (const primitive of primitiveSegments(entity)){
        if (primitive.kind === 'line') continue;
        const center = point3(primitive.center), fromCenter = subtract2(reference, center), squaredDistance = lengthSquared2(fromCenter);
        const radiusSquared = primitive.radius * primitive.radius;
        const tolerance = 1e-12 * Math.max(1, squaredDistance, radiusSquared);
        if (squaredDistance <= radiusSquared + tolerance) continue;
        const along = radiusSquared / squaredDistance;
        const across = primitive.radius * Math.sqrt(squaredDistance - radiusSquared) / squaredDistance;
        const normal = perpendicular2(fromCenter);
        for (const sign of [
            1,
            -1
        ]){
            const point = point3(add2(center, add2(multiply2(fromCenter, along), multiply2(normal, across * sign))));
            if (!accepts(primitive, point)) continue;
            result.push({
                mode: 'tangent',
                point,
                entityIds: [
                    entity.id
                ],
                distance: distance2(cursor, point),
                ...primitive.segmentIndex === undefined ? {} : {
                    segmentIndex: primitive.segmentIndex
                },
                angle: Math.atan2(point[1] - center[1], point[0] - center[0])
            });
        }
    }
    return result;
}
const insertionTypes = new Set([
    'INSERT',
    'TEXT',
    'MTEXT',
    'ATTDEF',
    'ATTRIB',
    'IMAGE',
    'TABLE'
]);
function baseCandidates(entity, modes, cursor, reference, radius) {
    const payload = entity.payload, result = [];
    const add = (mode, point, detail = {})=>{
        result.push({
            mode,
            point: point3(point),
            entityIds: [
                entity.id
            ],
            ...detail
        });
    };
    const primitives = primitiveSegments(entity);
    if (modes.has('endpoint')) {
        if ([
            'LINE'
        ].includes(entity.type)) {
            add('endpoint', payload.start, {
                role: 'start'
            });
            add('endpoint', payload.end, {
                role: 'end'
            });
        }
        if ([
            'RAY',
            'XLINE'
        ].includes(entity.type)) add('endpoint', payload.origin, {
            role: 'origin'
        });
        if (entity.type === 'ARC') {
            const primitive = primitives[0];
            if (primitive?.kind === 'arc') {
                const [start, end] = arcEndpoints(primitive);
                add('endpoint', start, {
                    role: 'start'
                });
                add('endpoint', end, {
                    role: 'end'
                });
            }
        }
        if (entity.type === 'ELLIPSE' && ellipseBoxDistance(cursor, payload) <= radius) {
            const ellipse = ellipseParameters(payload);
            if (!ellipse.full) {
                add('endpoint', ellipsePointAt(payload, ellipse.start), {
                    role: 'start',
                    parameter: ellipse.start
                });
                add('endpoint', ellipsePointAt(payload, ellipse.start + ellipse.span), {
                    role: 'end',
                    parameter: ellipse.start + ellipse.span
                });
            }
        }
        if ([
            'LWPOLYLINE',
            'POLYLINE'
        ].includes(entity.type)) for (const [index, vertex] of (payload.vertices ?? []).entries())add('endpoint', vertexPoint(vertex), {
            vertexIndex: index
        });
        if ([
            'SOLID',
            'TRACE'
        ].includes(entity.type)) for (const [index, point] of (payload.vertices ?? []).entries())add('endpoint', vertexPoint(point), {
            vertexIndex: index
        });
        if (entity.type === 'SPLINE' && payload.closed !== true && payload.periodic !== true && splineBoxDistance(cursor, payload) <= radius) {
            const geometry = splineGeometry(payload);
            add('endpoint', splinePointAt3(geometry, geometry.start), {
                role: 'start',
                parameter: geometry.start
            });
            add('endpoint', splinePointAt3(geometry, geometry.end), {
                role: 'end',
                parameter: geometry.end
            });
        }
    }
    if (modes.has('midpoint')) for (const primitive of primitives.filter((value)=>value.kind !== 'circle')){
        const point = primitive.kind === 'line' ? midpoint2(primitive.start, primitive.end) : pointAt(primitive.center, primitive.radius, primitive.startAngle + primitive.sweep / 2);
        add('midpoint', point, {
            segmentIndex: primitive.segmentIndex
        });
    }
    if (modes.has('midpoint') && entity.type === 'ELLIPSE') {
        const ellipse = ellipseParameters(payload);
        if (!ellipse.full) add('midpoint', ellipsePointAt(payload, ellipse.start + ellipse.span / 2), {
            parameter: ellipse.start + ellipse.span / 2
        });
    }
    if (modes.has('midpoint') && entity.type === 'SPLINE' && splineBoxDistance(cursor, payload) <= radius) {
        const geometry = splineGeometry(payload), parameter = (geometry.start + geometry.end) / 2;
        add('midpoint', splinePointAt3(geometry, parameter), {
            parameter
        });
    }
    if (modes.has('center') && [
        'CIRCLE',
        'ARC',
        'ELLIPSE'
    ].includes(entity.type)) add('center', payload.center);
    if (modes.has('quadrant') && [
        'CIRCLE',
        'ARC'
    ].includes(entity.type)) for (const angle of [
        0,
        Math.PI / 2,
        Math.PI,
        Math.PI * 1.5
    ]){
        const primitive = primitives[0];
        if (primitive?.kind === 'circle' || primitive?.kind === 'arc' && angleOnArc(angle, primitive)) add('quadrant', pointAt(payload.center, payload.radius, angle), {
            angle
        });
    }
    if (modes.has('quadrant') && entity.type === 'ELLIPSE') {
        const ellipse = ellipseParameters(payload);
        for (const parameter of [
            0,
            Math.PI / 2,
            Math.PI,
            Math.PI * 1.5
        ]){
            if (ellipse.full || parameterOnEllipse(parameter, ellipse.start, ellipse.span)) add('quadrant', ellipsePointAt(payload, parameter), {
                parameter
            });
        }
    }
    if (modes.has('insertion') && insertionTypes.has(entity.type)) add('insertion', payload.position);
    if (modes.has('node') && entity.type === 'POINT') add('node', payload.position);
    if (reference && modes.has('perpendicular')) {
        if (entity.type === 'SPLINE') {
            if (splineBoxDistance(cursor, payload) <= radius) result.push(...splineRelationCandidates(entity, cursor, reference, payload, 'perpendicular'));
        } else if (entity.type === 'ELLIPSE') {
            if (ellipseBoxDistance(cursor, payload) <= radius) result.push(...ellipsePerpendicularCandidates(entity, cursor, reference, payload));
        } else result.push(...perpendicularCandidates(entity, cursor, reference));
    }
    if (reference && modes.has('tangent')) {
        if (entity.type === 'SPLINE') {
            if (splineBoxDistance(cursor, payload) <= radius) result.push(...splineRelationCandidates(entity, cursor, reference, payload, 'tangent'));
        } else if (entity.type === 'ELLIPSE') {
            if (ellipseBoxDistance(cursor, payload) <= radius) result.push(...ellipseTangentCandidates(entity, cursor, reference, payload));
        } else result.push(...tangentCandidates(entity, cursor, reference));
    }
    if (modes.has('nearest')) {
        if (entity.type === 'ELLIPSE') {
            const nearest = nearestOnEllipse(cursor, payload);
            add('nearest', nearest.point, {
                parameter: nearest.parameter
            });
        } else if (entity.type === 'SPLINE') {
            if (splineBoxDistance(cursor, payload) <= radius) {
                const nearest = nearestOnSpline(cursor, payload);
                add('nearest', nearest.point, {
                    parameter: nearest.parameter
                });
            }
        } else {
            const nearest = primitives.map((primitive)=>({
                    ...nearestOnPrimitive(cursor, primitive),
                    primitive
                })).sort((a, b)=>a.distance - b.distance)[0];
            if (nearest) add('nearest', nearest.point, {
                segmentIndex: nearest.primitive.segmentIndex,
                parameter: nearest.parameter
            });
        }
    }
    return result;
}
function accepts(primitive, point) {
    if (primitive.kind !== 'arc') return true;
    const center = point3(primitive.center), value = point3(point);
    return angleOnArc(Math.atan2(value[1] - center[1], value[0] - center[0]), primitive);
}
function ellipseLineIntersection(ellipse, line) {
    const payload = ellipse.payload, center = point3(payload.center), major = point3(payload.majorAxis), ratio = Number(payload.ratio);
    const minor = [
        -major[1] * ratio,
        major[0] * ratio,
        0
    ], determinant = major[0] * minor[1] - major[1] * minor[0];
    if (!Number.isFinite(determinant) || Math.abs(determinant) <= 1e-20) return {
        kind: 'none',
        points: []
    };
    const start = ellipseLocalCoordinates(payload, line.start), end = ellipseLocalCoordinates(payload, line.end);
    const result = intersectLineCircle2(start, end, [
        0,
        0
    ], 1, {
        mode: line.mode
    });
    const parameters = ellipseParameters(payload);
    return {
        ...result,
        points: result.points.filter((unit)=>{
            const parameter = Math.atan2(Number(unit[1]), Number(unit[0]));
            return parameters.full || parameterOnEllipse(parameter, parameters.start, parameters.span);
        }).map((unit)=>[
                center[0] + major[0] * Number(unit[0]) + minor[0] * Number(unit[1]),
                center[1] + major[1] * Number(unit[0]) + minor[1] * Number(unit[1]),
                center[2]
            ])
    };
}
function ellipseCircleIntersection(ellipse, circle) {
    const payload = ellipse.payload, center = point3(payload.center), major = point3(payload.majorAxis), ratio = Number(payload.ratio);
    const circleCenter = point3(circle.center), radius = Number(circle.radius), majorLength = Math.hypot(major[0], major[1]);
    const scale = Math.max(1, majorLength * majorLength, radius * radius, lengthSquared2(subtract2(center, circleCenter)));
    const tolerance = 1e-10 * Math.sqrt(scale);
    if (Math.abs(ratio - 1) <= 1e-12 && distance2(center, circleCenter) <= tolerance && Math.abs(majorLength - radius) <= tolerance) return {
        kind: 'overlap',
        points: [],
        infinite: true
    };
    const derivativeAt = (parameter)=>{
        const sine = Math.sin(parameter), cosine = Math.cos(parameter);
        return [
            -major[0] * sine - major[1] * ratio * cosine,
            -major[1] * sine + major[0] * ratio * cosine
        ];
    };
    const evaluate = (parameter)=>{
        const point = ellipsePointAt(payload, parameter), dx = point[0] - circleCenter[0], dy = point[1] - circleCenter[1];
        return (dx * dx + dy * dy - radius * radius) / scale;
    };
    const derivative = (parameter)=>{
        const point = ellipsePointAt(payload, parameter), tangent = derivativeAt(parameter);
        return 2 * ((point[0] - circleCenter[0]) * tangent[0] + (point[1] - circleCenter[1]) * tangent[1]) / scale;
    };
    const points = ellipseParameterRoots(payload, evaluate, derivative).map((parameter)=>ellipsePointAt(payload, parameter)).filter((point)=>accepts(circle, point));
    return {
        kind: points.length ? 'point' : 'none',
        points
    };
}
function ellipseBasis(payload) {
    const center = point3(payload.center), major = point3(payload.majorAxis), ratio = Number(payload.ratio);
    return {
        center,
        major,
        minor: [
            -major[1] * ratio,
            major[0] * ratio,
            0
        ]
    };
}
function coincidentEllipseOffset(first, second) {
    const left = ellipseBasis(first), right = ellipseBasis(second);
    const scale = Math.max(1, Math.hypot(left.major[0], left.major[1]), Math.hypot(right.major[0], right.major[1]));
    if (distance2(left.center, right.center) > 1e-10 * scale) return null;
    const localMajor = ellipseLocalCoordinates(first, add2(left.center, right.major)), cosine = localMajor[0], sine = localMajor[1];
    if (Math.abs(cosine * cosine + sine * sine - 1) > 1e-9) return null;
    const predictedMajor = add2(multiply2(left.major, cosine), multiply2(left.minor, sine));
    const predictedMinor = add2(multiply2(left.major, -sine), multiply2(left.minor, cosine));
    if (distance2(predictedMajor, right.major) > 1e-9 * scale || distance2(predictedMinor, right.minor) > 1e-9 * scale) return null;
    return Math.atan2(sine, cosine);
}
function circularIntervals(start, span) {
    if (span >= TURN - 1e-10) return [
        [
            0,
            TURN
        ]
    ];
    start = positiveTurn(start);
    const end = start + span;
    return end <= TURN ? [
        [
            start,
            end
        ]
    ] : [
        [
            start,
            TURN
        ],
        [
            0,
            end - TURN
        ]
    ];
}
function coincidentEllipseIntersection(first, second, offset) {
    const left = ellipseParameters(first), right = ellipseParameters(second), rightStart = right.start + offset;
    const leftIntervals = circularIntervals(left.start, left.span), rightIntervals = circularIntervals(rightStart, right.span);
    for (const a of leftIntervals)for (const b of rightIntervals)if (Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 1e-10) return {
        kind: 'overlap',
        points: [],
        infinite: true
    };
    const points = [];
    for (const parameter of [
        left.start,
        left.start + left.span,
        rightStart,
        rightStart + right.span
    ]){
        if (!(left.full || parameterOnEllipse(parameter, left.start, left.span)) || !(right.full || parameterOnEllipse(parameter, rightStart, right.span))) continue;
        const point = ellipsePointAt(first, parameter);
        if (!points.some((value)=>distance2(value, point) <= 1e-9)) points.push(point);
    }
    return {
        kind: points.length ? 'point' : 'none',
        points
    };
}
function ellipseEllipseIntersection(first, second) {
    const coincidentOffset = coincidentEllipseOffset(first.payload, second.payload);
    if (coincidentOffset !== null) return coincidentEllipseIntersection(first.payload, second.payload, coincidentOffset);
    const secondDomain = ellipseParameters(second.payload), secondCenter = point3(second.payload.center);
    const derivativeAt = (parameter)=>{
        const basis = ellipseBasis(first.payload), sine = Math.sin(parameter), cosine = Math.cos(parameter);
        return [
            -basis.major[0] * sine + basis.minor[0] * cosine,
            -basis.major[1] * sine + basis.minor[1] * cosine
        ];
    };
    const evaluate = (parameter)=>{
        const local = ellipseLocalCoordinates(second.payload, ellipsePointAt(first.payload, parameter));
        return local[0] * local[0] + local[1] * local[1] - 1;
    };
    const derivative = (parameter)=>{
        const point = ellipsePointAt(first.payload, parameter), local = ellipseLocalCoordinates(second.payload, point);
        const tangent = derivativeAt(parameter), localTangent = ellipseLocalCoordinates(second.payload, add2(secondCenter, tangent));
        return 2 * (local[0] * localTangent[0] + local[1] * localTangent[1]);
    };
    const points = ellipseParameterRoots(first.payload, evaluate, derivative).flatMap((parameter)=>{
        const point = ellipsePointAt(first.payload, parameter), local = ellipseLocalCoordinates(second.payload, point), secondParameter = Math.atan2(local[1], local[0]);
        return secondDomain.full || parameterOnEllipse(secondParameter, secondDomain.start, secondDomain.span) ? [
            point
        ] : [];
    });
    return {
        kind: points.length ? 'point' : 'none',
        points
    };
}
function intersectionPrimitiveDistance(cursor, primitive) {
    if (primitive.kind === 'ellipse') return ellipseBoxDistance(cursor, primitive.payload);
    if (primitive.kind === 'spline') return splineBoxDistance(cursor, primitive.payload);
    return nearestOnPrimitive(cursor, primitive).distance;
}
function intersectionPrimitiveBounds(primitive) {
    if (primitive.kind === 'ellipse') {
        const payload = primitive.payload, center = point3(payload.center), major = point3(payload.majorAxis), ratio = Number(payload.ratio);
        const extentX = Math.hypot(major[0], major[1] * ratio), extentY = Math.hypot(major[1], major[0] * ratio);
        return [
            center[0] - extentX,
            center[1] - extentY,
            center[0] + extentX,
            center[1] + extentY
        ];
    }
    if (primitive.kind === 'spline') {
        const controls = primitive.payload.controlPoints?.map(point3) ?? [];
        if (!controls.length) return null;
        return [
            Math.min(...controls.map((point)=>point[0])),
            Math.min(...controls.map((point)=>point[1])),
            Math.max(...controls.map((point)=>point[0])),
            Math.max(...controls.map((point)=>point[1]))
        ];
    }
    if (primitive.kind === 'circle' || primitive.kind === 'arc') {
        const center = point3(primitive.center);
        return [
            center[0] - primitive.radius,
            center[1] - primitive.radius,
            center[0] + primitive.radius,
            center[1] + primitive.radius
        ];
    }
    if (primitive.mode !== 'segment') return null;
    const start = point3(primitive.start), end = point3(primitive.end);
    return [
        Math.min(start[0], end[0]),
        Math.min(start[1], end[1]),
        Math.max(start[0], end[0]),
        Math.max(start[1], end[1])
    ];
}
function finiteBoundsOverlap(first, second) {
    const a = intersectionPrimitiveBounds(first), b = intersectionPrimitiveBounds(second);
    return !a || !b || a[0] <= b[2] + 1e-10 && a[2] + 1e-10 >= b[0] && a[1] <= b[3] + 1e-10 && a[3] + 1e-10 >= b[1];
}
function primitiveIntersection(a, b, splineBudget = {
    remaining: MAX_SPLINE_INTERSECTION_WORK
}) {
    let result;
    if (a.kind === 'spline' || b.kind === 'spline') {
        if (a.kind === 'spline' && b.kind === 'spline') {
            const [first, second] = a.entityId.localeCompare(b.entityId) <= 0 ? [
                a,
                b
            ] : [
                b,
                a
            ];
            return splineSplineIntersection(first, second, splineBudget);
        }
        const spline = a.kind === 'spline' ? a : b.kind === 'spline' ? b : null;
        const line = a.kind === 'line' ? a : b.kind === 'line' ? b : null;
        const circle = a.kind === 'circle' || a.kind === 'arc' ? a : b.kind === 'circle' || b.kind === 'arc' ? b : null;
        const ellipse = a.kind === 'ellipse' ? a : b.kind === 'ellipse' ? b : null;
        if (spline && line) return splineLineIntersection(spline, line, splineBudget);
        if (spline && circle) return splineCircleIntersection(spline, circle, splineBudget);
        return spline && ellipse ? splineEllipseIntersection(spline, ellipse, splineBudget) : {
            kind: 'unsupported',
            points: []
        };
    } else if (a.kind === 'ellipse' || b.kind === 'ellipse') {
        const ellipse = a.kind === 'ellipse' ? a : b.kind === 'ellipse' ? b : null;
        const line = a.kind === 'line' ? a : b.kind === 'line' ? b : null;
        const circle = a.kind === 'circle' || a.kind === 'arc' ? a : b.kind === 'circle' || b.kind === 'arc' ? b : null;
        if (ellipse && line) return ellipseLineIntersection(ellipse, line);
        if (ellipse && circle) return ellipseCircleIntersection(ellipse, circle);
        return a.kind === 'ellipse' && b.kind === 'ellipse' ? ellipseEllipseIntersection(a, b) : {
            kind: 'unsupported',
            points: []
        };
    } else if (a.kind === 'line' && b.kind === 'line') result = intersectLineLine2(a.start, a.end, b.start, b.end, {
        modeA: a.mode,
        modeB: b.mode
    });
    else if (a.kind === 'line' && (b.kind === 'circle' || b.kind === 'arc')) result = intersectLineCircle2(a.start, a.end, b.center, b.radius, {
        mode: a.mode
    });
    else if (b.kind === 'line' && (a.kind === 'circle' || a.kind === 'arc')) result = intersectLineCircle2(b.start, b.end, a.center, a.radius, {
        mode: b.mode
    });
    else {
        const left = a, right = b;
        result = intersectCircleCircle2(left.center, left.radius, right.center, right.radius);
    }
    return {
        ...result,
        points: (result.points ?? []).filter((point)=>accepts(a, point) && accepts(b, point))
    };
}
function intersectionCandidates(entities, cursor, radius, maxPairs) {
    const primitives = [];
    for (const entity of entities){
        if (entity.type === 'ELLIPSE') primitives.push({
            kind: 'ellipse',
            payload: entity.payload,
            entityId: entity.id
        });
        else if (entity.type === 'SPLINE') primitives.push({
            kind: 'spline',
            payload: entity.payload,
            entityId: entity.id
        });
        else primitives.push(...primitiveSegments(entity));
    }
    const ordered = primitives.map((primitive, order)=>({
            primitive,
            order,
            distance: intersectionPrimitiveDistance(cursor, primitive)
        })).filter((value)=>value.distance <= radius).sort((a, b)=>a.distance - b.distance || a.order - b.order).map((value)=>value.primitive);
    const result = [];
    let pairs = 0;
    const splineBudget = {
        remaining: MAX_SPLINE_INTERSECTION_WORK
    };
    pairSearch: for(let left = 0; left < ordered.length; left += 1)for(let right = left + 1; right < ordered.length; right += 1){
        const a = ordered[left], b = ordered[right];
        if (a.entityId === b.entityId) continue;
        if (!finiteBoundsOverlap(a, b)) continue;
        if (pairs >= maxPairs) break pairSearch;
        pairs += 1;
        for (const point of primitiveIntersection(a, b, splineBudget).points)result.push({
            mode: 'intersection',
            point: point3(point),
            entityIds: [
                a.entityId,
                b.entityId
            ],
            distance: distance2(cursor, point)
        });
    }
    return result;
}
const SNAP_BLOCK = 32;
const snapBounds = new WeakMap();
function curveSnapBox(entity) {
    const polyline = entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE';
    if (!polyline && entity.type !== 'ARC' && entity.type !== 'CIRCLE') return null;
    let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
    try {
        if (polyline) {
            for (const vertex of entity.payload.vertices ?? []){
                const [x, y] = point3(vertexPoint(vertex));
                left = Math.min(left, x);
                bottom = Math.min(bottom, y);
                right = Math.max(right, x);
                top = Math.max(top, y);
            }
        }
        for (const primitive of primitiveSegments(entity)){
            const box = intersectionPrimitiveBounds(primitive);
            if (!box) return null;
            if (primitive.kind === 'line' && Math.max(box[2] - box[0], box[3] - box[1]) <= 1e-4) return null;
            left = Math.min(left, box[0]);
            bottom = Math.min(bottom, box[1]);
            right = Math.max(right, box[2]);
            top = Math.max(top, box[3]);
        }
    } catch  {
        return null;
    }
    const scale = Math.max(1, Math.abs(left), Math.abs(bottom), Math.abs(right), Math.abs(top));
    if (!(scale <= 1e100) || left > right || bottom > top) return null;
    const pad = Math.max(right - left, top - bottom) * 1e-12 + scale * Number.EPSILON * 32;
    return [
        left - pad,
        bottom - pad,
        right + pad,
        top + pad
    ];
}
const building = new WeakMap();
function buildingBounds(entities) {
    let entry = building.get(entities);
    if (!entry) {
        const n = entities.length;
        entry = {
            boxes: new Float64Array(4 * (n + Math.ceil(n / SNAP_BLOCK))),
            next: 0
        };
        building.set(entities, entry);
    }
    return entry;
}
function advanceBounds(entities, entry, stop) {
    const { boxes } = entry, n = entities.length;
    for(let start = entry.next; start < stop; start += SNAP_BLOCK){
        const block = 4 * (n + start / SNAP_BLOCK);
        let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
        const end = Math.min(n, start + SNAP_BLOCK);
        for(let i = start; i < end; i++){
            const e = entities[i], offset = 4 * i;
            let x0 = -Infinity, y0 = -Infinity, x1 = Infinity, y1 = Infinity;
            if (e.type === 'LINE') {
                const { start: a, end: b } = e.payload;
                if (Array.isArray(a) && Array.isArray(b)) {
                    const x = a[0], y = a[1], u = b[0], v = b[1];
                    const scale = Math.max(1, Math.abs(x), Math.abs(y), Math.abs(u), Math.abs(v));
                    const span = Math.max(Math.abs(x - u), Math.abs(y - v));
                    if (scale <= 1e100 && span > 1e-4) {
                        const pad = span * 1e-12 + scale * Number.EPSILON * 16;
                        x0 = Math.min(x, u) - pad;
                        y0 = Math.min(y, v) - pad;
                        x1 = Math.max(x, u) + pad;
                        y1 = Math.max(y, v) + pad;
                    }
                }
            } else if (e.type === 'POINT' || insertionTypes.has(e.type)) {
                const p = e.payload.position;
                if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && (p[2] === undefined || Number.isFinite(p[2]))) {
                    x0 = x1 = p[0];
                    y0 = y1 = p[1];
                }
            } else {
                const box = curveSnapBox(e);
                if (box) [x0, y0, x1, y1] = box;
            }
            boxes[offset] = x0;
            boxes[offset + 1] = y0;
            boxes[offset + 2] = x1;
            boxes[offset + 3] = y1;
            left = Math.min(left, x0);
            bottom = Math.min(bottom, y0);
            right = Math.max(right, x1);
            top = Math.max(top, y1);
        }
        boxes[block] = left;
        boxes[block + 1] = bottom;
        boxes[block + 2] = right;
        boxes[block + 3] = top;
        entry.next = end;
    }
    if (entry.next === n) {
        snapBounds.set(entities, boxes);
        building.delete(entities);
    }
}
export async function prepareSnapIndex(document, options = {}) {
    const { signal } = options;
    signal?.throwIfAborted();
    const revision = document.revision;
    const entities = document.listEntities({
        ownerId: options.spaceId ?? document.spaces.modelSpaceId
    });
    if (entities.length < 256 || !Object.isFrozen(entities)) return false;
    if (snapBounds.has(entities)) return true;
    const entry = buildingBounds(entities);
    while(entry.next < entities.length){
        signal?.throwIfAborted();
        if (document.revision !== revision) return false;
        const start = performance.now();
        do {
            advanceBounds(entities, entry, Math.min(entities.length, entry.next + SNAP_BLOCK * 8));
        }while (entry.next < entities.length && performance.now() - start < 4)
        if (entry.next < entities.length) await yieldImportTask();
    }
    signal?.throwIfAborted();
    return document.revision === revision;
}
function nearSnapEntities(entities, [x, y], radius) {
    if (!Number.isFinite(radius) || entities.length < 256 || !Object.isFrozen(entities) || Math.abs(x) > 1e100 || Math.abs(y) > 1e100) return entities;
    let boxes = snapBounds.get(entities);
    if (!boxes) {
        const entry = buildingBounds(entities);
        advanceBounds(entities, entry, entities.length);
        boxes = entry.boxes;
    }
    const r = radius + Math.max(1, radius, Math.abs(x), Math.abs(y)) * Number.EPSILON * 16;
    const left = x - r, bottom = y - r, right = x + r, top = y + r;
    const outside = (i)=>boxes[4 * i] > right || boxes[4 * i + 1] > top || boxes[4 * i + 2] < left || boxes[4 * i + 3] < bottom;
    const result = [];
    for(let start = 0; start < entities.length; start += SNAP_BLOCK){
        if (outside(entities.length + start / SNAP_BLOCK)) continue;
        const end = Math.min(entities.length, start + SNAP_BLOCK);
        for(let i = start; i < end; i++)if (!outside(i)) result.push(entities[i]);
    }
    return result;
}
export function findSnapCandidates(document, cursorInput, options = {}) {
    if (!document?.listEntities) throw new KJValidationError('Snapping requires a KJDocument');
    const cursor = vec2(cursorInput, 'cursor');
    const radius = Number(options.radius ?? Infinity);
    if (!(radius > 0)) throw new KJValidationError('Snap radius must be positive');
    const modes = new Set((options.modes ?? KJ_SNAP_MODES).map((value)=>String(value).toLowerCase()));
    for (const mode of modes)if (!KJ_SNAP_MODES.includes(mode)) throw new KJValidationError(`Unsupported snap mode: ${mode}`);
    const reference = options.referencePoint === undefined ? null : vec2(options.referencePoint, 'referencePoint');
    const spaceId = options.spaceId === undefined ? document.spaces.modelSpaceId : String(options.spaceId);
    if (!spaceId) throw new KJValidationError('Snap spaceId must be a non-empty string');
    const allowed = options.entityIds ? new Set(options.entityIds.map(String)) : null;
    const excluded = options.excludeEntityIds?.length ? new Set(options.excludeEntityIds.map(String)) : null;
    const layers = new Map(document.getTable('layers')?.records.map((layer)=>[
            layer.id,
            layer.payload
        ]) ?? []);
    const scene = takeSnapScene(cursorInput);
    const extremeReference = reference && (Math.abs(reference[0]) > 1e100 || Math.abs(reference[1]) > 1e100);
    let nearby = null;
    if (scene && !extremeReference && Number.isFinite(radius) && Math.max(Math.abs(cursor[0]), Math.abs(cursor[1])) <= 1e100) {
        const [x, y] = cursor;
        const r = radius + Math.max(1, radius, Math.abs(x), Math.abs(y)) * Number.EPSILON * 16;
        if (Number.isFinite(r)) nearby = scene.snapCandidates(document, spaceId, [
            x - r,
            y - r,
            x + r,
            y + r
        ]);
    }
    if (nearby === null) {
        const source = document.listEntities({
            ownerId: spaceId
        });
        nearby = extremeReference ? source : nearSnapEntities(source, cursor, radius);
    }
    const entities = nearby.filter((entity)=>{
        if (allowed && !allowed.has(entity.id) || excluded?.has(entity.id) || entity.payload.visible === false) return false;
        const layer = layers.get(String(entity.payload.layerId ?? ''));
        return layer?.visible !== false && layer?.frozen !== true;
    });
    let candidates = entities.flatMap((entity)=>baseCandidates(entity, modes, cursor, reference, radius)).map((candidate)=>({
            ...candidate,
            distance: candidate.distance ?? distance2(cursor, candidate.point)
        }));
    if (modes.has('intersection')) {
        const maxIntersectionPairs = Number(options.maxIntersectionPairs ?? 10000);
        if (!Number.isSafeInteger(maxIntersectionPairs) || maxIntersectionPairs <= 0) throw new KJValidationError('maxIntersectionPairs must be a positive safe integer');
        candidates.push(...intersectionCandidates(entities, cursor, radius, maxIntersectionPairs).map((candidate)=>({
                ...candidate,
                distance: candidate.distance ?? distance2(cursor, candidate.point)
            })));
    }
    candidates = candidates.filter((candidate)=>candidate.distance <= radius);
    if (candidates.some((candidate)=>candidate.mode !== 'nearest')) candidates = candidates.filter((candidate)=>candidate.mode !== 'nearest');
    candidates.sort((a, b)=>a.distance - b.distance || KJ_SNAP_MODES.indexOf(a.mode) - KJ_SNAP_MODES.indexOf(b.mode));
    const unique = [];
    for (const candidate of candidates){
        const duplicate = unique.some((value)=>value.mode === candidate.mode && distance2(value.point, candidate.point) <= 1e-9 && value.entityIds.join('|') === candidate.entityIds.join('|'));
        if (!duplicate) unique.push(Object.freeze({
            ...candidate,
            point: Object.freeze(candidate.point),
            entityIds: Object.freeze(candidate.entityIds)
        }));
    }
    return Object.freeze(unique);
}
export function findBestSnap(document, cursor, options = {}) {
    return findSnapCandidates(document, cursor, options)[0] ?? null;
}
export function nearestPointOnEntity2(entity, pointInput) {
    const point = vec2(pointInput, 'point');
    if (entity?.type === 'ELLIPSE') {
        const nearest = nearestOnEllipse(point, entity.payload);
        return Object.freeze({
            point: Object.freeze(point3(nearest.point)),
            distance: nearest.distance,
            parameter: nearest.parameter ?? null,
            segmentIndex: null
        });
    }
    if (entity?.type === 'SPLINE') {
        const nearest = nearestOnSpline(point, entity.payload);
        return Object.freeze({
            point: Object.freeze(point3(nearest.point)),
            distance: nearest.distance,
            parameter: nearest.parameter ?? null,
            segmentIndex: null
        });
    }
    const candidates = primitiveSegments(entity).map((primitive)=>({
            ...nearestOnPrimitive(point, primitive),
            primitive
        }));
    candidates.sort((a, b)=>a.distance - b.distance);
    const nearest = candidates[0];
    if (!nearest) throw new KJValidationError(`Nearest-point query is not implemented for ${entity?.type ?? 'unknown entity'}`);
    return Object.freeze({
        point: Object.freeze(point3(nearest.point)),
        distance: nearest.distance,
        parameter: nearest.parameter ?? null,
        segmentIndex: nearest.primitive.segmentIndex ?? null
    });
}
export function intersectEntityPair2(first, second) {
    if (!first || !second || first.id === second.id) throw new KJValidationError('Intersection query requires two different entities');
    const primitives = (entity)=>entity.type === 'ELLIPSE' ? [
            {
                kind: 'ellipse',
                payload: entity.payload,
                entityId: entity.id
            }
        ] : entity.type === 'SPLINE' ? [
            {
                kind: 'spline',
                payload: entity.payload,
                entityId: entity.id
            }
        ] : primitiveSegments(entity);
    const left = primitives(first), right = primitives(second);
    if (!left.length || !right.length) throw new KJValidationError(`Intersection query is not implemented for ${first.type}/${second.type}`);
    const points = [];
    let overlap = false, infinite = false;
    const splineBudget = {
        remaining: MAX_SPLINE_INTERSECTION_WORK
    };
    for (const a of left)for (const b of right){
        const result = primitiveIntersection(a, b, splineBudget);
        overlap ||= result.kind === 'overlap';
        infinite ||= Boolean(result.infinite);
        for (const point of result.points)if (!points.some((candidate)=>distance2(candidate, point) <= 1e-9)) points.push(point3(point));
    }
    return Object.freeze({
        kind: overlap ? 'overlap' : points.length ? 'point' : 'none',
        points: Object.freeze(points.map((point)=>Object.freeze(point))),
        infinite
    });
}
