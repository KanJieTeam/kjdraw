// Generated from planar-contours.ts by scripts/build-typescript.mjs. Do not edit directly.
import { slabTipOrder } from './geometry/network-slab-tips.js';
import { joinAuditedSlabs } from './geometry/network-join.js';
import { arrangementSpanLimit, constructBoundary, constructRegion, constructSequence, constructNetwork, constructAuditedNetwork, constructSlabNetwork, fillNetwork } from './geometry/algebraic-boundary.js';
import { arcRadians, resolveArcDegrees } from './geometry/arc-angle-units.js';
import { dyadic, checkExactBoolean } from './geometry/planar-certificate.js';
import { KJRevisionConflictError, KJValidationError } from './errors.js';
import { createCommandEditScope } from './edit-policy.js';
import { clone, deepFreeze, stableHash } from './utils.js';
import { KJ_CONTOUR_WASM_ABI, runContourWasm } from './geometry/contour-wasm.js';
import { checkDiskBoolean } from './geometry/disk-validation.js';
import { exactLinearFrames, linearFrameTrials, roundLinearBoundary } from './geometry/rounding.js';
import { checkFrameCoverage } from './geometry/rounding-coverage.js';
import { checkRoundingReplay } from './geometry/rounding-replay.js';
import { checkFrameDXF, checkWorldDXF } from './geometry/rounding-dxf.js';
import { checkRoundingKJD, parseRoundingJSON } from './geometry/rounding-json.js';
const OPERATIONS = [
    'offset',
    'union',
    'intersection',
    'difference'
];
const MAX_CONTOURS = 64;
const MAX_VERTICES = 4096;
const ARRANGEMENT_NODES = 12 * arrangementSpanLimit + 8192;
const MAX_RESULT_CONTOURS = 256;
const MAX_RESULT_VERTICES = 32768;
const MAX_COORDINATE = 1e9;
const STYLE_KEYS = [
    'layerId',
    'color',
    'trueColor',
    'linetypeId',
    'linetypeName',
    'linetypeScale',
    'lineweight',
    'transparency',
    'visible'
];
function plainData(value, nodeLimit = 100000) {
    let nodes = 0;
    const visit = (entry, depth)=>{
        if (++nodes > nodeLimit && nodeLimit >= ARRANGEMENT_NODES) algebraicLimit('Arrangement data traversal budget');
        if (nodes > nodeLimit || depth > 12) throw new KJValidationError('Contour input exceeds the data traversal budget');
        if (entry === null || typeof entry === 'string' || typeof entry === 'boolean' || typeof entry === 'number' && Number.isFinite(entry)) return;
        if (!entry || typeof entry !== 'object') throw new KJValidationError('Contours require finite JSON data');
        const array = Array.isArray(entry);
        if (array ? Object.getPrototypeOf(entry) !== Array.prototype : ![
            Object.prototype,
            null
        ].includes(Object.getPrototypeOf(entry))) throw new KJValidationError('Contours require plain objects and arrays');
        for (const key of Reflect.ownKeys(entry)){
            if (array && key === 'length') continue;
            const descriptor = Object.getOwnPropertyDescriptor(entry, key);
            if (typeof key !== 'string' || [
                '__proto__',
                'constructor',
                'prototype'
            ].includes(key) || !('value' in descriptor) || !descriptor.enumerable) throw new KJValidationError('Contours reject accessors, symbols and hidden fields');
            if (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= entry.length)) throw new KJValidationError('Contour arrays reject custom properties');
            visit(descriptor.value, depth + 1);
        }
        if (array) {
            for(let index = 0; index < entry.length; index++)if (!Object.hasOwn(entry, index)) throw new KJValidationError('Contour arrays must be dense');
        }
    };
    visit(value, 0);
}
function keys(value, allowed, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key)=>!allowed.includes(key))) throw new KJValidationError(`${label} contains unsupported fields or is not an object`);
}
function finite(value, label, bound = MAX_COORDINATE) {
    if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > bound) throw new KJValidationError(`${label} must be finite and within +/-${bound}`);
    return Object.is(value, -0) ? 0 : value;
}
function operation(value) {
    if (!OPERATIONS.includes(value)) throw new KJValidationError('Contour operation must be offset, union, intersection or difference');
    return value;
}
function tolerance(value) {
    const result = value === undefined ? 1e-7 : finite(value, 'Contour tolerance', 1e-2);
    if (result < 1e-9) throw new KJValidationError('Contour tolerance must be between 1e-9 and 1e-2 drawing units');
    return result;
}
function adjacentPositive(value, upwards) {
    if (value === 0) return upwards ? Number.MIN_VALUE : 0;
    const bytes = new DataView(new ArrayBuffer(8));
    bytes.setFloat64(0, value);
    bytes.setBigUint64(0, bytes.getBigUint64(0) + (upwards ? 1n : -1n));
    return bytes.getFloat64(0);
}
function additionResidual(a, b, sum) {
    const roundedB = sum - a, roundedA = sum - roundedB;
    return a - roundedA + (b - roundedB);
}
function normalizeVertices(value, maximum = MAX_VERTICES) {
    if (!Array.isArray(value) || value.length < 2 || value.length > maximum) throw new KJValidationError(`A contour requires between 2 and ${maximum} vertices`);
    return value.map((entry, index)=>{
        keys(entry, [
            'point',
            'bulge'
        ], `Contour vertex ${index}`);
        const point = entry.point;
        if (!Array.isArray(point) || point.length !== 3 || point[2] !== 0) throw new KJValidationError('Contours require XY points [x, y, 0]');
        const bulge = entry.bulge === undefined ? 0 : finite(entry.bulge, 'Contour bulge', 1e6);
        return {
            point: [
                finite(point[0], 'Contour x'),
                finite(point[1], 'Contour y'),
                0
            ],
            bulge
        };
    });
}
function normalizeRequest(input, algebraic = false) {
    plainData(input, algebraic ? ARRANGEMENT_NODES : undefined);
    const maximum = algebraic ? arrangementSpanLimit : MAX_VERTICES;
    keys(input, [
        'operation',
        'contours',
        'distance',
        'tolerance'
    ], 'Contour request');
    const op = operation(input.operation), tol = tolerance(input.tolerance);
    if (!Array.isArray(input.contours) || !input.contours.length || input.contours.length > MAX_CONTOURS || op !== 'offset' && input.contours.length !== 2) throw new KJValidationError('Offset requires 1-64 contours; boolean operations require exactly two simple closed contours');
    const contours = input.contours.map((entry)=>{
        keys(entry, [
            'closed',
            'vertices'
        ], 'Contour');
        if (entry.closed !== true) throw new KJValidationError('Contours must be explicitly closed');
        if (algebraic && Array.isArray(entry.vertices) && entry.vertices.length > maximum) algebraicLimit('Arrangement exceeds ' + maximum + ' input vertices');
        return {
            closed: true,
            vertices: normalizeVertices(entry.vertices, maximum)
        };
    });
    if (contours.reduce((count, contour)=>count + contour.vertices.length, 0) > maximum) {
        if (algebraic) algebraicLimit('Arrangement exceeds ' + maximum + ' input vertices');
        throw new KJValidationError('Contour request exceeds 4096 total vertices');
    }
    if (op !== 'offset' && input.distance !== undefined) throw new KJValidationError('Boolean contour operations do not accept a distance');
    const distance = op === 'offset' ? finite(input.distance, 'Contour offset distance') : undefined;
    if (distance === 0) throw new KJValidationError('Contour offset distance must be nonzero');
    return {
        operation: op,
        contours,
        ...distance === undefined ? {} : {
            distance
        },
        tolerance: tol
    };
}
function algebraicInput(parse) {
    try {
        return parse();
    } catch (error) {
        if (!(error instanceof KJValidationError) || error.details !== null) throw error;
        throw new KJValidationError(error.message, {
            status: 'refused',
            code: 'invalid_input',
            reason: error.message
        });
    }
}
function algebraicLimit(reason) {
    throw new KJValidationError(reason, {
        status: 'refused',
        code: 'unsupported_geometry',
        reason
    });
}
export async function computeAlgebraicBoolean(input, options = {}) {
    return constructBoundary(algebraicInput(()=>normalizeRequest(input, true)), options);
}
export async function computePlanarContourApproximation(input, options = {}) {
    return checkedApproximation(input, options);
}
function approximationOptions(options) {
    keys(options, [
        'budget',
        'wasmBytes',
        'wasmUrl'
    ], 'Approximation options');
    const descriptor = Object.getOwnPropertyDescriptor(options, 'budget');
    if ('budget' in options && (!descriptor?.enumerable || !('value' in descriptor))) throw new KJValidationError('Expected an explicit data property for the approximation budget');
    const { budget = 'cumulative', ...backend } = options;
    if (budget !== 'cumulative' && budget !== 'boundary') throw new KJValidationError('Unknown approximation budget');
    return {
        budget,
        ...backend
    };
}
async function checkedApproximation(input, options, reopened) {
    const request = normalizeRequest(input);
    const { budget, ...backend } = approximationOptions(options);
    if (request.operation === 'offset' || request.contours.some((c)=>c.vertices.some((v)=>v.bulge))) return {
        status: 'refused',
        reason: 'straight-boolean-required'
    };
    if (request.contours.reduce((count, c)=>count + c.vertices.length, 0) > 64) return {
        status: 'refused',
        reason: 'input-budget'
    };
    const graph = await constructBoundary(request, backend);
    let result = roundLinearBoundary(graph, request.tolerance, budget);
    if (result.status === 'refused') return result;
    let direct = checkRoundingReplay(graph, result.contours, request.tolerance, budget);
    if (direct.status === 'refused' && direct.reason === 'ambiguous-replay') {
        const other = roundLinearBoundary(graph, request.tolerance, budget, result);
        if (other.status === 'verified_checked') {
            result = other;
            direct = checkRoundingReplay(graph, result.contours, request.tolerance, budget);
        }
    }
    if (reopened !== undefined && !matchesRounding(result.contours, reopened)) return {
        status: 'refused',
        reason: 'readback-mismatch'
    };
    if (direct.status === 'refused') return direct;
    const replay = reopened === undefined ? direct : checkRoundingReplay(graph, reopened, request.tolerance, budget);
    if (replay.status === 'refused') return replay;
    for (const key of [
        'maxDistanceUpper',
        'cumulativeDistanceUpper',
        'symmetricDifferenceUpper'
    ]){
        if (replay[key].n !== result[key].n || replay[key].d !== result[key].d) return {
            status: 'refused',
            reason: 'bound-disagreement'
        };
    }
    return deepFreeze({
        ...result,
        checksPassed: [
            ...result.checksPassed,
            'independent-motion-and-bounds'
        ]
    });
}
export async function verifyPlanarContourApproximation(input, reopened, options = {}) {
    plainData(reopened, 4096);
    return checkedApproximation(input, options, clone(reopened));
}
function matchesRounding(expected, actual) {
    if (comparePlanarContourReadback(expected, actual).status !== 'verified_checked') return false;
    return actual.every((ring)=>{
        if ('elevation' in ring && ring.elevation !== 0 || 'thickness' in ring && ring.thickness !== 0) return false;
        if ('normal' in ring && (!Array.isArray(ring.normal) || ring.normal.length !== 3 || ring.normal[0] !== 0 || ring.normal[1] !== 0 || ring.normal[2] !== 1)) return false;
        if (!('hole' in ring)) return true;
        const [a, b] = ring.vertices;
        return expected.some((other)=>'hole' in other && other.hole === ring.hole && other.vertices.some((v, i)=>{
                const w = other.vertices[(i + 1) % other.vertices.length];
                return v.point[0] === a.point[0] && v.point[1] === a.point[1] && w.point[0] === b.point[0] && w.point[1] === b.point[1];
            }));
    });
}
function certifiedFrame(input, contours) {
    const proof = certifyPlanarBoolean(input, contours);
    return proof.status === 'verified_exact' || proof.reason === 'edge-budget' && checkFrameCoverage(input, contours);
}
export async function computePlanarContourFrame(input, options = {}) {
    const request = normalizeRequest(input);
    const vertices = request.contours.flatMap((c)=>c.vertices);
    if (request.operation === 'offset' || vertices.some((v)=>v.bulge)) return {
        status: 'refused',
        reason: 'straight-boolean-required'
    };
    if (vertices.length > 64) return {
        status: 'refused',
        reason: 'input-budget'
    };
    const localized = exactLinearFrames(await constructBoundary(request, options), request.tolerance);
    if (localized.status === 'refused') return localized;
    let reason = 'native-precision', attempts = 0;
    for (const { origin, localContours, split } of localized.candidates){
        const local = {
            ...request,
            contours: request.contours.map((c)=>({
                    closed: true,
                    vertices: c.vertices.map(({ point: [x, y] })=>({
                            point: [
                                x - origin[0],
                                y - origin[1],
                                0
                            ],
                            bulge: 0
                        }))
                }))
        };
        for (const trial of linearFrameTrials(local.contours, localContours, local.tolerance, split)){
            if (++attempts > 16) return {
                status: 'refused',
                reason
            };
            let contours;
            try {
                const tolerance = trial.tolerance ?? local.tolerance;
                const construction = {
                    ...local,
                    contours: trial.contours,
                    tolerance
                };
                const native = (await computePlanarContours(construction, options)).contours;
                if (trial.undo && !certifiedFrame(construction, native)) continue;
                const original = trial.undo ? trial.undo(native) : native;
                if (!original) continue;
                contours = original;
            } catch (error) {
                const detail = error instanceof KJValidationError ? error.details : null;
                if (detail && typeof detail === 'object' && 'code' in detail && (detail.code === 'precision_exhausted' || trial.canRetry && (detail.code === 'invalid_input' || detail.code === 'validation_failed'))) continue;
                throw error;
            }
            const restored = trial.restore(contours);
            if (!matchesRounding(trial.expected, restored) || !certifiedFrame(local, contours) || (trial.expected !== localContours || restored !== contours) && !certifiedFrame(local, localContours)) {
                reason = 'local-certificate';
                continue;
            }
            return deepFreeze({
                schema: 'kjdraw.planar-contour-frame.v1',
                status: 'verified_checked',
                tolerance: request.tolerance,
                origin,
                localContours,
                cumulativeDistanceUpper: 0,
                symmetricDifferenceUpper: 0
            });
        }
    }
    return {
        status: 'refused',
        reason
    };
}
export async function verifyPlanarContourFrame(input, reopened, options = {}) {
    plainData(reopened, 4096);
    const snapshot = clone(reopened);
    const frame = await computePlanarContourFrame(input, options);
    if (frame.status === 'refused') return frame;
    if (!Array.isArray(snapshot?.origin) || snapshot.origin.length !== 3 || frame.origin.some((x, i)=>x !== snapshot.origin[i]) || !matchesRounding(frame.localContours, snapshot.localContours)) return {
        status: 'refused',
        reason: 'frame-mismatch'
    };
    return frame;
}
async function planarAdapter(format) {
    if (format === 'DXF') return (await import('./dxf-adapter.js')).createDXFFileAdapter();
    if (format === 'KJD') return (await import('./kjd-adapter.js')).createKJDFileAdapter();
    throw new KJValidationError('Expected DXF or KJD output');
}
function straightPolyline(entity, maximum) {
    if (entity.type !== 'LWPOLYLINE') throw new KJValidationError('Expected a planar LWPOLYLINE');
    validatePlanarAttributes(entity.payload);
    const ring = polylineContour(entity.payload, maximum);
    if (ring.vertices.some((v)=>v.bulge)) throw new KJValidationError('Expected straight planar geometry');
    return ring;
}
async function writePlanarDocument(doc, format) {
    const adapter = await planarAdapter(format);
    const context = format === 'DXF' ? {
        format,
        version: '2018'
    } : {
        format
    };
    return adapter.write(doc, context);
}
async function readPlanarDocument(data, format, units, framed) {
    if (typeof data !== 'string') throw new KJValidationError('Expected original planar drawing text');
    let source = data, count;
    if (format === 'DXF') count = framed ? checkFrameDXF(data) : checkWorldDXF(data);
    if (format === 'KJD') {
        const state = parseRoundingJSON(data);
        plainData(state);
        count = checkRoundingKJD(state, units);
        source = state;
    }
    const adapter = await planarAdapter(format);
    const doc = await adapter.read(source, {
        format
    });
    if (typeof units !== 'string' || !units.trim() || doc.header.units !== units) throw new KJValidationError('Planar drawing requires matching units');
    const entities = doc.listEntities();
    if (count !== undefined && entities.length !== count || entities.length > (framed ? 65 : 64)) throw new KJValidationError('Unexpected planar drawing entity count');
    const unmatched = new Map(entities.map((e)=>[
            e.id,
            e.ownerId
        ]));
    for (const block of doc.listObjects({
        type: 'BLOCK_RECORD'
    })){
        const ids = block.payload.entityIds;
        if (!Array.isArray(ids)) throw new KJValidationError('Expected planar block membership');
        for (const id of ids){
            if (unmatched.get(id) !== block.id) throw new KJValidationError('Inconsistent planar block membership');
            unmatched.delete(id);
        }
    }
    if (unmatched.size) throw new KJValidationError('Missing planar block membership');
    return doc;
}
const worldSchema = 'kjdraw.planar-world-contours.v1';
const localSchema = 'kjdraw.planar-local-contours.v1';
function checkPlanarFormat(format, units) {
    if (format !== 'JSON' && format !== 'KJD' && format !== 'DXF') throw new KJValidationError('Expected JSON, KJD or DXF');
    if (typeof units !== 'string' || !units.trim()) throw new KJValidationError('Expected explicit drawing units');
}
function jsonRings(contours, maximum) {
    if (!Array.isArray(contours) || contours.length > 64) throw new KJValidationError('Expected up to 64 planar contours');
    return contours.map((ring)=>{
        keys(ring, [
            'closed',
            'vertices',
            'hole'
        ], 'Planar contour');
        if (ring.closed !== true || 'hole' in ring && typeof ring.hole !== 'boolean') throw new KJValidationError('Expected closed planar contours');
        const vertices = normalizeVertices(ring.vertices, maximum);
        return {
            closed: true,
            vertices,
            ...'hole' in ring ? {
                hole: ring.hole
            } : {}
        };
    });
}
async function readWorldContours(data, format, units) {
    if (format === 'JSON') {
        const file = parseRoundingJSON(data);
        plainData(file, 4096);
        keys(file, [
            'schema',
            'units',
            'contours'
        ], 'World contour file');
        if (file.schema !== worldSchema || file.units !== units) throw new KJValidationError('Expected standalone world contours with matching units');
        return jsonRings(file.contours, 64);
    }
    const doc = await readPlanarDocument(data, format, units, false);
    const entities = doc.listEntities();
    if (entities.some((e)=>e.ownerId !== doc.spaces.modelSpaceId)) throw new KJValidationError('Expected standalone model space geometry');
    return entities.map((entity)=>straightPolyline(entity, 64));
}
export async function verifyPlanarContourApproximationFile(input, data, format, units, options = {}) {
    checkPlanarFormat(format, units);
    const request = normalizeRequest(input), snapshot = approximationOptions(options);
    const actual = await readWorldContours(data, format, units);
    const proof = await checkedApproximation(request, snapshot, actual);
    if (proof.status === 'refused') return proof;
    return deepFreeze({
        ...proof,
        checksPassed: [
            ...proof.checksPassed,
            'file-readback',
            'drawing-units'
        ],
        omitted: proof.omitted.filter((item)=>item !== 'file-readback')
    });
}
export async function exportPlanarContourApproximation(input, format, units, options = {}) {
    checkPlanarFormat(format, units);
    const request = normalizeRequest(input), snapshot = approximationOptions(options);
    const result = await checkedApproximation(request, snapshot);
    if (result.status === 'refused') return result;
    let data;
    if (format === 'JSON') {
        data = JSON.stringify({
            schema: worldSchema,
            units,
            contours: result.contours
        });
    } else {
        const { KJDocument } = await import('./document.js');
        const doc = KJDocument.create({
            units
        });
        await doc.transact('Create approximate world contours', (tx)=>{
            for (const ring of result.contours){
                const vertices = ring.vertices.map(({ point })=>({
                        point: [
                            ...point
                        ],
                        bulge: 0
                    }));
                tx.createEntity('LWPOLYLINE', {
                    closed: true,
                    vertices
                });
            }
        });
        data = await writePlanarDocument(doc, format);
    }
    const geometry = await verifyPlanarContourApproximationFile(request, data, format, units, snapshot);
    if (geometry.status === 'refused') return geometry;
    return Object.freeze({
        status: 'verified_checked',
        format,
        units,
        data,
        geometry
    });
}
export async function readPlanarContourFrame(data, format, units) {
    checkPlanarFormat(format, units);
    if (format === 'JSON') {
        const file = parseRoundingJSON(data);
        plainData(file, 4096);
        keys(file, [
            'schema',
            'units',
            'origin',
            'localContours'
        ], 'Local contour file');
        if (file.schema !== localSchema || file.units !== units) throw new KJValidationError('Expected standalone local contours with matching units');
        const [x, y] = algebraicXY(file.origin);
        const localContours = jsonRings(file.localContours, 128);
        if (localContours.some((c)=>c.vertices.length < 3 || c.vertices.some((v)=>v.bulge))) throw new KJValidationError('Expected straight local rings');
        return {
            origin: [
                x,
                y,
                0
            ],
            localContours
        };
    }
    const document = await readPlanarDocument(data, format, units, true);
    const root = document.listEntities({
        ownerId: document.spaces.modelSpaceId
    });
    const insert = root[0];
    if (root.length !== 1 || insert?.type !== 'INSERT') throw new KJValidationError('Expected one model space INSERT');
    validatePlanarAttributes(insert.payload);
    const { position, scale, rotation, blockRecordId } = insert.payload;
    if (rotation !== 0 || !Array.isArray(scale) || scale.length !== 3 || scale.some((x)=>x !== 1)) throw new KJValidationError('Expected an unscaled unrotated INSERT');
    const [x, y] = algebraicXY(position);
    const block = typeof blockRecordId === 'string' && document.getObject(blockRecordId);
    if (!block || block.type !== 'BLOCK_RECORD' || block.payload.isSpace || block.payload.importedPlaceholder || !Array.isArray(block.payload.basePoint) || block.payload.basePoint.length !== 3 || block.payload.basePoint.some((x)=>x !== 0)) throw new KJValidationError('Expected a zero-base block definition');
    const contents = document.listEntities({
        ownerId: block.id
    });
    if (contents.length > 64 || document.listEntities().length !== contents.length + 1) throw new KJValidationError('Unexpected planar frame entities');
    const localContours = contents.map((entity)=>straightPolyline(entity, 128));
    return {
        origin: [
            x,
            y,
            0
        ],
        localContours
    };
}
async function writePlanarFrame(frame, format, units) {
    if (format === 'JSON') {
        return JSON.stringify({
            schema: localSchema,
            units,
            origin: frame.origin,
            localContours: frame.localContours
        });
    }
    const { KJDocument } = await import('./document.js');
    const doc = KJDocument.create({
        units
    });
    await doc.transact('Create local planar contour frame', (tx)=>{
        const block = tx.upsertTableRecord('blockRecords', {
            name: 'PLANAR_FRAME',
            payload: {
                basePoint: [
                    0,
                    0,
                    0
                ],
                entityIds: []
            }
        });
        for (const ring of frame.localContours){
            const vertices = ring.vertices.map(({ point })=>({
                    point: [
                        ...point
                    ],
                    bulge: 0
                }));
            tx.createEntity('LWPOLYLINE', {
                closed: true,
                vertices
            }, {
                ownerId: block.id
            });
        }
        tx.createEntity('INSERT', {
            blockRecordId: block.id,
            position: [
                ...frame.origin
            ],
            scale: [
                1,
                1,
                1
            ],
            rotation: 0
        });
    });
    return writePlanarDocument(doc, format);
}
export async function verifyPlanarContourFrameFile(input, data, format, units, options = {}) {
    const request = normalizeRequest(input), backend = {
        ...options
    };
    const actual = await readPlanarContourFrame(data, format, units);
    return verifyPlanarContourFrame(request, actual, backend);
}
export async function exportPlanarContourFrame(input, format, units, options = {}) {
    checkPlanarFormat(format, units);
    const request = normalizeRequest(input), backend = {
        ...options
    };
    const frame = await computePlanarContourFrame(request, backend);
    if (frame.status === 'refused') return frame;
    const data = await writePlanarFrame(frame, format, units);
    const checked = await verifyPlanarContourFrameFile(request, data, format, units, backend);
    if (checked.status === 'refused') return checked;
    return Object.freeze({
        status: 'verified_checked',
        format,
        units,
        data,
        frame: checked
    });
}
function regionOperation(value) {
    return value === 'union' || value === 'intersection' || value === 'difference' || value === 'xor';
}
function algebraicXY(p) {
    if (!Array.isArray(p) || p.length !== 3 || p[2] !== 0) throw new KJValidationError('Expected XY coordinates');
    return [
        finite(p[0], 'Curve x'),
        finite(p[1], 'Curve y'),
        0
    ];
}
function normalizeCircle(entry) {
    keys(entry, [
        'center',
        'radius',
        'clockwise'
    ], 'Circle');
    const center = algebraicXY(entry.center);
    const radius = finite(entry.radius, 'Circle radius');
    if (radius <= 0 || typeof entry.clockwise !== 'boolean') throw new KJValidationError('A circle requires a positive radius and an explicit clockwise flag');
    return {
        center,
        radius,
        clockwise: entry.clockwise
    };
}
function isCircle(entry) {
    return !!entry && typeof entry === 'object' && Object.hasOwn(entry, 'center');
}
function normalizeOperands(input) {
    let count = 0;
    const normalize = (operand)=>{
        keys(operand, [
            'fillRule',
            'contours'
        ], 'Region operand');
        const { fillRule, contours } = operand;
        if (fillRule !== 'evenodd' && fillRule !== 'nonzero' || !Array.isArray(contours)) throw new KJValidationError('Expected contours with an explicit evenodd or nonzero fill rule');
        return {
            fillRule,
            contours: contours.map((entry)=>{
                if (isCircle(entry)) {
                    count += 2;
                    if (count > arrangementSpanLimit) algebraicLimit('Region request exceeds ' + arrangementSpanLimit + ' total vertices');
                    return normalizeCircle(entry);
                }
                keys(entry, [
                    'vertices',
                    'closed'
                ], 'Region contour');
                if (entry.closed !== true) throw new KJValidationError('Region contours must be explicitly closed');
                if (Array.isArray(entry.vertices) && entry.vertices.length > arrangementSpanLimit) algebraicLimit('Region request exceeds ' + arrangementSpanLimit + ' total vertices');
                const vertices = normalizeVertices(entry.vertices, arrangementSpanLimit);
                count += vertices.length;
                if (count > arrangementSpanLimit) algebraicLimit('Region request exceeds ' + arrangementSpanLimit + ' total vertices');
                return {
                    closed: true,
                    vertices
                };
            })
        };
    };
    return input.map(normalize);
}
export async function computeAlgebraicRegion(input, options = {}) {
    return algebraicInput(()=>{
        plainData(input, ARRANGEMENT_NODES);
        keys(input, [
            'operation',
            'operands'
        ], 'Region request');
        if (!regionOperation(input.operation) || !Array.isArray(input.operands) || input.operands.length !== 2) throw new KJValidationError('Expected a region operation and two operands');
        const operands = normalizeOperands(input.operands);
        return constructRegion({
            operation: input.operation,
            operands: [
                operands[0],
                operands[1]
            ]
        }, options);
    });
}
export async function computeAlgebraicSequence(input, options = {}) {
    return algebraicInput(()=>{
        plainData(input, ARRANGEMENT_NODES);
        keys(input, [
            'operands',
            'steps'
        ], 'Region sequence');
        if (!Array.isArray(input.operands) || !input.operands.length || input.operands.length > 256 || !Array.isArray(input.steps) || !input.steps.length || input.steps.length > 1024) throw new KJValidationError('Expected 1–256 operands and 1–1024 steps');
        const operands = normalizeOperands(input.operands);
        const steps = input.steps.map((step, i)=>{
            keys(step, [
                'operation',
                'left',
                'right'
            ], 'Region step');
            const { operation, left, right } = step;
            const available = operands.length + i;
            const valid = (value)=>typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < available;
            if (!regionOperation(operation) || !valid(left) || !valid(right)) throw new KJValidationError('Invalid region operation or forward reference at step ' + i);
            return {
                operation,
                left,
                right
            };
        });
        return constructSequence({
            operands,
            steps
        }, options);
    });
}
function networkInputLimit(options) {
    const limit = options?.maxInputSpans;
    if (limit === undefined) return arrangementSpanLimit;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1048576) throw new KJValidationError('invalid maxInputSpans');
    return limit;
}
function networkData(input, options) {
    const limit = networkInputLimit(options);
    plainData(input, Math.max(ARRANGEMENT_NODES, 12 * limit + 8192));
    return limit;
}
function networkCurves(input, closed, limit = arrangementSpanLimit) {
    if (!Array.isArray(input)) throw new KJValidationError('A network requires an array of curves');
    if (input.length > limit) algebraicLimit('A network accepts at most ' + limit + ' curves');
    let count = input.length;
    return input.map((entry)=>{
        if (isCircle(entry)) {
            if (Object.hasOwn(entry, 'startAngle') || Object.hasOwn(entry, 'endAngle')) {
                keys(entry, [
                    'center',
                    'radius',
                    'clockwise',
                    'startAngle',
                    'endAngle',
                    'startAngleDegrees',
                    'endAngleDegrees'
                ], 'Network ARC');
                const circle = normalizeCircle({
                    center: entry.center,
                    radius: entry.radius,
                    clockwise: entry.clockwise
                });
                const startAngle = finite(entry.startAngle, 'ARC start angle', Number.MAX_VALUE);
                const endAngle = finite(entry.endAngle, 'ARC end angle', Number.MAX_VALUE);
                const degree = (field, angle)=>{
                    if (!Object.hasOwn(entry, field)) return {};
                    const d = finite(entry[field], field, Number.MAX_VALUE);
                    if (arcRadians(d) !== angle) throw new KJValidationError('ARC degrees disagree with SDK radians');
                    return {
                        [field]: d
                    };
                };
                return {
                    ...circle,
                    startAngle,
                    endAngle,
                    ...degree('startAngleDegrees', startAngle),
                    ...degree('endAngleDegrees', endAngle)
                };
            }
            if (++count > limit) algebraicLimit('A network accepts at most ' + limit + ' spans');
            return normalizeCircle(entry);
        }
        keys(entry, [
            'start',
            'end',
            'bulge'
        ], 'Network curve');
        const start = algebraicXY(entry.start), end = algebraicXY(entry.end);
        const bulge = finite(entry.bulge, 'Network bulge', 1e6);
        if (start[0] === end[0] && start[1] === end[1] && (bulge !== 0 || !closed)) {
            const reason = bulge ? 'zero-length circular chord' : 'zero-length segment';
            throw new KJValidationError('Invalid network curve: ' + reason, {
                status: 'refused',
                code: 'invalid_input',
                reason
            });
        }
        return {
            start,
            end,
            bulge
        };
    });
}
export async function computeAlgebraicNetwork(input, options = {}) {
    return algebraicInput(()=>{
        const limit = networkData(input, options);
        const curves = networkCurves(input, false, limit);
        return constructNetwork(curves, options);
    });
}
export async function computeAuditedAlgebraicNetwork(input, options = {}) {
    return algebraicInput(()=>{
        const limit = networkData(input, options);
        const curves = networkCurves(input, false, limit);
        return constructAuditedNetwork(curves, options);
    });
}
function streamBox(curve, source, lift) {
    if ('center' in curve) {
        const x = lift(curve.center[0]), y = lift(curve.center[1]), r = lift(curve.radius);
        return {
            source,
            low: [
                x - r,
                y - r
            ],
            high: [
                x + r,
                y + r
            ]
        };
    }
    const x = lift(curve.start[0]), y = lift(curve.start[1]);
    const u = lift(curve.end[0]), v = lift(curve.end[1]);
    const left = x < u ? x : u, right = x < u ? u : x, bottom = y < v ? y : v, top = y < v ? v : y;
    const [m, p] = dyadic(Math.abs(curve.bulge));
    const numerator = (m << BigInt(Math.max(0, p))) * (right - left + top - bottom);
    const denominator = 2n << BigInt(Math.max(0, -p));
    const pad = (numerator + denominator - 1n) / denominator;
    return {
        source,
        low: [
            left - pad,
            bottom - pad
        ],
        high: [
            right + pad,
            top + pad
        ]
    };
}
function splitStreamAxis(boxes, axis) {
    boxes.sort((a, b)=>a.low[axis] < b.low[axis] ? -1 : a.low[axis] > b.low[axis] ? 1 : a.source - b.source);
    const runs = [];
    let high;
    for (const box of boxes){
        if (high === undefined || box.low[axis] > high) runs.push([]);
        runs[runs.length - 1].push(box);
        if (high === undefined || high < box.high[axis]) high = box.high[axis];
    }
    return runs;
}
function streamBlocks(curves) {
    let exponent = 0;
    for (const curve of curves){
        const values = 'center' in curve ? [
            ...curve.center,
            curve.radius
        ] : [
            ...curve.start,
            ...curve.end
        ];
        for (const value of values)exponent = Math.min(exponent, dyadic(value)[1]);
    }
    const lift = (value)=>{
        const [m, p] = dyadic(value);
        return m << BigInt(p - exponent);
    };
    const boxes = curves.map((curve, i)=>streamBox(curve, i, lift));
    return splitStreamAxis(boxes, 0).flatMap((strip)=>splitStreamAxis(strip, 1).map((run)=>run.map((box)=>box.source).sort((a, b)=>a - b)));
}
export async function streamAuditedAlgebraicNetwork(input, onBlock, options = {}) {
    const curves = algebraicInput(()=>{
        if (typeof onBlock !== 'function' || !options || typeof options !== 'object' || Array.isArray(options)) throw new KJValidationError('Expected a network block callback and options');
        const limit = networkData(input, options);
        return networkCurves(input, false, limit);
    });
    const policy = {
        ...options
    };
    if (policy.wasmBytes instanceof Uint8Array) policy.wasmBytes = new Uint8Array(policy.wasmBytes);
    else if (policy.wasmBytes instanceof ArrayBuffer) policy.wasmBytes = policy.wasmBytes.slice(0);
    if (policy.wasmUrl instanceof URL) policy.wasmUrl = new URL(policy.wasmUrl.href);
    const groups = streamBlocks(curves);
    if (!groups.length) await constructAuditedNetwork([], policy);
    let points = 0, edges = 0, walks = 0, faces = 1, uses = 0;
    for (const sourceIds of groups){
        const result = await constructAuditedNetwork(sourceIds.map((i)=>curves[i]), policy);
        await onBlock(Object.freeze({
            ...result,
            sourceIds: Object.freeze(sourceIds),
            pointBase: points,
            edgeBase: edges,
            walkBase: walks,
            faceBase: faces - 1
        }));
        const { network } = result;
        points += network.points.length;
        edges += network.edges.length;
        walks += network.walks.length;
        faces += network.faces.length - 1;
        for (const edge of network.edges)uses += edge.uses.length;
    }
    return Object.freeze({
        blocks: groups.length,
        sources: curves.length,
        points,
        edges,
        walks,
        faces,
        uses
    });
}
export async function computeJoinedAlgebraicNetwork(input, options) {
    const { curves, axis, cuts, refineCuts, maxExtraCuts, policy } = algebraicInput(()=>{
        if (!options || typeof options !== 'object' || Array.isArray(options)) throw new KJValidationError('Expected network join options');
        const { axis, cuts: raw, refineCuts = false, maxExtraCuts, ...policy } = options;
        if (axis !== 'x' && axis !== 'y' || !Array.isArray(raw) || !raw.length) throw new KJValidationError('Expected an axis and nonempty list of cuts');
        if (refineCuts !== 'adaptive' && (typeof refineCuts !== 'boolean' || refineCuts && raw.length < 2)) throw new KJValidationError('Expected boolean refineCuts or adaptive and at least two cuts for midpoint refinement');
        if (maxExtraCuts !== undefined && (refineCuts !== 'adaptive' || !Number.isSafeInteger(maxExtraCuts) || maxExtraCuts < 0 || maxExtraCuts > 4096)) throw new KJValidationError('Expected maxExtraCuts from 0 to 4096 with adaptive refinement');
        plainData(raw, ARRANGEMENT_NODES);
        const cuts = raw.map((x)=>finite(x, 'Network cut'));
        if (cuts.some((x, i)=>i > 0 && x <= cuts[i - 1])) throw new KJValidationError('Expected strictly increasing network cuts');
        if (policy.wasmBytes instanceof Uint8Array) policy.wasmBytes = new Uint8Array(policy.wasmBytes);
        else if (policy.wasmBytes instanceof ArrayBuffer) policy.wasmBytes = policy.wasmBytes.slice(0);
        if (policy.wasmUrl instanceof URL) policy.wasmUrl = new URL(policy.wasmUrl.href);
        const limit = networkData(input, policy);
        return {
            curves: networkCurves(input, false, limit),
            axis,
            cuts,
            refineCuts,
            maxExtraCuts,
            policy
        };
    });
    const confirm = slabTipOrder(curves, axis, cuts, refineCuts === true);
    if (refineCuts === 'adaptive') {
        const adaptive = {
            maxExtraCuts: maxExtraCuts ?? 64,
            blocks: cuts.length + 1
        };
        const network = await constructSlabNetwork(curves, policy, {
            axis: axis === 'x' ? 0 : 1,
            cuts,
            adaptive
        });
        confirm?.(network);
        return Object.freeze({
            network,
            blocks: adaptive.blocks
        });
    }
    if (refineCuts) {
        const levels = [];
        for (const [i, x] of cuts.entries()){
            if (i) levels.push([
                cuts[i - 1],
                x
            ]);
            levels.push(x);
        }
        const network = await constructSlabNetwork(curves, policy, {
            axis: axis === 'x' ? 0 : 1,
            cuts: levels
        });
        confirm?.(network);
        return Object.freeze({
            network,
            blocks: levels.length + 1
        });
    }
    if (curves.length > arrangementSpanLimit / 2) {
        let spans = curves.length;
        for (const c of curves)if ('center' in c && !('startAngle' in c)) spans++;
        if (spans > arrangementSpanLimit) {
            const network = await constructSlabNetwork(curves, policy, {
                axis: axis === 'x' ? 0 : 1,
                cuts
            });
            confirm?.(network);
            return Object.freeze({
                network,
                blocks: cuts.length + 1
            });
        }
    }
    const result = await joinAuditedSlabs(curves, axis === 'x' ? 0 : 1, cuts, policy, streamBox);
    confirm?.(result.network);
    return result;
}
export async function computeAlgebraicNetworkRegion(input, options = {}) {
    const { operation, operands, curves } = algebraicInput(()=>{
        const limit = networkData(input, options);
        keys(input, [
            'operation',
            'operands'
        ], 'Network region');
        if (!regionOperation(input.operation) || !Array.isArray(input.operands) || input.operands.length !== 2) throw new KJValidationError('Expected a network operation and two operands');
        const curves = [];
        const operands = input.operands.map((operand)=>{
            keys(operand, [
                'fillRule',
                'curves'
            ], 'Network operand');
            const { fillRule, curves: list } = operand;
            if (fillRule !== 'nonzero' && fillRule !== 'evenodd' || !Array.isArray(list)) throw new KJValidationError('Expected a fill rule and an array of curves');
            if (curves.length + list.length > limit) algebraicLimit('A network accepts at most ' + limit + ' curves');
            for (const curve of list)curves.push(curve);
            return {
                fillRule,
                count: list.length
            };
        });
        return {
            operation: input.operation,
            operands,
            curves: networkCurves(curves, true, limit)
        };
    });
    const network = await constructNetwork(curves, options);
    return fillNetwork(network, operation, operands);
}
export async function computePlanarContours(input, options = {}) {
    const request = normalizeRequest(input);
    const raw = await runContourWasm({
        ...request,
        contours: request.contours.map((contour)=>contour.vertices.map((vertex)=>[
                    vertex.point[0],
                    vertex.point[1],
                    vertex.bulge ?? 0
                ]))
    }, options);
    keys(raw, [
        'contours',
        'area',
        'validation'
    ], 'Native contour result');
    let validation;
    if (raw.validation !== undefined) {
        const data = raw.validation;
        keys(data, [
            'escalationLevel',
            'maxTranslationError'
        ], 'Native contour validation');
        const { escalationLevel, maxTranslationError } = data;
        if (escalationLevel !== 2 && escalationLevel !== 3 && escalationLevel !== 4 || typeof maxTranslationError !== 'number' || !Number.isFinite(maxTranslationError) || maxTranslationError < 0 || maxTranslationError > request.tolerance) throw new KJValidationError('Invalid native precision report');
        validation = {
            status: 'unverified',
            escalationLevel,
            maxTranslationError,
            checksPassed: [
                'source-localization',
                'translation-budget',
                'world-edge-length',
                'straight-turns',
                'ring-area',
                'ring-intersections'
            ],
            omitted: [
                'independent-set-equivalence',
                'cross-ring-topology',
                'dxf-readback'
            ]
        };
    }
    if (!Array.isArray(raw.contours) || raw.contours.length > MAX_RESULT_CONTOURS) throw new KJValidationError('Native contour result exceeds the 256 contour budget');
    const contours = raw.contours.map((entry)=>{
        keys(entry, [
            'vertices',
            'area',
            'hole'
        ], 'Native contour');
        if (!Array.isArray(entry.vertices) || typeof entry.hole !== 'boolean') throw new KJValidationError('Native contour result is invalid');
        const vertices = normalizeVertices(entry.vertices.map((vertex)=>{
            if (!Array.isArray(vertex) || vertex.length !== 3) throw new KJValidationError('Native contour vertex ABI is invalid');
            return {
                point: [
                    vertex[0],
                    vertex[1],
                    0
                ],
                bulge: vertex[2]
            };
        }), MAX_RESULT_VERTICES);
        const area = finite(entry.area, 'Native contour area', 1e20);
        if (area === 0 || (entry.hole ? area >= 0 : area <= 0)) throw new KJValidationError('Native contour area disagrees with ring orientation');
        return {
            closed: true,
            vertices,
            area,
            hole: entry.hole
        };
    });
    if (contours.reduce((count, contour)=>count + contour.vertices.length, 0) > MAX_RESULT_VERTICES) throw new KJValidationError('Native contour result exceeds 32768 total vertices');
    const area = finite(raw.area, 'Native filled area', 1e20);
    if (area < 0 || !contours.length && area !== 0) throw new KJValidationError('Native contour filled area is invalid');
    const summed = contours.reduce((sum, contour)=>sum + contour.area, 0);
    if (Math.abs(summed - area) > Math.max(request.tolerance ** 2, Math.abs(area) * 1e-10)) throw new KJValidationError('Native contour ring areas do not match the filled area');
    if (contours.some((r)=>r.vertices.some((v)=>Math.abs(v.bulge ?? 0) > 1)) && certifyPlanarBoolean(request, contours).status !== 'verified_exact') {
        throw new KJValidationError('Major arc failed exact Boolean validation', {
            status: 'refused',
            code: 'validation_failed'
        });
    }
    const independent = checkDiskBoolean(request.operation, request.contours, contours, area, request.tolerance);
    if (validation && independent) {
        validation = {
            ...validation,
            status: 'verified_checked',
            maxObservedError: independent.maxObservedError,
            checksPassed: [
                ...validation.checksPassed,
                ...independent.checksPassed
            ],
            omitted: [
                'exhaustive-symmetric-difference',
                'formal-proof',
                'dxf-readback'
            ]
        };
    }
    const geometryDigest = stableHash({
        contours,
        area
    });
    return deepFreeze({
        contours,
        area,
        receipt: {
            schema: 'kjdraw.planar-contours.v1',
            backend: 'cavalier-contours-wasm',
            abi: KJ_CONTOUR_WASM_ABI,
            operation: request.operation,
            tolerance: request.tolerance,
            sourceBoundaryError: 0,
            backendTolerance: request.tolerance,
            inputDigest: stableHash(request),
            geometryDigest,
            resultCount: contours.length,
            ...validation ? {
                validation
            } : {}
        }
    });
}
function normalizeEditRequest(input) {
    plainData(input);
    keys(input, [
        'operation',
        'ids',
        'units',
        'expectedRevision',
        'distance',
        'tolerance',
        'expectedGeometryDigest'
    ], 'Contour edit request');
    operation(input.operation);
    if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > MAX_CONTOURS || input.ids.some((id)=>typeof id !== 'string' || !id.trim()) || new Set(input.ids).size !== input.ids.length) throw new KJValidationError('Contour edit requires distinct source entity IDs');
    if (typeof input.units !== 'string' || !input.units || input.units === 'unitless') throw new KJValidationError('Contour edit requires explicit drawing units');
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new KJValidationError('Contour edit requires a nonnegative integer expectedRevision');
    if (input.expectedGeometryDigest !== undefined && (typeof input.expectedGeometryDigest !== 'string' || !input.expectedGeometryDigest)) throw new KJValidationError('expectedGeometryDigest must be a nonempty string');
    return clone(input);
}
function validateContourEntity(entity) {
    if (entity.kind !== 'entity' || entity.erased || ![
        'LWPOLYLINE',
        'CIRCLE'
    ].includes(entity.type)) throw new KJValidationError('Contour sources must be live LWPOLYLINE or CIRCLE entities');
    validatePlanarAttributes(entity.payload);
}
function validatePlanarAttributes(payload, allowPlinegen = false) {
    if (payload.normal !== undefined && (!Array.isArray(payload.normal) || payload.normal.length !== 3 || payload.normal[0] !== 0 || payload.normal[1] !== 0 || payload.normal[2] !== 1)) throw new KJValidationError('Contour sources require the positive XY normal [0, 0, 1]');
    for (const key of [
        'thickness',
        'elevation',
        'constantWidth',
        'width',
        'startWidth',
        'endWidth'
    ])if (payload[key] !== undefined && payload[key] !== 0) throw new KJValidationError(`Contour sources do not support nonzero ${key}`);
    for (const key of [
        'materialId',
        'plotStyleId',
        'parentInsertId'
    ])if (payload[key] != null) throw new KJValidationError(`Contour sources do not support ${key}`);
    if (payload.dxfFlags !== undefined && payload.dxfFlags !== 0 && payload.dxfFlags !== 1 && !(allowPlinegen && (payload.dxfFlags === 128 || payload.dxfFlags === 129))) throw new KJValidationError('Contour sources do not support fitted, spline or 3D polyline flags');
}
function polylineContour(payload, maximum = MAX_VERTICES) {
    if (payload.closed !== true || !Array.isArray(payload.vertices)) throw new KJValidationError('Contour polylines must be closed');
    return {
        closed: true,
        vertices: polylineVertices(payload, maximum)
    };
}
function polylineVertices(payload, maximum = MAX_VERTICES) {
    if (!Array.isArray(payload.vertices)) throw new KJValidationError('Expected polyline vertices');
    if (maximum > MAX_VERTICES && payload.vertices.length > maximum) algebraicLimit('Polyline exceeds the arrangement span budget');
    const vertices = payload.vertices.map((entry)=>{
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new KJValidationError('Contour source vertices require native point/bulge objects');
        const value = entry;
        for (const key of [
            'startWidth',
            'endWidth'
        ])if (value[key] !== undefined && value[key] !== 0) throw new KJValidationError('Contour sources do not support polyline widths');
        return {
            point: value.point,
            ...value.bulge === undefined ? {} : {
                bulge: value.bulge
            }
        };
    });
    return normalizeVertices(vertices, maximum);
}
function sourceContour(entity, tol) {
    validateContourEntity(entity);
    const payload = entity.payload;
    if (entity.type === 'CIRCLE') {
        const center = payload.center;
        if (!Array.isArray(center) || center.length !== 3 || center[2] !== 0) throw new KJValidationError('Contour circles require an XY center');
        const x = finite(center[0], 'Circle center x'), y = finite(center[1], 'Circle center y'), radius = finite(payload.radius, 'Circle radius');
        if (radius <= 0) throw new KJValidationError('Contour circles require a positive radius');
        const positiveX = x + radius, negativeX = x - radius;
        const measuredRadialError = Math.max(Math.abs(additionResidual(x, radius, positiveX)), Math.abs(additionResidual(x, -radius, negativeX)));
        const radialError = measuredRadialError === 0 ? 0 : adjacentPositive(measuredRadialError, true);
        if (radialError > tol) throw new KJValidationError('Circle contour endpoints cannot preserve the source radius within the requested tolerance', {
            radius,
            tolerance: tol,
            radialError
        });
        return {
            contour: {
                closed: true,
                vertices: [
                    {
                        point: [
                            positiveX,
                            y,
                            0
                        ],
                        bulge: 1
                    },
                    {
                        point: [
                            negativeX,
                            y,
                            0
                        ],
                        bulge: 1
                    }
                ]
            },
            sourceBoundaryError: radialError
        };
    }
    return {
        contour: polylineContour(payload),
        sourceBoundaryError: 0
    };
}
export async function previewAlgebraicNetwork(document, input, options = {}) {
    const { revision, sourceIds, segmentIndices, curves } = algebraicInput(()=>{
        const limit = networkData(input, options);
        keys(input, [
            'expectedRevision',
            'ids'
        ], 'Network preview');
        const { expectedRevision: revision, ids } = input;
        if (!Number.isSafeInteger(revision) || revision < 0) throw new KJValidationError('Expected a nonnegative revision');
        assertRevision(document, revision);
        if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) throw new KJValidationError('Expected distinct curve IDs');
        if (ids.length > limit) algebraicLimit('A network accepts at most ' + limit + ' curves');
        const sourceIds = [], segmentIndices = [], curves = [];
        const owners = new Set();
        for (const id of ids){
            if (typeof id !== 'string' || !id.trim()) throw new KJValidationError('Invalid curve ID');
            const entity = document.getObject(id);
            if (!entity || entity.kind !== 'entity' || entity.erased) throw new KJValidationError('Curve is missing or erased');
            owners.add(entity.ownerId);
            if (owners.size > 1) throw new KJValidationError('Network sources must have the same owner');
            validatePlanarAttributes(entity.payload, entity.type === 'POLYLINE' || entity.type === 'LWPOLYLINE');
            const p = entity.payload;
            const append = (curve, i = 0)=>{
                if (curves.length >= limit) algebraicLimit('A network accepts at most ' + limit + ' spans');
                sourceIds.push(id);
                segmentIndices.push(i);
                curves.push(curve);
            };
            switch(entity.type){
                case 'LINE':
                    append({
                        start: algebraicXY(p.start),
                        end: algebraicXY(p.end),
                        bulge: 0
                    });
                    break;
                case 'CIRCLE':
                    append(normalizeCircle({
                        center: p.center,
                        radius: p.radius,
                        clockwise: false
                    }));
                    break;
                case 'ARC':
                    {
                        const clockwise = p.clockwise === undefined ? false : p.clockwise;
                        const circle = normalizeCircle({
                            center: p.center,
                            radius: p.radius,
                            clockwise
                        });
                        const startAngle = finite(p.startAngle, 'ARC start angle', Number.MAX_VALUE);
                        const endAngle = finite(p.endAngle, 'ARC end angle', Number.MAX_VALUE);
                        const original = resolveArcDegrees(entity.source, p, startAngle, endAngle);
                        for (const key of [
                            'startAngleDegrees',
                            'endAngleDegrees'
                        ]){
                            const d = original[key];
                            if (d !== undefined && Math.abs(d) <= 360 && d % 45 === 0) delete original[key];
                        }
                        append({
                            ...circle,
                            startAngle,
                            endAngle,
                            ...original
                        });
                        break;
                    }
                case 'POLYLINE':
                case 'LWPOLYLINE':
                    {
                        if (entity.type === 'POLYLINE' && Array.isArray(p.vertices)) {
                            for (const vertex of p.vertices){
                                if (vertex?.dxfFlags !== undefined && vertex.dxfFlags !== 0) throw new KJValidationError('Expected ordinary 2D POLYLINE vertices');
                            }
                        }
                        if (p.closed !== undefined && typeof p.closed !== 'boolean') throw new KJValidationError('Invalid closure flag');
                        const vertices = polylineVertices(p, limit + (p.closed ? 0 : 1));
                        for(let i = 0; i < vertices.length - (p.closed ? 0 : 1); i++){
                            const { point: start, bulge } = vertices[i];
                            append({
                                start,
                                end: vertices[(i + 1) % vertices.length].point,
                                bulge: bulge ?? 0
                            }, i);
                        }
                        break;
                    }
                default:
                    throw new KJValidationError('Expected LINE, ARC, CIRCLE, LWPOLYLINE or 2D POLYLINE');
            }
        }
        return {
            revision,
            sourceIds,
            segmentIndices,
            curves
        };
    });
    const { network: graph } = await computeAuditedAlgebraicNetwork(curves, options);
    assertRevision(document, revision);
    return deepFreeze({
        revision,
        units: document.header.units,
        sourceIds,
        segmentIndices,
        graph
    });
}
export async function previewAlgebraicRegion(document, input, options = {}) {
    const { operation, expectedRevision, sourceIds, operands } = algebraicInput(()=>{
        plainData(input, ARRANGEMENT_NODES);
        keys(input, [
            'operation',
            'expectedRevision',
            'operands'
        ], 'Algebraic preview');
        const { operation, expectedRevision, operands } = input;
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !regionOperation(operation) || !Array.isArray(operands) || operands.length !== 2) throw new KJValidationError('Expected a revision, Boolean operation and two selections');
        assertRevision(document, expectedRevision);
        const owners = new Set(), sourceIds = [];
        let count = 0;
        const read = (selection)=>{
            keys(selection, [
                'fillRule',
                'ids'
            ], 'Region selection');
            const { fillRule, ids } = selection;
            if (fillRule !== 'evenodd' && fillRule !== 'nonzero' || !Array.isArray(ids) || ids.length > arrangementSpanLimit / 2 || new Set(ids).size !== ids.length) throw new KJValidationError('Expected a fill rule and distinct IDs within each operand');
            const contours = ids.map((id)=>{
                if (typeof id !== 'string' || !id.trim()) throw new KJValidationError('Invalid contour ID');
                const entity = document.getObject(id);
                if (!entity) throw new KJValidationError('Contour source is missing or erased');
                owners.add(entity.ownerId);
                if (owners.size > 1) throw new KJValidationError('Contour sources must have the same owner');
                sourceIds.push(id);
                validateContourEntity(entity);
                const source = entity.type === 'CIRCLE' ? normalizeCircle({
                    center: entity.payload.center,
                    radius: entity.payload.radius,
                    clockwise: false
                }) : polylineContour(entity.payload, arrangementSpanLimit);
                count += 'center' in source ? 2 : source.vertices.length;
                if (count > arrangementSpanLimit) algebraicLimit('Region request exceeds ' + arrangementSpanLimit + ' total vertices');
                return source;
            });
            return {
                fillRule,
                contours
            };
        };
        return {
            operation,
            expectedRevision,
            sourceIds,
            operands: [
                read(operands[0]),
                read(operands[1])
            ]
        };
    });
    const graph = await constructRegion({
        operation,
        operands
    }, options);
    assertRevision(document, expectedRevision);
    return deepFreeze({
        revision: expectedRevision,
        units: document.header.units,
        sourceIds,
        graph
    });
}
function assertRevision(document, revision) {
    if (document.revision !== revision) throw new KJRevisionConflictError(revision, document.revision, {
        documentId: document.id
    });
}
function sources(document, request) {
    assertRevision(document, request.expectedRevision);
    const state = document.snapshot();
    if (state.header.units !== request.units) throw new KJValidationError('Contour edit units do not match the drawing', {
        expected: request.units,
        actual: state.header.units
    });
    const entities = request.ids.map((id)=>{
        const entity = document.getObject(id);
        if (!entity) throw new KJValidationError(`Contour source is missing or erased: ${id}`);
        return entity;
    });
    const tol = tolerance(request.tolerance);
    const converted = entities.map((entity)=>sourceContour(entity, tol));
    const contours = converted.map((source)=>source.contour);
    const sourceBoundaryError = Math.max(...converted.map((source)=>source.sourceBoundaryError));
    if (sourceBoundaryError > 0) {
        if (request.operation !== 'offset' || entities.length !== 1) throw new KJValidationError('Inexact CIRCLE conversion is supported only for a single-source offset; boolean and multi-source operations require exactly representable circle endpoints', {
            sourceBoundaryError,
            operation: request.operation,
            sourceCount: entities.length
        });
        const distance = finite(request.distance, 'Contour offset distance');
        const resultRadius = entities[0].payload.radius + distance;
        if (distance < 0 && Math.abs(resultRadius) <= sourceBoundaryError) throw new KJValidationError('CIRCLE erosion is within the source conversion uncertainty at the disappearance threshold', {
            sourceBoundaryError,
            radius: entities[0].payload.radius,
            distance,
            resultRadius
        });
    }
    const backendTolerance = sourceBoundaryError === 0 ? tol : adjacentPositive(tol - sourceBoundaryError, false);
    if (backendTolerance < 1e-9) throw new KJValidationError('Source conversion leaves less than the minimum native tolerance budget', {
        tolerance: tol,
        sourceBoundaryError,
        backendTolerance
    });
    const styleOf = (entity)=>Object.fromEntries(STYLE_KEYS.filter((key)=>entity.payload[key] !== undefined).map((key)=>[
                key,
                clone(entity.payload[key])
            ]));
    const style = styleOf(entities[0]);
    if (style.layerId === undefined && state.tables.layers.currentId) style.layerId = state.tables.layers.currentId;
    if (!style.layerId) throw new KJValidationError('Contour source requires a valid drawing layer');
    const layer = document.getObject(style.layerId);
    if (!layer || layer.type !== 'LAYER' || layer.payload.locked === true || layer.payload.frozen === true || layer.payload.visible === false) throw new KJValidationError('Contour destination layer must exist and be visible, thawed and unlocked');
    for (const entity of entities){
        const ownStyle = styleOf(entity);
        if (ownStyle.layerId === undefined && state.tables.layers.currentId) ownStyle.layerId = state.tables.layers.currentId;
        if (entity.ownerId !== entities[0].ownerId || stableHash(ownStyle) !== stableHash(style)) throw new KJValidationError('Contour sources must have the same owner and compatible drawing styles');
    }
    return {
        entities,
        contours,
        style,
        sourceBoundaryError,
        backendTolerance
    };
}
async function prepare(document, input, options) {
    const request = normalizeEditRequest(input), read = sources(document, request);
    const geometry = await computePlanarContours({
        operation: request.operation,
        contours: read.contours,
        ...request.distance === undefined ? {} : {
            distance: request.distance
        },
        tolerance: read.backendTolerance
    }, options);
    assertRevision(document, request.expectedRevision);
    if (request.expectedGeometryDigest !== undefined && request.expectedGeometryDigest !== geometry.receipt.geometryDigest) throw new KJValidationError('Contour geometry differs from the reviewed preview');
    const receipt = {
        ...geometry.receipt,
        tolerance: tolerance(request.tolerance),
        sourceBoundaryError: read.sourceBoundaryError,
        backendTolerance: read.backendTolerance
    };
    const preview = deepFreeze({
        ...geometry,
        receipt,
        sourceIds: [
            ...request.ids
        ],
        sourceDigest: stableHash(read.entities),
        units: request.units,
        revisionBefore: request.expectedRevision
    });
    return {
        request,
        preview,
        ...read
    };
}
export async function previewPlanarContourEdit(document, request, options = {}) {
    return (await prepare(document, request, options)).preview;
}
export async function applyPlanarContourEdit(document, input, options = {}) {
    keys(options, [
        'wasmBytes',
        'wasmUrl',
        'author',
        'commandEnvelope'
    ], 'Contour apply options');
    const { author, commandEnvelope, ...backendOptions } = options;
    if (commandEnvelope != null) keys(commandEnvelope, [
        'id',
        'schema',
        'schemaVersion',
        'origin'
    ], 'Contour command envelope provenance');
    const { request, preview, entities, style } = await prepare(document, input, backendOptions);
    if (preview.contours.length === 0) {
        assertRevision(document, request.expectedRevision);
        return deepFreeze({
            ...preview,
            resultIds: [],
            revisionAfter: document.revision
        });
    }
    const commandId = request.operation === 'offset' ? 'CONTOUROFFSET' : 'CONTOURBOOLEAN';
    const resultIds = await document.transact('Create planar contour result', (transaction)=>{
        const scope = createCommandEditScope(transaction, commandId);
        if (stableHash(request.ids.map((id)=>transaction.getObject(id))) !== preview.sourceDigest) throw new KJValidationError('Contour source records changed before commit');
        const ids = preview.contours.map((contour)=>scope.transaction.createEntity('LWPOLYLINE', {
                ...clone(style),
                closed: true,
                elevation: 0,
                normal: [
                    0,
                    0,
                    1
                ],
                vertices: contour.vertices.map((vertex)=>({
                        point: [
                            ...vertex.point
                        ],
                        bulge: vertex.bulge ?? 0,
                        startWidth: 0,
                        endWidth: 0
                    }))
            }, {
                ownerId: entities[0].ownerId,
                source: {
                    derivedFromIds: [
                        ...request.ids
                    ],
                    contourOperation: request.operation,
                    geometryDigest: preview.receipt.geometryDigest
                }
            }).id);
        scope.validate();
        return ids;
    }, {
        expectedRevision: request.expectedRevision,
        author,
        source: `command:${commandId}`,
        metadata: {
            commandId,
            commandEnvelopeId: commandEnvelope?.id ?? null,
            commandProtocol: commandEnvelope ? `${commandEnvelope.schema}@${commandEnvelope.schemaVersion}` : null,
            commandOrigin: commandEnvelope?.origin ?? null,
            sourceIds: [
                ...request.ids
            ],
            geometryReceipt: clone(preview.receipt)
        }
    });
    return deepFreeze({
        ...preview,
        resultIds,
        revisionAfter: request.expectedRevision + 1
    });
}
export async function computePlanarContourSequence(input, options = {}) {
    plainData(input);
    keys(input, [
        'initial',
        'steps',
        'tolerance',
        'translationBudget'
    ], 'Contour sequence');
    const tol = tolerance(input.tolerance);
    const limit = input.translationBudget === undefined ? undefined : finite(input.translationBudget, 'Translation budget');
    if (limit !== undefined && limit < 0) throw new KJValidationError('Translation budget must be nonnegative');
    if (!Array.isArray(input.initial) || !input.initial.length || !Array.isArray(input.steps) || !input.steps.length || input.steps.length > 128) throw new KJValidationError('A sequence needs input contours and 1-128 steps');
    const plan = clone(input);
    let contours = plan.initial;
    const steps = [];
    let geometry;
    let translationErrorSum = 0;
    for (const [index, step] of plan.steps.entries()){
        try {
            keys(step, [
                'operation',
                'operand',
                'distance'
            ], 'Contour step');
            const offset = operation(step.operation) === 'offset';
            if (!contours.length) throw new KJValidationError('The previous result is empty');
            if (!offset && (contours.length !== 1 || geometry?.contours[0]?.hole)) throw new KJValidationError('A Boolean step needs exactly one filled exterior without holes');
            if (offset ? Object.hasOwn(step, 'operand') : Object.hasOwn(step, 'distance')) throw new KJValidationError('Unexpected argument for this step');
            geometry = await computePlanarContours(step.operation === 'offset' ? {
                operation: step.operation,
                contours,
                distance: step.distance,
                tolerance: tol
            } : {
                operation: step.operation,
                contours: [
                    contours[0],
                    step.operand
                ],
                tolerance: tol
            }, options);
            const error = geometry.receipt.validation?.maxTranslationError;
            if (error === undefined || translationErrorSum === null) translationErrorSum = null;
            else {
                const sum = translationErrorSum + error;
                translationErrorSum = additionResidual(translationErrorSum, error, sum) > 0 ? adjacentPositive(sum, true) : sum;
            }
            if (limit !== undefined && (translationErrorSum === null || translationErrorSum > limit)) throw new KJValidationError('The sequence translation budget cannot be met or measured');
            steps.push(geometry.receipt);
            contours = geometry.contours.map(({ closed, vertices })=>({
                    closed,
                    vertices
                }));
        } catch (error) {
            throw new KJValidationError(`Contour step ${index + 1} refused: ${error instanceof Error ? error.message : String(error)}`, {
                stepIndex: index,
                completedSteps: steps.length,
                diagnostic: error instanceof KJValidationError ? error.details : null
            });
        }
    }
    return deepFreeze({
        geometry: geometry,
        steps,
        translationErrorSum
    });
}
export function comparePlanarContourReadback(expected, reopened) {
    function cycles(input) {
        plainData(input, 300000);
        if (!Array.isArray(input) || input.length > MAX_RESULT_CONTOURS) throw new KJValidationError('Readback exceeds ring count or has invalid structure');
        let total = 0;
        return input.map((ring)=>{
            if (ring?.closed !== true) throw new KJValidationError('Readback requires explicitly closed contours');
            if (!Array.isArray(ring.vertices)) throw new KJValidationError('Invalid readback vertices');
            const v = normalizeVertices(ring.vertices.map((vertex)=>{
                keys(vertex, [
                    'point',
                    'bulge',
                    'startWidth',
                    'endWidth'
                ], 'Readback vertex');
                return {
                    point: vertex.point,
                    bulge: vertex.bulge
                };
            }), MAX_RESULT_VERTICES);
            total += v.length;
            if (total > MAX_RESULT_VERTICES) throw new KJValidationError('Readback exceeds the vertex budget');
            const positions = new Set();
            let start = 0;
            for(let i = 0; i < v.length; i++){
                const [x, y] = v[i].point;
                const key = x + ',' + y;
                if (positions.has(key)) throw new KJValidationError('Readback requires rings without repeated vertices');
                positions.add(key);
                const [u, w] = v[start].point;
                if (x < u || x === u && y < w) start = i;
            }
            return JSON.stringify(v.slice(start).concat(v.slice(0, start)).map(({ point, bulge })=>[
                    point[0],
                    point[1],
                    bulge
                ]));
        });
    }
    const before = cycles(expected), after = cycles(reopened);
    const available = new Map();
    for (const [index, cycle] of after.entries()){
        const bucket = available.get(cycle) ?? [];
        bucket.push(index);
        available.set(cycle, bucket);
    }
    const missingExpected = [];
    for (const [index, cycle] of before.entries()){
        if (available.get(cycle)?.pop() === undefined) missingExpected.push(index);
    }
    const unmatchedReadback = Array.from(available.values()).flat().sort((a, b)=>a - b);
    const matched = !unmatchedReadback.length && !missingExpected.length;
    return deepFreeze({
        status: matched ? 'verified_checked' : 'unverified',
        checksPassed: [
            'closed-xy',
            'finite-vertices',
            ...matched ? [
                'exact-oriented-bulge-cycles'
            ] : []
        ],
        omitted: [
            'source-validity',
            'units',
            'widths',
            'styles',
            'independent-set-equivalence'
        ],
        missingExpected,
        unmatchedReadback
    });
}
export function certifyPlanarBoolean(input, contours) {
    try {
        plainData(input, 4096);
        plainData(contours, 4096);
        input = clone(input);
        contours = clone(contours);
    } catch  {
        return {
            status: 'unverified',
            reason: 'invalid-data',
            slabs: 0,
            checksPassed: [],
            omitted: [
                'exact-set-equivalence'
            ]
        };
    }
    return checkExactBoolean(input, contours);
}
