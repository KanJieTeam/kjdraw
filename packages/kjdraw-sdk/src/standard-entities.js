// Generated from standard-entities.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
import { clone, normalizeName } from './utils.js';
import { length2, vec2 } from './geometry/vector2.js';
import { normalizeDimensionAssociations } from './dimension-associations.js';
import { normalizeHatchSplineEdge } from './geometry/hatch-boundary.js';
export const KJ_ENTITY_CONTRACT_VERSION = 1;
const STANDARD = new Set([
    'LINE',
    'RAY',
    'XLINE',
    'POINT',
    'CIRCLE',
    'ARC',
    'LWPOLYLINE',
    'POLYLINE',
    'ELLIPSE',
    'SPLINE',
    'TEXT',
    'MTEXT',
    'ATTDEF',
    'ATTRIB',
    'INSERT',
    'IMAGE',
    'HATCH',
    'LEADER',
    'MLEADER',
    'DIMENSION',
    'TOLERANCE',
    'VIEWPORT',
    'WIPEOUT',
    'REVISION_CLOUD',
    'SOLID',
    'TRACE',
    'TABLE',
    'PROXY_ENTITY',
    'SOLID3D'
]);
function normalizeHatchEdge(edge, loopIndex, edgeIndex) {
    if (!edge || typeof edge !== 'object' || Array.isArray(edge)) throw new KJValidationError(`Hatch edge ${loopIndex}.${edgeIndex} must be an object`);
    const value = edge, type = normalizeName(value.type);
    if (type === 'SPLINE' && !Array.isArray(value.rawTags)) return {
        ...clone(value),
        ...normalizeHatchSplineEdge(value, `Hatch edge ${loopIndex}.${edgeIndex}`)
    };
    if (type !== 'ELLIPSE' || Array.isArray(value.rawTags)) return clone(value);
    const ratio = positive(value.ratio, `boundaryLoops[${loopIndex}].edges[${edgeIndex}].ratio`);
    if (ratio > 1) throw new KJValidationError(`Hatch ellipse edge ${loopIndex}.${edgeIndex} ratio cannot exceed 1`);
    return {
        ...clone(value),
        type,
        center: point3(value.center, `boundaryLoops[${loopIndex}].edges[${edgeIndex}].center`),
        majorAxis: vector3(value.majorAxis, `boundaryLoops[${loopIndex}].edges[${edgeIndex}].majorAxis`),
        ratio,
        startAngle: finite(value.startAngle ?? 0, `boundaryLoops[${loopIndex}].edges[${edgeIndex}].startAngle`),
        endAngle: finite(value.endAngle ?? Math.PI * 2, `boundaryLoops[${loopIndex}].edges[${edgeIndex}].endAngle`),
        counterClockwise: value.counterClockwise !== false
    };
}
export function listStandardEntityTypes() {
    return Object.freeze([
        ...STANDARD
    ]);
}
function finite(value, label) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) throw new KJValidationError(`${label} must be finite`);
    return numeric;
}
function positive(value, label, { allowZero = false } = {}) {
    const numeric = finite(value, label);
    if (allowZero ? numeric < 0 : numeric <= 0) throw new KJValidationError(`${label} must be ${allowZero ? 'non-negative' : 'positive'}`);
    return numeric;
}
function positiveInteger(value, label) {
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || numeric < 1) throw new KJValidationError(`${label} must be a positive integer`);
    return numeric;
}
function point3(value, label) {
    const [x, y] = vec2(value, label);
    const candidate = Array.isArray(value) ? value[2] ?? 0 : value && typeof value === 'object' ? value.z ?? 0 : 0;
    const z = finite(candidate, `${label}.z`);
    return [
        x,
        y,
        z
    ];
}
function vector3(value, label) {
    const result = point3(value, label);
    if (length2(result) <= 1e-15 && Math.abs(result[2]) <= 1e-15) throw new KJValidationError(`${label} cannot be zero`);
    return result;
}
function base(payload) {
    const result = {
        ...clone(payload),
        contractVersion: KJ_ENTITY_CONTRACT_VERSION
    };
    if (payload.linetypeScale != null) result.linetypeScale = positive(payload.linetypeScale, 'linetypeScale');
    return result;
}
function nativeTextFields(payload) {
    const integer = (value, name, maximum)=>{
        const result = finite(value ?? 0, name);
        if (!Number.isInteger(result) || result < 0 || result > maximum) throw new KJValidationError(`${name} is outside its native text range`);
        return result;
    };
    return {
        ...payload.widthFactor == null ? {} : {
            widthFactor: positive(payload.widthFactor, 'widthFactor')
        },
        generationFlags: integer(payload.generationFlags, 'generationFlags', 0xffff),
        horizontalAlignment: integer(payload.horizontalAlignment, 'horizontalAlignment', 5),
        verticalAlignment: integer(payload.verticalAlignment, 'verticalAlignment', 3),
        ...payload.obliqueAngle == null ? {} : {
            obliqueAngle: finite(payload.obliqueAngle, 'obliqueAngle')
        }
    };
}
function optionalObjectId(value, label) {
    if (value == null) return null;
    if (typeof value !== 'string' || !value.trim()) throw new KJValidationError(`${label} must be a non-empty object id`);
    return value;
}
function normalizeVertex(vertex, index) {
    if (Array.isArray(vertex)) return {
        point: point3(vertex, `vertices[${index}]`),
        bulge: 0,
        startWidth: 0,
        endWidth: 0
    };
    const value = vertex && typeof vertex === 'object' ? vertex : {};
    return {
        ...clone(value),
        point: point3(value.point, `vertices[${index}].point`),
        bulge: finite(value.bulge ?? 0, `vertices[${index}].bulge`),
        startWidth: positive(value.startWidth ?? 0, `vertices[${index}].startWidth`, {
            allowZero: true
        }),
        endWidth: positive(value.endWidth ?? 0, `vertices[${index}].endWidth`, {
            allowZero: true
        })
    };
}
function normalizePolyline(payload) {
    const source = payload.vertices ?? payload.points;
    if (!Array.isArray(source) || source.length < 2) throw new KJValidationError('Polyline requires at least two vertices');
    return {
        ...base(payload),
        vertices: source.map(normalizeVertex),
        closed: Boolean(payload.closed),
        elevation: finite(payload.elevation ?? 0, 'elevation')
    };
}
function wipeoutWorldPoint(position, uVector, vVector, clip) {
    return [
        position[0] + uVector[0] * (clip[0] + .5) + vVector[0] * (.5 - clip[1]),
        position[1] + uVector[1] * (clip[0] + .5) + vVector[1] * (.5 - clip[1]),
        position[2] + uVector[2] * (clip[0] + .5) + vVector[2] * (.5 - clip[1])
    ];
}
function normalizeWipeout(payload) {
    const flags = finite(payload.flags ?? 7, 'flags');
    if (!Number.isInteger(flags) || flags < 0 || flags > 15) throw new KJValidationError('WIPEOUT flags must use only bits 1, 2, 4 and 8');
    const boolean = (value, fallback, label)=>{
        if (value == null) return fallback;
        if (typeof value !== 'boolean') throw new KJValidationError(`WIPEOUT ${label} must be boolean`);
        return value;
    };
    const percent = (value, fallback, label)=>{
        const result = finite(value ?? fallback, label);
        if (!Number.isInteger(result) || result < 0 || result > 100) throw new KJValidationError(`WIPEOUT ${label} must be an integer from 0 to 100`);
        return result;
    };
    const display = {
        flags,
        clipping: boolean(payload.clipping, true, 'clipping'),
        brightness: percent(payload.brightness, 50, 'brightness'),
        contrast: percent(payload.contrast, 50, 'contrast'),
        fade: percent(payload.fade, 0, 'fade'),
        clipMode: boolean(payload.clipMode, false, 'clipMode')
    };
    const hasExplicit = payload.position != null || payload.uVector != null || payload.vVector != null || payload.clipBoundary != null || payload.boundaryType != null;
    if (!hasExplicit) {
        const normalized = normalizePolyline({
            ...payload,
            closed: true
        });
        const vertices = normalized.vertices;
        if (vertices.length > 128) throw new KJValidationError('WIPEOUT supports at most 128 boundary vertices');
        const points = vertices.map((vertex)=>vertex.point);
        const area = points.length === 2 ? Math.abs((points[1][0] - points[0][0]) * (points[1][1] - points[0][1])) : Math.abs(points.reduce((sum, point, index)=>{
            const next = points[(index + 1) % points.length];
            return sum + point[0] * next[1] - next[0] * point[1];
        }, 0));
        if (area <= 1e-15) throw new KJValidationError('WIPEOUT boundary must span a nonzero area');
        return {
            ...normalized,
            ...display
        };
    }
    if (payload.position == null || payload.uVector == null || payload.vVector == null || !Array.isArray(payload.clipBoundary)) throw new KJValidationError('WIPEOUT explicit clipping requires position, uVector, vVector and clipBoundary');
    const position = point3(payload.position, 'position'), uVector = vector3(payload.uVector, 'uVector'), vVector = vector3(payload.vVector, 'vVector');
    const cross = [
        uVector[1] * vVector[2] - uVector[2] * vVector[1],
        uVector[2] * vVector[0] - uVector[0] * vVector[2],
        uVector[0] * vVector[1] - uVector[1] * vVector[0]
    ];
    if (Math.hypot(...cross) <= 1e-15) throw new KJValidationError('WIPEOUT uVector and vVector must span a nonzero plane');
    if (payload.clipBoundary.length < 2 || payload.clipBoundary.length > 128) throw new KJValidationError('WIPEOUT clipBoundary requires 2 to 128 points');
    const clipBoundary = payload.clipBoundary.map((value, index)=>point3(value, `clipBoundary[${index}]`));
    if (clipBoundary.some((point)=>Math.abs(point[2]) > 1e-15)) throw new KJValidationError('WIPEOUT clipBoundary must be two-dimensional');
    const boundaryType = finite(payload.boundaryType ?? (clipBoundary.length === 2 ? 1 : 2), 'boundaryType');
    if (!Number.isInteger(boundaryType) || ![
        1,
        2
    ].includes(boundaryType)) throw new KJValidationError('WIPEOUT boundaryType must be 1 or 2');
    if (boundaryType === 1 && clipBoundary.length !== 2) throw new KJValidationError('WIPEOUT rectangular clipBoundary requires exactly 2 points');
    if (boundaryType === 2 && clipBoundary.length < 3) throw new KJValidationError('WIPEOUT polygonal clipBoundary requires at least 3 points');
    let worldClips = clipBoundary;
    if (boundaryType === 1) {
        const [a, b] = clipBoundary;
        if (Math.abs(a[0] - b[0]) <= 1e-15 || Math.abs(a[1] - b[1]) <= 1e-15) throw new KJValidationError('WIPEOUT rectangular clipBoundary must span a nonzero area');
        worldClips = [
            a,
            [
                b[0],
                a[1],
                0
            ],
            b,
            [
                a[0],
                b[1],
                0
            ]
        ];
    } else {
        const area = Math.abs(clipBoundary.reduce((sum, point, index)=>{
            const next = clipBoundary[(index + 1) % clipBoundary.length];
            return sum + point[0] * next[1] - next[0] * point[1];
        }, 0));
        if (area <= 1e-15) throw new KJValidationError('WIPEOUT polygonal clipBoundary must span a nonzero area');
    }
    const vertices = worldClips.map((clip, index)=>normalizeVertex(wipeoutWorldPoint(position, uVector, vVector, clip), index));
    return {
        ...base(payload),
        ...display,
        position,
        uVector,
        vVector,
        clipBoundary,
        boundaryType,
        vertices,
        closed: true,
        elevation: 0
    };
}
function normalizeHatch(payload) {
    if (!Array.isArray(payload.boundaryLoops) || !payload.boundaryLoops.length) throw new KJValidationError('Hatch requires at least one boundary loop');
    const loops = payload.boundaryLoops.map((loop, loopIndex)=>{
        const value = {
            ...clone(loop),
            external: loop.external !== false
        };
        const hasVertices = Array.isArray(loop.vertices) && loop.vertices.length > 0;
        const hasEdges = Array.isArray(loop.edges) && loop.edges.length > 0;
        if (hasVertices === hasEdges) throw new KJValidationError(`Hatch loop ${loopIndex} requires exactly one non-empty vertices or edges boundary`);
        if (hasVertices) value.vertices = loop.vertices.map((vertex, index)=>normalizeVertex(vertex, `${loopIndex}.${index}`));
        if (hasEdges) value.edges = loop.edges.map((edge, edgeIndex)=>normalizeHatchEdge(edge, loopIndex, edgeIndex));
        return value;
    });
    const patternName = String(payload.patternName ?? 'SOLID');
    return {
        ...base(payload),
        boundaryLoops: loops,
        patternName,
        patternScale: positive(payload.patternScale ?? 1, 'patternScale'),
        patternAngle: finite(payload.patternAngle ?? 0, 'patternAngle'),
        solid: Boolean(payload.solid ?? normalizeName(patternName) === 'SOLID')
    };
}
export function isStandardEntityType(type) {
    return STANDARD.has(normalizeName(type));
}
function lineGeometry(payload) {
    const start = point3(payload.start, 'start'), end = point3(payload.end, 'end');
    const degenerate = length2([
        end[0] - start[0],
        end[1] - start[1]
    ]) <= 1e-15 && Math.abs(end[2] - start[2]) <= 1e-15;
    return {
        start,
        end,
        degenerate
    };
}
function circleGeometry(payload) {
    return {
        center: point3(payload.center, 'center'),
        radius: positive(payload.radius, 'radius'),
        normal: vector3(payload.normal ?? [
            0,
            0,
            1
        ], 'normal')
    };
}
function textGeometry(payload) {
    return {
        ...nativeTextFields(payload),
        position: point3(payload.position, 'position'),
        alignmentPoint: payload.alignmentPoint && point3(payload.alignmentPoint, 'alignmentPoint'),
        text: String(payload.text ?? ''),
        height: positive(payload.height ?? 2.5, 'height'),
        rotation: finite(payload.rotation ?? 0, 'rotation'),
        styleId: payload.styleId == null ? null : String(payload.styleId)
    };
}
function mtextGeometry(payload) {
    const attachmentPoint = finite(payload.attachmentPoint ?? 1, 'attachmentPoint');
    if (!Number.isInteger(attachmentPoint) || attachmentPoint < 1 || attachmentPoint > 9) throw new KJValidationError('attachmentPoint is outside its native MTEXT range');
    return {
        position: point3(payload.position, 'position'),
        alignmentPoint: payload.alignmentPoint && point3(payload.alignmentPoint, 'alignmentPoint'),
        text: String(payload.text ?? ''),
        height: positive(payload.height ?? 2.5, 'height'),
        rotation: finite(payload.rotation ?? 0, 'rotation'),
        attachmentPoint,
        ...payload.width == null ? {} : {
            width: positive(payload.width, 'width')
        },
        styleId: payload.styleId == null ? null : String(payload.styleId)
    };
}
function attribGeometry(payload, normalizedType) {
    return {
        ...nativeTextFields(payload),
        ...normalizedType === 'ATTRIB' ? {
            parentInsertId: optionalObjectId(payload.parentInsertId, 'parentInsertId')
        } : {},
        position: point3(payload.position, 'position'),
        alignmentPoint: payload.alignmentPoint && point3(payload.alignmentPoint, 'alignmentPoint'),
        text: String(payload.text ?? ''),
        tag: String(payload.tag ?? ''),
        prompt: String(payload.prompt ?? ''),
        flags: Math.trunc(finite(payload.flags ?? 0, 'flags')),
        height: positive(payload.height ?? 2.5, 'height'),
        rotation: finite(payload.rotation ?? 0, 'rotation'),
        styleId: payload.styleId == null ? null : String(payload.styleId),
        lockPosition: Boolean(payload.lockPosition)
    };
}
function insertGeometry(payload, attributes) {
    if (!payload.blockRecordId) throw new KJValidationError('Block insert requires blockRecordId');
    const scale = Array.isArray(payload.scale) ? payload.scale.map((value, index)=>finite(value, `scale[${index}]`)) : [
        finite(payload.scale ?? 1, 'scale'),
        finite(payload.scale ?? 1, 'scale'),
        finite(payload.scale ?? 1, 'scale')
    ];
    if (scale.length !== 3 || scale.some((value)=>Math.abs(value) <= 1e-15)) throw new KJValidationError('Block insert scale must contain three non-zero values');
    const attributeIds = payload.attributeIds ?? [];
    if (!Array.isArray(attributeIds) || attributeIds.some((id)=>typeof id !== 'string' || !id.trim()) || new Set(attributeIds).size !== attributeIds.length) throw new KJValidationError('INSERT attributeIds must contain unique non-empty object ids');
    return {
        blockRecordId: String(payload.blockRecordId),
        position: point3(payload.position ?? [
            0,
            0,
            0
        ], 'position'),
        scale,
        rotation: finite(payload.rotation ?? 0, 'rotation'),
        attributes: attributes ?? {},
        attributeIds: [
            ...attributeIds
        ],
        sequenceEndId: optionalObjectId(payload.sequenceEndId, 'sequenceEndId')
    };
}
export function validateImportedPayload(type, payload) {
    if (payload.linetypeScale != null) positive(payload.linetypeScale, 'linetypeScale');
    switch(type){
        case 'LINE':
            lineGeometry(payload);
            break;
        case 'CIRCLE':
            circleGeometry(payload);
            break;
        case 'TEXT':
            textGeometry(payload);
            break;
        case 'MTEXT':
            mtextGeometry(payload);
            break;
        case 'ATTDEF':
        case 'ATTRIB':
            attribGeometry(payload, type);
            break;
        case 'INSERT':
            insertGeometry(payload);
            break;
        default:
            normalizeStandardEntityPayload(type, payload);
    }
}
export function normalizeStandardEntityPayload(type, input = {}) {
    const normalizedType = normalizeName(type);
    const payload = input;
    if (!STANDARD.has(normalizedType)) return clone(payload);
    switch(normalizedType){
        case 'LINE':
            return {
                ...base(payload),
                ...lineGeometry(payload)
            };
        case 'RAY':
        case 'XLINE':
            return {
                ...base(payload),
                origin: point3(payload.origin, 'origin'),
                direction: vector3(payload.direction, 'direction')
            };
        case 'POINT':
            return {
                ...base(payload),
                position: point3(payload.position, 'position')
            };
        case 'CIRCLE':
            return {
                ...base(payload),
                ...circleGeometry(payload)
            };
        case 'ARC':
            return {
                ...base(payload),
                center: point3(payload.center, 'center'),
                radius: positive(payload.radius, 'radius'),
                startAngle: finite(payload.startAngle, 'startAngle'),
                endAngle: finite(payload.endAngle, 'endAngle'),
                clockwise: Boolean(payload.clockwise),
                normal: vector3(payload.normal ?? [
                    0,
                    0,
                    1
                ], 'normal')
            };
        case 'LWPOLYLINE':
        case 'POLYLINE':
            return normalizePolyline(payload);
        case 'ELLIPSE':
            {
                const ratio = positive(payload.ratio, 'ratio');
                if (ratio > 1) throw new KJValidationError('Ellipse ratio cannot exceed 1');
                return {
                    ...base(payload),
                    center: point3(payload.center, 'center'),
                    majorAxis: vector3(payload.majorAxis, 'majorAxis'),
                    ratio,
                    startParameter: finite(payload.startParameter ?? 0, 'startParameter'),
                    endParameter: finite(payload.endParameter ?? Math.PI * 2, 'endParameter')
                };
            }
        case 'SPLINE':
            {
                const degree = Math.trunc(positive(payload.degree, 'degree'));
                const controlPoints = (payload.controlPoints ?? []).map((point, index)=>point3(point, `controlPoints[${index}]`));
                if (controlPoints.length < degree + 1) throw new KJValidationError('Spline requires at least degree + 1 control points');
                const weights = payload.weights?.map((value, index)=>positive(value, `weights[${index}]`));
                if (weights && weights.length !== controlPoints.length) throw new KJValidationError('Spline weights must match control points');
                const knots = payload.knots?.map((value, index)=>finite(value, `knots[${index}]`));
                if (knots && knots.length !== controlPoints.length + degree + 1) throw new KJValidationError('Spline knot vector length must equal control points + degree + 1');
                if (knots?.some((value, index)=>index > 0 && value < knots[index - 1])) throw new KJValidationError('Spline knots must be non-decreasing');
                if (knots && !(knots[controlPoints.length] > knots[degree])) throw new KJValidationError('Spline knot domain is empty');
                return {
                    ...base(payload),
                    degree,
                    controlPoints,
                    fitPoints: payload.fitPoints?.map((point, index)=>point3(point, `fitPoints[${index}]`)),
                    knots,
                    weights,
                    closed: Boolean(payload.closed),
                    periodic: Boolean(payload.periodic),
                    ...payload.startTangent == null ? {} : {
                        startTangent: vector3(payload.startTangent, 'startTangent')
                    },
                    ...payload.endTangent == null ? {} : {
                        endTangent: vector3(payload.endTangent, 'endTangent')
                    }
                };
            }
        case 'TEXT':
            return {
                ...base(payload),
                ...textGeometry(payload)
            };
        case 'MTEXT':
            return {
                ...base(payload),
                ...mtextGeometry(payload)
            };
        case 'ATTDEF':
        case 'ATTRIB':
            return {
                ...base(payload),
                ...attribGeometry(payload, normalizedType)
            };
        case 'INSERT':
            {
                const detached = base(payload);
                return {
                    ...detached,
                    ...insertGeometry(payload, detached.attributes)
                };
            }
        case 'IMAGE':
            return {
                ...base(payload),
                imageResourceId: String(payload.imageResourceId ?? ''),
                position: point3(payload.position, 'position'),
                uVector: vector3(payload.uVector, 'uVector'),
                vVector: vector3(payload.vVector, 'vVector'),
                clipBoundary: payload.clipBoundary?.map((point, index)=>point3(point, `clipBoundary[${index}]`))
            };
        case 'HATCH':
            return normalizeHatch(payload);
        case 'LEADER':
            {
                const vertices = (payload.vertices ?? []).map((point, index)=>point3(point, `vertices[${index}]`));
                if (vertices.length < 2 || vertices.length > 4096) throw new KJValidationError('LEADER requires 2 to 4096 vertices');
                if (vertices.some((point, index)=>index > 0 && Math.hypot(point[0] - vertices[index - 1][0], point[1] - vertices[index - 1][1], point[2] - vertices[index - 1][2]) <= 1e-12)) throw new KJValidationError('LEADER consecutive vertices must be distinct');
                const integer = (value, fallback, label, minimum, maximum)=>{
                    const result = finite(value ?? fallback, label);
                    if (!Number.isInteger(result) || result < minimum || result > maximum) throw new KJValidationError(`${label} is outside its native LEADER range`);
                    return result;
                };
                const textHeight = payload.textHeight == null ? undefined : finite(payload.textHeight, 'textHeight');
                const textWidth = payload.textWidth == null ? undefined : finite(payload.textWidth, 'textWidth');
                if (textHeight != null && (textHeight < 0 || textHeight > 1e9)) throw new KJValidationError('textHeight is outside its native LEADER range');
                if (textWidth != null && (textWidth < 0 || textWidth > 1e9)) throw new KJValidationError('textWidth is outside its native LEADER range');
                const hookLineDirection = payload.hookLineDirection === null ? null : integer(payload.hookLineDirection, 0, 'hookLineDirection', 0, 1);
                const hookLineEnabled = payload.hookLineEnabled === null ? null : payload.hookLineEnabled === true;
                return {
                    ...base(payload),
                    vertices,
                    textPosition: payload.textPosition && point3(payload.textPosition, 'textPosition'),
                    annotationId: payload.annotationId == null ? null : String(payload.annotationId),
                    ownsAnnotation: payload.ownsAnnotation === true,
                    arrowEnabled: payload.arrowEnabled !== false,
                    pathType: integer(payload.pathType, 0, 'pathType', 0, 1),
                    annotationType: integer(payload.annotationType, payload.annotationId ? 0 : 3, 'annotationType', 0, 3),
                    hookLineDirection,
                    hookLineEnabled,
                    ...textHeight == null ? {} : {
                        textHeight
                    },
                    ...textWidth == null ? {} : {
                        textWidth
                    },
                    ...payload.horizontalDirection == null ? {} : {
                        horizontalDirection: point3(payload.horizontalDirection, 'horizontalDirection')
                    },
                    ...payload.blockOffset == null ? {} : {
                        blockOffset: point3(payload.blockOffset, 'blockOffset')
                    },
                    ...payload.annotationOffset == null ? {} : {
                        annotationOffset: point3(payload.annotationOffset, 'annotationOffset')
                    }
                };
            }
        case 'MLEADER':
            return {
                ...base(payload),
                vertices: (payload.vertices ?? []).map((point, index)=>point3(point, `vertices[${index}]`)),
                textPosition: payload.textPosition && point3(payload.textPosition, 'textPosition'),
                annotationId: payload.annotationId == null ? null : String(payload.annotationId)
            };
        case 'DIMENSION':
            return {
                ...base(payload),
                dimensionType: normalizeName(payload.dimensionType ?? 'ALIGNED'),
                definitionPoints: (payload.definitionPoints ?? []).map((point, index)=>point3(point, `definitionPoints[${index}]`)),
                textPosition: payload.textPosition && point3(payload.textPosition, 'textPosition'),
                textOverride: payload.textOverride == null ? null : String(payload.textOverride),
                styleId: payload.styleId == null ? null : String(payload.styleId),
                styleName: String(payload.styleName ?? 'STANDARD'),
                blockName: payload.blockName == null ? null : String(payload.blockName),
                measurement: payload.measurement == null ? null : finite(payload.measurement, 'measurement'),
                dxfDimensionType: payload.dxfDimensionType == null ? null : Math.trunc(finite(payload.dxfDimensionType, 'dxfDimensionType')),
                rotation: finite(payload.rotation ?? 0, 'rotation'),
                ...payload.dimensionAssociations == null ? {} : {
                    dimensionAssociations: normalizeDimensionAssociations(payload.dimensionAssociations)
                }
            };
        case 'TOLERANCE':
            return {
                ...base(payload),
                position: point3(payload.position, 'position'),
                text: String(payload.text ?? ''),
                styleId: payload.styleId == null ? null : String(payload.styleId),
                styleName: String(payload.styleName ?? 'STANDARD'),
                normal: vector3(payload.normal ?? [
                    0,
                    0,
                    1
                ], 'normal'),
                xAxisDirection: vector3(payload.xAxisDirection ?? [
                    1,
                    0,
                    0
                ], 'xAxisDirection')
            };
        case 'VIEWPORT':
            {
                const integer = (value, label, min, max)=>{
                    const result = finite(value, label);
                    if (!Number.isInteger(result) || result < min || result > max) throw new KJValidationError(`${label} must be an integer from ${min} to ${max}`);
                    return result;
                };
                let flags = integer(payload.flags ?? 0, 'flags', 0, 2147483647);
                for (const [name, mask] of [
                    [
                        'perspective',
                        1
                    ],
                    [
                        'nonRectangularClip',
                        65536
                    ]
                ]){
                    if (payload[name] !== undefined) {
                        if (typeof payload[name] !== 'boolean') throw new KJValidationError(`${name} must be boolean`);
                        flags = payload[name] ? flags | mask : flags & ~mask;
                    }
                }
                const frozenLayerIds = payload.frozenLayerIds ?? [];
                if (!Array.isArray(frozenLayerIds) || frozenLayerIds.length > 4096 || frozenLayerIds.some((id)=>typeof id !== 'string' || !id.trim() || id.length > 512) || new Set(frozenLayerIds).size !== frozenLayerIds.length) throw new KJValidationError('frozenLayerIds must be unique bounded layer IDs');
                const clippingBoundaryId = payload.clippingBoundaryId ?? payload.clipBoundaryId ?? null;
                if (clippingBoundaryId !== null && (typeof clippingBoundaryId !== 'string' || !clippingBoundaryId.trim() || clippingBoundaryId.length > 512)) throw new KJValidationError('clippingBoundaryId must be a bounded entity ID');
                if (payload.clippingBoundaryId && payload.clipBoundaryId && payload.clippingBoundaryId !== payload.clipBoundaryId) throw new KJValidationError('Conflicting clipping boundary IDs');
                const normalizedBase = base(payload);
                delete normalizedBase.perspective;
                delete normalizedBase.nonRectangularClip;
                delete normalizedBase.clipBoundaryId;
                return {
                    ...normalizedBase,
                    center: point3(payload.center, 'center'),
                    width: positive(payload.width, 'width'),
                    height: positive(payload.height, 'height'),
                    viewCenter: point3(payload.viewCenter ?? [
                        0,
                        0,
                        0
                    ], 'viewCenter'),
                    viewHeight: positive(payload.viewHeight, 'viewHeight'),
                    twistAngle: finite(payload.twistAngle ?? 0, 'twistAngle'),
                    viewTarget: point3(payload.viewTarget ?? [
                        0,
                        0,
                        0
                    ], 'viewTarget'),
                    viewDirection: vector3(payload.viewDirection ?? [
                        0,
                        0,
                        1
                    ], 'viewDirection'),
                    status: integer(payload.status ?? 1, 'status', -1, 32767),
                    ...payload.viewportId !== undefined ? {
                        viewportId: integer(payload.viewportId, 'viewportId', -1, 32767)
                    } : {},
                    flags,
                    lensLength: positive(payload.lensLength ?? 50, 'lensLength'),
                    frontClipDistance: finite(payload.frontClipDistance ?? 0, 'frontClipDistance'),
                    backClipDistance: finite(payload.backClipDistance ?? 0, 'backClipDistance'),
                    frozenLayerIds: [
                        ...frozenLayerIds
                    ],
                    clippingBoundaryId
                };
            }
        case 'WIPEOUT':
            return normalizeWipeout(payload);
        case 'REVISION_CLOUD':
            return normalizePolyline({
                ...payload,
                closed: true
            });
        case 'SOLID':
        case 'TRACE':
            {
                const vertices = (payload.vertices ?? payload.points ?? []).map((point, index)=>point3(point, `vertices[${index}]`));
                if (vertices.length < 3 || vertices.length > 4) throw new KJValidationError(`${normalizedType} requires three or four vertices`);
                return {
                    ...base(payload),
                    vertices
                };
            }
        case 'SOLID3D':
            {
                if (payload.kernelAuthority !== 'kjcore-rust-wasm' || Number(payload.solidModelVersion) !== 1) throw new KJValidationError('SOLID3D requires the KJCore Rust WASM authority');
                const vertices = (payload.vertices ?? []).map((point, index)=>point3(point, `vertices[${index}]`));
                if (vertices.length < 4) throw new KJValidationError('SOLID3D requires at least four vertices');
                const triangles = (payload.triangles ?? []).map((triangle, index)=>{
                    if (!Array.isArray(triangle) || triangle.length !== 3 || !triangle.every((value)=>Number.isInteger(value) && Number(value) >= 0 && Number(value) < vertices.length)) throw new KJValidationError(`triangles[${index}] must contain three valid vertex indices`);
                    if (new Set(triangle).size !== 3) throw new KJValidationError(`triangles[${index}] is degenerate`);
                    return triangle.map(Number);
                });
                if (triangles.length < 4) throw new KJValidationError('SOLID3D requires at least four triangles');
                const validation = clone(payload.validation ?? {});
                if (validation.valid !== true || validation.finite !== true || validation.orientation !== 'outward' || Number(validation.volume) <= 0 || Number(validation.boundaryEdges) !== 0 || Number(validation.nonManifoldEdges) !== 0 || Number(validation.inconsistentEdges) !== 0 || Number(validation.degenerateTriangles) !== 0) throw new KJValidationError('SOLID3D must carry a successful KJCore topology validation');
                return {
                    ...base(payload),
                    kernelAuthority: 'kjcore-rust-wasm',
                    solidModelVersion: 1,
                    construction: String(payload.construction ?? 'solid'),
                    vertices,
                    triangles,
                    validation
                };
            }
        case 'TABLE':
            {
                const rows = positiveInteger(payload.rows, 'rows'), columns = positiveInteger(payload.columns, 'columns');
                const cells = Array.from({
                    length: rows
                }, (_, row)=>Array.from({
                        length: columns
                    }, (_, column)=>clone(payload.cells?.[row]?.[column] ?? {
                            text: ''
                        })));
                const rowHeights = Array.from({
                    length: rows
                }, (_, index)=>positive(payload.rowHeights?.[index] ?? payload.rowHeight ?? 8, `rowHeights[${index}]`));
                const columnWidths = Array.from({
                    length: columns
                }, (_, index)=>positive(payload.columnWidths?.[index] ?? payload.columnWidth ?? 25, `columnWidths[${index}]`));
                return {
                    ...base(payload),
                    position: point3(payload.position ?? [
                        0,
                        0,
                        0
                    ], 'position'),
                    rows,
                    columns,
                    cells,
                    rowHeights,
                    columnWidths,
                    styleId: payload.styleId == null ? null : String(payload.styleId)
                };
            }
        case 'PROXY_ENTITY':
            return {
                ...base(payload),
                originalType: normalizeName(payload.originalType ?? 'UNKNOWN'),
                proxyClass: payload.proxyClass == null ? null : String(payload.proxyClass),
                rawTags: clone(payload.rawTags ?? []),
                rawData: clone(payload.rawData ?? null),
                importError: payload.importError == null ? null : String(payload.importError)
            };
        default:
            return base(payload);
    }
}
export function normalizeLegacyEntityPayload(type, input = {}) {
    const normalizedType = normalizeName(type);
    const payload = input;
    if (normalizedType === 'LINE' && payload.start == null && payload.x1 != null) return normalizeStandardEntityPayload(normalizedType, {
        ...payload,
        start: [
            payload.x1,
            payload.y1,
            payload.z1 ?? 0
        ],
        end: [
            payload.x2,
            payload.y2,
            payload.z2 ?? 0
        ]
    });
    if ([
        'CIRCLE',
        'ARC'
    ].includes(normalizedType) && payload.center == null && payload.x != null) return normalizeStandardEntityPayload(normalizedType, {
        ...payload,
        center: [
            payload.x,
            payload.y,
            payload.z ?? 0
        ],
        startAngle: payload.startAngle ?? 0,
        endAngle: payload.endAngle ?? Math.PI * 2
    });
    if ([
        'LWPOLYLINE',
        'POLYLINE'
    ].includes(normalizedType) && payload.vertices == null && payload.points) return normalizeStandardEntityPayload(normalizedType, {
        ...payload,
        vertices: payload.points
    });
    if ([
        'TEXT',
        'MTEXT',
        'ATTDEF',
        'ATTRIB'
    ].includes(normalizedType) && payload.position == null && payload.x != null) return normalizeStandardEntityPayload(normalizedType, {
        ...payload,
        position: [
            payload.x,
            payload.y,
            payload.z ?? 0
        ]
    });
    return normalizeStandardEntityPayload(normalizedType, payload);
}
