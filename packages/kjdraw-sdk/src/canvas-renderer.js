// Generated from canvas-renderer.ts by scripts/build-typescript.mjs. Do not edit directly.
import { drawShxText, measureShxText } from './format-tools-shx.js';
import { tracePreview } from './geometry/trace-preview.js';
import { multiLeaderPreview } from './geometry/multileader-preview.js';
import { NavigationBuffer, navigation } from './canvas-navigation.js';
import { yieldImportTask } from './import-scheduler.js';
import { multiply3, rotation3, scale3, similarityScale3, transformEntityPayload, transformPoint3, translation3 } from './geometry/index.js';
import { getDocumentSnapSettings, nearestPointOnEntity2, prepareSnapIndex } from './snapping.js';
import { normalizeSplineDefinition, splinePoint2 } from './geometry/curves.js';
import { projectDimension } from './geometry/annotation.js';
import { hatchPatternLines, hatchStrokes } from './geometry/hatch.js';
import { createHatchStrokeCoverage } from './geometry/hatch-coverage.js';
import { getEntityGrips } from './grips.js';
import { attributeHidden, insertAttributes, isAttachedAttribute, visibleAttribute } from './attribute-display.js';
import { layoutCadText } from './geometry/text-layout.js';
import { layoutCanvasMText } from './geometry/canvas-mtext.js';
import { sampleHatchSpline } from './geometry/hatch-boundary.js';
import { effectiveLinetypeScale } from './linetype-scale.js';
import { resolvePhysicalPlotPaper } from './plot-settings.js';
import { displayedEntityBounds, hitTestDisplayedEntity, isEntitySelectable, selectEntitiesInBox, selectEntitiesByFence } from './selection-geometry.js';
const MAX_LINE_WINDOW = 131072;
function sourcePosition(entity) {
    if (entity.type !== 'LINE') return -1;
    const source = entity.source;
    const index = source?.entityIndex;
    return source?.format === 'DXF' && typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 ? index : -1;
}
function lineBounds(payload) {
    const a = payload.start, b = payload.end;
    if (!Array.isArray(a) || !Array.isArray(b)) return;
    const x = Number(a[0]), y = Number(a[1]), u = Number(b[0]), v = Number(b[1]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(u) && Number.isFinite(v)) {
        return [
            Math.min(x, u),
            Math.min(y, v),
            Math.max(x, u),
            Math.max(y, v)
        ];
    }
}
function lineSnapScale(scale, entity, box) {
    if (entity.type !== 'LINE' || !box || !Array.isArray(entity.payload.start) || !Array.isArray(entity.payload.end)) return null;
    const next = Math.max(scale, Math.abs(box[0]), Math.abs(box[1]), Math.abs(box[2]), Math.abs(box[3]));
    return next <= 1e100 && Math.max(box[2] - box[0], box[3] - box[1]) > 1e-4 ? next : null;
}
function orderedCells(scene, x0, x1, y0, y1) {
    const n = scene.divisions, total = scene.entities.length;
    if ((x1 - x0 + 1) * (y1 - y0 + 1) * 128 < n * n || total < 8192) {
        const selected = new Set(scene.globals);
        for(let y = y0; y <= y1; y++)for(let x = x0; x <= x1; x++){
            const bucket = scene.buckets[y * n + x];
            if (bucket) for (const index of bucket)selected.add(index);
        }
        return [
            ...selected
        ].sort((a, b)=>a - b);
    }
    const words = new Uint32Array(Math.ceil(total / 32));
    let count = 0;
    const collect = (bucket)=>{
        for (const i of bucket){
            const word = i >>> 5, bit = 1 << (i & 31), old = words[word];
            if (!(old & bit)) {
                words[word] = old | bit;
                count++;
            }
        }
    };
    collect(scene.globals);
    for(let y = y0; y <= y1; y++)for(let x = x0; x <= x1; x++){
        const bucket = scene.buckets[y * n + x];
        if (bucket) collect(bucket);
    }
    const sorted = new Uint32Array(count);
    let index = 0;
    for(let i = 0; i < words.length; i++){
        let bits = words[i];
        while(bits){
            sorted[index++] = i * 32 + 31 - Math.clz32(bits & -bits);
            bits &= bits - 1;
        }
    }
    return sorted;
}
function cell(value, min, max, divisions) {
    return Math.max(0, Math.min(divisions - 1, Math.floor((value - min) / (max - min) * divisions)));
}
function changeMembership(indices, index, add) {
    if (add) indices.push(index);
    else {
        const position = indices.indexOf(index);
        if (position >= 0) indices.splice(position, 1);
    }
}
function indexBounds(scene, index, add) {
    scene.window = undefined;
    const box = scene.bounds[index];
    if (!box) return changeMembership(scene.globals, index, add);
    const [minX, minY, maxX, maxY] = scene.extent;
    if (box[0] < minX || box[1] < minY || box[2] > maxX || box[3] > maxY) {
        scene.outside += add ? 1 : -1;
        return changeMembership(scene.globals, index, add);
    }
    const n = scene.divisions;
    const x0 = cell(box[0], minX, maxX, n), x1 = cell(box[2], minX, maxX, n);
    const y0 = cell(box[1], minY, maxY, n), y1 = cell(box[3], minY, maxY, n);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 256) return changeMembership(scene.globals, index, add);
    for(let y = y0; y <= y1; y++)for(let x = x0; x <= x1; x++){
        const bucket = scene.buckets[y * n + x] ??= [];
        changeMembership(bucket, index, add);
    }
}
const HATCH_RASTER_PIXEL_LIMIT = 1048576;
const HATCH_RASTER_FRAME_WORK = 4000000;
const HATCH_RASTER_CACHE_BYTES = 32 * 1024 * 1024;
const DARK_PALETTE = Object.freeze([
    '#d8e6f3',
    '#ff767d',
    '#f2d46f',
    '#7ce38b',
    '#62d8e8',
    '#75a7ff',
    '#c997ff',
    '#f29fd1',
    '#9fb4c8'
]);
const LIGHT_PALETTE = Object.freeze([
    '#23364a',
    '#c52f3a',
    '#9b7416',
    '#247a39',
    '#147383',
    '#2a5fc4',
    '#7441a4',
    '#9d3d78',
    '#53687d'
]);
const APPROXIMATE_TYPES = new Set([
    'SPLINE',
    'TEXT',
    'MTEXT',
    'ATTDEF',
    'ATTRIB',
    'HATCH',
    'LEADER',
    'MLEADER',
    'DIMENSION',
    'TABLE',
    'IMAGE',
    'SOLID3D'
]);
function hsv(hue, saturation, value) {
    const chroma = value * saturation;
    const section = (hue % 360 + 360) % 360 / 60;
    const second = chroma * (1 - Math.abs(section % 2 - 1));
    const [r1, g1, b1] = section < 1 ? [
        chroma,
        second,
        0
    ] : section < 2 ? [
        second,
        chroma,
        0
    ] : section < 3 ? [
        0,
        chroma,
        second
    ] : section < 4 ? [
        0,
        second,
        chroma
    ] : section < 5 ? [
        second,
        0,
        chroma
    ] : [
        chroma,
        0,
        second
    ];
    const match = value - chroma;
    const valueOf = (component)=>Math.round((component + match) * 255).toString(16).padStart(2, '0');
    return `#${valueOf(r1)}${valueOf(g1)}${valueOf(b1)}`;
}
export function aciColor(input, theme = 'dark') {
    const index = Math.max(0, Math.min(255, Math.trunc(finite(input, 7))));
    const basics = theme === 'dark' ? [
        '#d8e6f3',
        '#ff0000',
        '#ffff00',
        '#00ff00',
        '#00ffff',
        '#0000ff',
        '#ff00ff',
        '#ffffff',
        '#808080',
        '#c0c0c0'
    ] : [
        '#23364a',
        '#ff0000',
        '#b59a00',
        '#008f19',
        '#008f8f',
        '#0000ff',
        '#c000c0',
        '#111111',
        '#808080',
        '#404040'
    ];
    if (index < 10) return basics[index];
    if (index >= 250) return [
        '#333333',
        '#505050',
        '#696969',
        '#828282',
        '#bebebe',
        theme === 'dark' ? '#ffffff' : '#111111'
    ][index - 250];
    const ramp = (index - 10) % 10, hue = Math.floor((index - 10) / 10) * 15;
    const values = [
        1,
        1,
        0.65,
        0.65,
        0.5,
        0.5,
        0.3,
        0.3,
        0.15,
        0.15
    ];
    return hsv(hue, ramp % 2 ? 0.5 : 1, values[ramp]);
}
function explicitColor(input) {
    if (typeof input === 'string' && /^(?:#[0-9a-f]{3,8}|rgb|hsl)/i.test(input.trim())) return input.trim();
    const value = Number(input);
    if (Number.isInteger(value) && value >= 0 && value <= 0xffffff) return `#${value.toString(16).padStart(6, '0')}`;
    return null;
}
function normalX(dx, dy) {
    const length = Math.hypot(dx, dy);
    return length && Number.isFinite(length) ? Math.min(1, Math.abs(dy) / length + 1e-12) : 1;
}
function sameStroke(a, b) {
    return a.layerId === b.layerId && a.color === b.color && a.trueColor === b.trueColor && a.lineweight === b.lineweight && a.transparency === b.transparency && a.linetypeId === b.linetypeId && a.linetypeName === b.linetypeName && a.linetypeScale === b.linetypeScale;
}
function point2(input) {
    if (!Array.isArray(input)) return null;
    const x = Number(input[0]), y = Number(input[1]);
    return Number.isFinite(x) && Number.isFinite(y) ? [
        x,
        y
    ] : null;
}
function points(input) {
    if (!Array.isArray(input)) return [];
    return input.map((value)=>point2(value?.point ?? value)).filter((value)=>value !== null);
}
function uniformTransformScale(matrix) {
    const sx = Math.hypot(matrix[0] ?? 1, matrix[1] ?? 0), sy = Math.hypot(matrix[2] ?? 0, matrix[3] ?? 1);
    const dot = (matrix[0] ?? 1) * (matrix[2] ?? 0) + (matrix[1] ?? 0) * (matrix[3] ?? 1);
    const tolerance = 1e-10 * Math.max(sx, sy, 1);
    return sx > 0 && sy > 0 && Math.abs(sx - sy) <= tolerance && Math.abs(dot) <= tolerance * Math.max(sx, sy) ? sx : null;
}
function finite(value, fallback = 0) {
    const result = Number(value);
    return Number.isFinite(result) ? result : fallback;
}
function toleranceRows(value) {
    const glyphs = {
        j: '⌖',
        r: '◎',
        i: '≡',
        f: '∥',
        b: '⊥',
        a: '∠',
        g: '⌭',
        c: '▱',
        e: '○',
        u: '—',
        d: '⌒',
        k: '⌢',
        h: '↗',
        t: '⇗',
        n: '⌀',
        m: 'Ⓜ',
        l: 'Ⓛ',
        s: 'Ⓢ',
        p: 'Ⓟ'
    };
    return String(value ?? '').split('^J').filter(Boolean).map((row)=>{
        const cells = row.split('%%v').map((cell)=>cell.replace(/\{\\Fgdt;([a-z])\}/gu, (_, code)=>glyphs[code] ?? code));
        while(cells.at(-1) === '')cells.pop();
        return cells.length ? cells : [
            ''
        ];
    });
}
function splineSamples(payload) {
    const definition = normalizeSplineDefinition({
        degree: finite(payload.degree, 3),
        controlPoints: points(payload.controlPoints),
        ...Array.isArray(payload.knots) ? {
            knots: payload.knots.map(Number)
        } : {},
        ...Array.isArray(payload.weights) ? {
            weights: payload.weights.map(Number)
        } : {}
    });
    const knots = [
        ...new Set(definition.knots.slice(definition.degree, definition.controlPoints.length + 1))
    ];
    const result = [];
    for(let span = 1; span < knots.length; span++){
        const a = knots[span - 1], b = knots[span];
        for(let step = span === 1 ? 0 : 1; step <= 24; step++)result.push(splinePoint2(definition, a + (b - a) * step / 24));
    }
    return result;
}
function colorIndex(value) {
    const index = Math.abs(Math.trunc(finite(value, 7)));
    return index % DARK_PALETTE.length;
}
function normalizeSweep(start, end) {
    let sweep = end - start;
    while(sweep <= 0)sweep += Math.PI * 2;
    return sweep;
}
function bulgeSegment(start, end, bulge) {
    if (Math.abs(bulge) < 1e-10) return [
        start,
        end
    ];
    const dx = end[0] - start[0], dy = end[1] - start[1];
    const chord = Math.hypot(dx, dy);
    if (!(chord > 0)) return [
        start
    ];
    const theta = 4 * Math.atan(bulge);
    const midpoint = [
        (start[0] + end[0]) / 2,
        (start[1] + end[1]) / 2
    ];
    const offset = chord * (1 - bulge * bulge) / (4 * bulge);
    const center = [
        midpoint[0] - dy / chord * offset,
        midpoint[1] + dx / chord * offset
    ];
    const startAngle = Math.atan2(start[1] - center[1], start[0] - center[0]);
    const segments = Math.max(8, Math.ceil(Math.abs(theta) / (Math.PI / 18)));
    const radius = Math.hypot(start[0] - center[0], start[1] - center[1]);
    return Array.from({
        length: segments + 1
    }, (_, index)=>{
        const angle = startAngle + theta * index / segments;
        return [
            center[0] + Math.cos(angle) * radius,
            center[1] + Math.sin(angle) * radius
        ];
    });
}
function polylineSamples(payload) {
    const vertices = Array.isArray(payload.vertices) ? payload.vertices : [];
    const output = [];
    for(let index = 0; index < vertices.length; index += 1){
        const source = vertices[index];
        const start = point2(source?.point ?? source);
        const nextSource = vertices[(index + 1) % vertices.length];
        const end = point2(nextSource?.point ?? nextSource);
        if (!start) continue;
        if (!end || index === vertices.length - 1 && payload.closed !== true) {
            if (!output.length || output.at(-1) !== start) output.push(start);
            continue;
        }
        const sampled = bulgeSegment(start, end, finite(source?.bulge));
        output.push(...output.length ? sampled.slice(1) : sampled);
    }
    return output;
}
function viewportClip(document, viewport) {
    const id = viewport.payload.clippingBoundaryId;
    if (id == null) return null;
    if (typeof id !== 'string' || !id) return 'invalid';
    const boundary = document.getObject(id), payload = boundary?.payload;
    if (!boundary || boundary.erased || boundary.kind !== 'entity' || boundary.ownerId !== viewport.ownerId || !payload) return 'invalid';
    if (boundary.type === 'CIRCLE') {
        const center = point2(payload.center), radius = Number(payload.radius);
        if (!center || !Number.isFinite(radius) || radius <= 0 || Number(payload.center?.[2] ?? 0) !== 0 || finite(payload.thickness) !== 0 || payload.normal && JSON.stringify(payload.normal) !== '[0,0,1]' || payload.extrusionDirection && JSON.stringify(payload.extrusionDirection) !== '[0,0,1]') return 'invalid';
        return {
            kind: 'circle',
            center,
            radius
        };
    }
    if (boundary.type === 'ELLIPSE') {
        const center = point2(payload.center), axis = point2(payload.majorAxis), ratio = Number(payload.ratio), start = Number(payload.startParameter ?? 0), end = Number(payload.endParameter ?? Math.PI * 2);
        const radius = axis ? Math.hypot(axis[0], axis[1]) : 0;
        if (!center || !axis || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1 || !(radius > 0) || !Number.isFinite(start) || !Number.isFinite(end) || Math.abs(end - start - Math.PI * 2) > 1e-12 || Number(payload.center?.[2] ?? 0) !== 0 || Number(payload.majorAxis?.[2] ?? 0) !== 0 || finite(payload.thickness) !== 0 || payload.normal && JSON.stringify(payload.normal) !== '[0,0,1]' || payload.extrusionDirection && JSON.stringify(payload.extrusionDirection) !== '[0,0,1]') return 'invalid';
        return {
            kind: 'ellipse',
            center,
            radius,
            ratio,
            rotation: Math.atan2(axis[1], axis[0])
        };
    }
    if (boundary.type !== 'LWPOLYLINE' && boundary.type !== 'POLYLINE') return 'invalid';
    if (payload.closed !== true || finite(payload.elevation) !== 0 || finite(payload.constantWidth) !== 0 || boundary.type === 'POLYLINE' && (finite(payload.dxfFlags) & (8 | 16 | 64)) !== 0) return 'invalid';
    if (!Array.isArray(payload.vertices) || payload.vertices.length < 3 || payload.vertices.length > 4096) return 'invalid';
    for (const value of payload.vertices){
        const row = value && typeof value === 'object' && !Array.isArray(value) ? value : null;
        const point = row?.point ?? value;
        if (!Array.isArray(point) || point.length < 2 || !Number.isFinite(Number(point[0])) || !Number.isFinite(Number(point[1])) || Number(point[2] ?? 0) !== 0 || !Number.isFinite(Number(row?.bulge ?? 0)) || Number(row?.startWidth ?? 0) !== 0 || Number(row?.endWidth ?? 0) !== 0) return 'invalid';
    }
    const samples = polylineSamples(payload);
    if (samples.length < 3 || samples.length > 65536) return 'invalid';
    let area = 0;
    for(let index = 0; index < samples.length; index++){
        const a = samples[index], b = samples[(index + 1) % samples.length];
        area += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(area) > 1e-12 ? {
        kind: 'polyline',
        points: samples
    } : 'invalid';
}
function entityPoints(entity) {
    if (entity.type === 'PROXY_ENTITY' && entity.payload.originalType === 'TRACE') return points(tracePreview(entity)?.payload.vertices);
    const payload = entity.payload;
    const output = [];
    if (entity.type === 'VIEWPORT') {
        const center = point2(payload.center), width = finite(payload.width), height = finite(payload.height);
        return center && width > 0 && height > 0 ? [
            [
                center[0] - width / 2,
                center[1] - height / 2
            ],
            [
                center[0] + width / 2,
                center[1] + height / 2
            ]
        ] : [];
    }
    for (const key of [
        'start',
        'end',
        'origin',
        'position',
        'center',
        'textPosition',
        'insertionPoint'
    ]){
        const value = point2(payload[key]);
        if (value) output.push(value);
    }
    output.push(...points(payload.vertices), ...points(payload.controlPoints), ...points(payload.fitPoints), ...points(payload.definitionPoints));
    if (entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') output.push(...polylineSamples(payload));
    if (entity.type === 'CIRCLE' || entity.type === 'ARC') {
        const center = point2(payload.center), radius = Math.abs(finite(payload.radius));
        if (center && radius) output.push([
            center[0] - radius,
            center[1] - radius
        ], [
            center[0] + radius,
            center[1] + radius
        ]);
    }
    if (entity.type === 'DIMENSION') {
        const projection = projectDimension(payload);
        if (projection) {
            output.push(...projection.lines.flat(), ...projection.arrows.flat(), projection.label.position);
            for (const arc of projection.arcs){
                const angles = [
                    arc.startAngle,
                    arc.endAngle
                ];
                for(let quadrant = Math.ceil(arc.startAngle / (Math.PI / 2)); quadrant * Math.PI / 2 <= arc.endAngle; quadrant++)angles.push(quadrant * Math.PI / 2);
                output.push(...angles.map((angle)=>[
                        arc.center[0] + arc.radius * Math.cos(angle),
                        arc.center[1] + arc.radius * Math.sin(angle)
                    ]));
            }
        }
    }
    if (entity.type === 'ELLIPSE') {
        const center = point2(payload.center), axis = point2(payload.majorAxis);
        if (center && axis) {
            const radius = Math.hypot(axis[0], axis[1]);
            output.push([
                center[0] - radius,
                center[1] - radius
            ], [
                center[0] + radius,
                center[1] + radius
            ]);
        }
    }
    for (const loop of Array.isArray(payload.boundaryLoops) ? payload.boundaryLoops : []){
        if (Array.isArray(loop.vertices)) output.push(...polylineSamples({
            vertices: loop.vertices,
            closed: true
        }));
        for (const edge of Array.isArray(loop.edges) ? loop.edges : []){
            if (edge.type === 'LINE') output.push(...points([
                edge.start,
                edge.end
            ]));
            else if (edge.type === 'ARC') {
                const center = point2(edge.center), radius = Math.abs(finite(edge.radius));
                if (center && radius) output.push([
                    center[0] - radius,
                    center[1] - radius
                ], [
                    center[0] + radius,
                    center[1] + radius
                ]);
            } else if (edge.type === 'ELLIPSE') {
                const center = point2(edge.center), axis = point2(edge.majorAxis), ratio = Math.abs(finite(edge.ratio));
                if (center && axis && ratio > 0) {
                    const radius = Math.hypot(axis[0], axis[1]);
                    output.push([
                        center[0] - radius,
                        center[1] - radius
                    ], [
                        center[0] + radius,
                        center[1] + radius
                    ]);
                }
            } else if (edge.type === 'SPLINE') output.push(...points(edge.controlPoints));
        }
    }
    return output;
}
export class KJCanvasRenderer {
    #viewportDiagnostics = [];
    #viewportWorkRemaining = 100000;
    #viewportState = null;
    canvas;
    context;
    camera = {
        centerX: 50,
        centerY: 40,
        scale: 4
    };
    #document = null;
    #spaceId;
    #selection = new Set();
    #theme;
    #grid;
    #pixelRatio;
    #padding;
    #background;
    #selectionColor;
    #showLineweights;
    #plotMode;
    #sceneProvider;
    #spatialScene = null;
    #prepared = new WeakMap();
    #boundsCache = new WeakMap();
    #width = 1;
    #height = 1;
    #fittedCamera = null;
    #disposeDocument = null;
    #observer = null;
    #backingChanges = null;
    #painted = null;
    #navigation = new NavigationBuffer(this, (refresh)=>this.#navigate(refresh));
    #motionContext = null;
    #invalidatePaint = ()=>{
        this.#painted = null;
        this.#navigation.reset();
    };
    #hatchDiagnostics = [];
    #textDrawCount = 0;
    #drawnTextTypes = new Set();
    #hatchWorkRemaining = 100000;
    #hatchSampleWorkRemaining = HATCH_RASTER_FRAME_WORK;
    #hatchSamplePixelsRemaining = HATCH_RASTER_PIXEL_LIMIT;
    #hatchRasterCache = [];
    #blocks = new Map();
    #blockCost = 0;
    #frameFonts = new Map();
    #paperSheetState = null;
    #report = Object.freeze({
        total: 0,
        culled: 0,
        detailCulled: 0,
        overviewEntities: 0,
        overviewPixels: 0,
        rendered: 0,
        approximated: 0,
        hidden: 0,
        unsupported: 0,
        approximateTypes: Object.freeze([]),
        unsupportedTypes: Object.freeze([]),
        width: 1,
        height: 1,
        scale: 4
    });
    constructor(canvas, options = {}){
        if (!canvas?.getContext) throw new TypeError('KJCanvasRenderer requires an HTMLCanvasElement');
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas 2D is unavailable');
        this.canvas = canvas;
        this.context = context;
        this.#spaceId = options.spaceId ?? null;
        this.#theme = options.theme ?? 'dark';
        this.#grid = options.grid ?? true;
        this.#pixelRatio = options.pixelRatio == null ? null : Math.max(1, finite(options.pixelRatio, 1));
        this.#padding = Math.max(0, finite(options.padding, 48));
        this.#background = options.background ?? null;
        this.#selectionColor = options.selectionColor ?? null;
        this.#showLineweights = options.showLineweights ?? false;
        this.#plotMode = options.plotMode ?? false;
        this.#sceneProvider = options.sceneProvider ?? null;
        this.setDocument(options.document ?? null);
        if (typeof MutationObserver !== 'undefined' && canvas.nodeType === 1) {
            this.#backingChanges = new MutationObserver(this.#invalidatePaint);
            this.#backingChanges.observe(canvas, {
                attributes: true,
                attributeFilter: [
                    'width',
                    'height'
                ]
            });
            canvas.addEventListener('contextlost', this.#invalidatePaint);
            canvas.addEventListener('contextrestored', this.#invalidatePaint);
        }
        if (typeof ResizeObserver !== 'undefined') {
            this.#observer = new ResizeObserver(()=>this.resizeIfNeeded());
            this.#observer.observe(canvas);
        }
        this.resize();
    }
    get document() {
        return this.#document;
    }
    get spaceId() {
        return this.#spaceId;
    }
    get theme() {
        return this.#theme;
    }
    get grid() {
        return this.#grid;
    }
    get selection() {
        return Object.freeze([
            ...this.#selection
        ]);
    }
    get report() {
        return this.#report;
    }
    async prepareDocument(document, options = {}) {
        const { signal } = options;
        signal?.throwIfAborted();
        if (this.#sceneProvider) return;
        const revision = document.revision;
        const spaceId = (options.spaceId === undefined ? this.#spaceId : options.spaceId) ?? document.spaces.modelSpaceId;
        const steps = this.#buildScene(document, spaceId, new WeakMap());
        let deadline = performance.now() + 9;
        for(;;){
            signal?.throwIfAborted();
            if (document.revision !== revision) return;
            const result = steps.next();
            if (result.done) {
                if (result.value.snapScale === null && result.value.entities.length >= 4096) {
                    try {
                        if (getDocumentSnapSettings(document).modes.length) {
                            await prepareSnapIndex(document, {
                                spaceId,
                                ...signal ? {
                                    signal
                                } : {}
                            });
                        }
                    } catch  {}
                    signal?.throwIfAborted();
                    if (document.revision !== revision) return;
                }
                this.#prepared.set(document, result.value);
                return;
            }
            if (performance.now() >= deadline) {
                await yieldImportTask();
                deadline = performance.now() + 9;
            }
        }
    }
    setDocument(document, options = {}) {
        this.#disposeDocument?.();
        this.#disposeDocument = null;
        this.#navigation.reset();
        this.#document = document;
        this.#blocks.clear();
        this.#blockCost = 0;
        if (options.spaceId !== undefined) this.#spaceId = options.spaceId;
        const prepared = document && this.#prepared.get(document);
        if (document) this.#prepared.delete(document);
        this.#spatialScene = prepared && !this.#sceneProvider && prepared.revision === document?.revision && prepared.spaceId === this.#activeSpaceId() ? prepared : null;
        this.#boundsCache = this.#spatialScene?.cache ?? new WeakMap();
        this.#hatchRasterCache = [];
        if (document) this.#disposeDocument = document.on('document:change', (event)=>{
            this.#navigation.reset();
            if (event.changedEntityIds?.length && this.#updateScene(document, event.changedEntityIds)) {
                this.render();
                return;
            }
            this.#blocks.clear();
            this.#blockCost = 0;
            this.#spatialScene = null;
            const operations = Array.isArray(event.revision?.operations) ? event.revision.operations : [];
            const active = this.#spaceId ?? document.spaces.modelSpaceId;
            const localUpdates = operations.length > 0 && operations.every((operation)=>{
                const value = operation;
                return value.type === 'object.update' && value.after?.kind === 'entity' && value.after.ownerId === active;
            });
            if (!localUpdates) this.#boundsCache = new WeakMap();
            const pageChanged = operations.some((operation)=>{
                const value = operation;
                const record = value.after ?? value.before;
                return record?.kind === 'layout' && String(record.payload?.blockRecordId ?? '') === active;
            });
            if (pageChanged && this.#fittedCamera && this.camera.centerX === this.#fittedCamera.centerX && this.camera.centerY === this.#fittedCamera.centerY && this.camera.scale === this.#fittedCamera.scale) {
                this.fit();
                return;
            }
            this.render();
        });
        this.#selection.clear();
        if (document && options.fit) return this.fit();
        this.render();
        return this;
    }
    setTheme(theme) {
        this.#navigation.reset();
        this.#theme = theme;
        this.render();
        return this;
    }
    setGrid(enabled) {
        this.#navigation.reset();
        this.#grid = Boolean(enabled);
        this.render();
        return this;
    }
    setBackground(background) {
        this.#navigation.reset();
        this.#background = background;
        this.render();
        return this;
    }
    setSelection(ids = []) {
        this.#selection = new Set(ids.map(String));
        this.render();
        return this;
    }
    setSpace(spaceId) {
        this.#navigation.reset();
        this.#spaceId = spaceId;
        this.#spatialScene = null;
        this.#selection.clear();
        this.render();
        return this;
    }
    setSceneProvider(provider) {
        this.#navigation.reset();
        this.#sceneProvider = provider;
        this.#spatialScene = null;
        this.render();
        return this;
    }
    resize(width, height) {
        return this.#resize(width, height, false);
    }
    resizeIfNeeded(width, height) {
        return this.#resize(width, height, true);
    }
    #resize(width, height, reuse) {
        const keepFitted = this.#fittedCamera !== null && this.camera.centerX === this.#fittedCamera.centerX && this.camera.centerY === this.#fittedCamera.centerY && this.camera.scale === this.#fittedCamera.scale;
        const rect = this.canvas.getBoundingClientRect();
        const nextWidth = Math.max(1, finite(width, rect.width || this.canvas.clientWidth || 1));
        const nextHeight = Math.max(1, finite(height, rect.height || this.canvas.clientHeight || 1));
        const viewportChanged = nextWidth !== this.#width || nextHeight !== this.#height;
        this.#width = nextWidth;
        this.#height = nextHeight;
        const ratio = this.#pixelRatio ?? Math.max(1, globalThis.devicePixelRatio || 1);
        const targetWidth = Math.max(1, Math.round(this.#width * ratio));
        const targetHeight = Math.max(1, Math.round(this.#height * ratio));
        const frame = this.#painted;
        if (reuse && !viewportChanged && frame && !this.#sceneProvider && this.canvas.width === targetWidth && this.canvas.height === targetHeight && frame.pixelRatio === ratio && frame.document === this.#document && frame.revision === this.#document.revision && frame.centerX === this.camera.centerX && frame.centerY === this.camera.centerY && frame.scale === this.camera.scale && this.#backingChanges?.takeRecords().length === 0) return this;
        if (viewportChanged || this.canvas.width !== targetWidth || this.canvas.height !== targetHeight) this.#navigation.reset();
        if (this.canvas.width !== targetWidth) this.canvas.width = targetWidth;
        if (this.canvas.height !== targetHeight) this.canvas.height = targetHeight;
        if (keepFitted && viewportChanged && this.#document) return this.fit();
        if (!keepFitted) this.#fittedCamera = null;
        this.render();
        return this;
    }
    worldToScreen(input) {
        return [
            (input[0] - this.camera.centerX) * this.camera.scale + this.#width / 2,
            this.#height / 2 - (input[1] - this.camera.centerY) * this.camera.scale
        ];
    }
    screenToWorld(input) {
        return [
            (input[0] - this.#width / 2) / this.camera.scale + this.camera.centerX,
            (this.#height / 2 - input[1]) / this.camera.scale + this.camera.centerY
        ];
    }
    panBy(screenDx, screenDy, options = {}) {
        this.#fittedCamera = null;
        this.camera.centerX -= finite(screenDx) / this.camera.scale;
        this.camera.centerY += finite(screenDy) / this.camera.scale;
        if (options.render !== false) this.render();
        return this;
    }
    zoomAt(factor, screenPoint = [
        this.#width / 2,
        this.#height / 2
    ], options = {}) {
        this.#fittedCamera = null;
        const before = this.screenToWorld(screenPoint);
        this.camera.scale = Math.min(1e7, Math.max(1e-7, this.camera.scale * Math.max(0.01, finite(factor, 1))));
        const after = this.screenToWorld(screenPoint);
        this.camera.centerX += before[0] - after[0];
        this.camera.centerY += before[1] - after[1];
        if (options.render !== false) this.render();
        return this;
    }
    fit() {
        const document = this.#document;
        if (!document) return this;
        const layers = new Map(document.getTable('layers')?.records.map((layer)=>[
                layer.id,
                layer.payload
            ]) ?? []);
        const unboundedOrigins = [];
        const scene = this.#sceneProvider ? null : this.#defaultScene();
        const source = scene?.entities ?? this.#entities();
        const paper = this.#paperSheet();
        let minX = paper ? 0 : Infinity, minY = minX;
        let maxX = paper?.width ?? -Infinity, maxY = paper?.height ?? -Infinity;
        for(let index = 0; index < source.length; index++){
            const entity = source[index];
            const layer = layers.get(String(entity.payload.layerId ?? ''));
            if (entity.payload.visible === false || layer?.visible === false || layer?.frozen === true) continue;
            const bounds = scene?.bounds[index];
            if (bounds) {
                minX = Math.min(minX, bounds[0]);
                minY = Math.min(minY, bounds[1]);
                maxX = Math.max(maxX, bounds[2]);
                maxY = Math.max(maxY, bounds[3]);
            } else for (const [x, y] of this.#fitPoints(entity, 0, unboundedOrigins)){
                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);
            }
        }
        if (minX === Infinity) {
            this.camera.centerX = unboundedOrigins[0]?.[0] ?? 50;
            this.camera.centerY = unboundedOrigins[0]?.[1] ?? 40;
            if (!unboundedOrigins.length) this.camera.scale = 4;
            this.#fittedCamera = {
                ...this.camera
            };
            return this.render(), this;
        }
        this.camera.centerX = (minX + maxX) / 2;
        this.camera.centerY = (minY + maxY) / 2;
        this.camera.scale = Math.max(1e-7, Math.min(Math.max(1, this.#width - this.#padding * 2) / Math.max(1e-9, maxX - minX), Math.max(1, this.#height - this.#padding * 2) / Math.max(1e-9, maxY - minY)));
        this.#fittedCamera = {
            ...this.camera
        };
        this.render();
        if (scene && scene.snapScale === null && scene.entities.length >= 8192 && !paper && !this.#plotMode && this.#selection.size === 0 && !this.#background && !unboundedOrigins.length) this.#navigation.rememberFit();
        return this;
    }
    hitTest(screenPoint, tolerancePixels = 8, options = {}) {
        const document = this.#document;
        if (!document) return null;
        const point = this.screenToWorld(screenPoint);
        const layers = new Map(document.getTable('layers')?.records.map((layer)=>[
                layer.id,
                layer.payload
            ]) ?? []);
        let best = null;
        const radius = tolerancePixels / this.camera.scale;
        const query = {
            document,
            spaceId: this.#activeSpaceId(),
            point,
            radius
        };
        const candidates = this.#sceneProvider?.hitCandidates?.(query) ?? this.#entities([
            point[0] - radius,
            point[1] - radius,
            point[0] + radius,
            point[1] + radius
        ]);
        for (const entity of candidates){
            if (!isEntitySelectable(document, entity, {
                ...options,
                spaceId: query.spaceId
            })) continue;
            const layer = layers.get(String(entity.payload.layerId ?? ''));
            if (layer?.visible === false || layer?.frozen === true) continue;
            try {
                if (entity.type === 'INSERT' || entity.type === 'PROXY_ENTITY' && [
                    'TRACE',
                    'MULTILEADER'
                ].includes(String(entity.payload.originalType))) {
                    if (hitTestDisplayedEntity(document, entity, point, radius)) best = {
                        entity,
                        distance: 0,
                        point: [
                            point[0],
                            point[1],
                            0
                        ]
                    };
                    continue;
                }
                if (entity.type === 'ELLIPSE') {
                    if (hitTestDisplayedEntity(document, entity, point, radius)) best = {
                        entity,
                        distance: 0,
                        point: [
                            point[0],
                            point[1],
                            0
                        ]
                    };
                    continue;
                }
                if (entity.type === 'SPLINE') {
                    const vertices = splineSamples(entity.payload).map((point)=>({
                            point
                        }));
                    const nearest = nearestPointOnEntity2({
                        ...entity,
                        type: 'LWPOLYLINE',
                        payload: {
                            vertices,
                            closed: entity.payload.closed === true
                        }
                    }, point);
                    if (nearest.distance <= radius && (!best || nearest.distance < best.distance)) best = {
                        entity,
                        distance: nearest.distance,
                        point: nearest.point
                    };
                    continue;
                }
                if (entity.type === 'DIMENSION') {
                    const projected = projectDimension(entity.payload, this.#document?.getObject(String(entity.payload.styleId ?? ''))?.payload);
                    if (projected) {
                        for (const arc of projected.arcs){
                            const nearest = nearestPointOnEntity2({
                                ...entity,
                                type: 'ARC',
                                payload: {
                                    ...arc
                                }
                            }, point);
                            if (nearest.distance <= radius && (!best || nearest.distance < best.distance)) best = {
                                entity,
                                distance: nearest.distance,
                                point: nearest.point
                            };
                        }
                        for (const [start, end] of projected.lines){
                            const nearest = nearestPointOnEntity2({
                                ...entity,
                                type: 'LINE',
                                payload: {
                                    start,
                                    end
                                }
                            }, point);
                            if (nearest.distance <= radius && (!best || nearest.distance < best.distance)) best = {
                                entity,
                                distance: nearest.distance,
                                point: nearest.point
                            };
                        }
                        continue;
                    }
                }
                const nearest = nearestPointOnEntity2(entity, point);
                if (nearest.distance * this.camera.scale <= tolerancePixels && (!best || nearest.distance < best.distance)) {
                    best = {
                        entity,
                        distance: nearest.distance,
                        point: nearest.point
                    };
                }
            } catch  {
                const samples = entityPoints(entity);
                const nearest = samples.map((value)=>({
                        value,
                        distance: Math.hypot(value[0] - point[0], value[1] - point[1])
                    })).sort((a, b)=>a.distance - b.distance)[0];
                if (nearest && nearest.distance * this.camera.scale <= tolerancePixels && (!best || nearest.distance < best.distance)) {
                    best = {
                        entity,
                        distance: nearest.distance,
                        point: [
                            nearest.value[0],
                            nearest.value[1],
                            0
                        ]
                    };
                }
            }
        }
        return best ? Object.freeze({
            ...best,
            point: Object.freeze(best.point)
        }) : null;
    }
    selectBox(first, second, options = {}) {
        if (!this.#document) return Object.freeze([]);
        const a = this.screenToWorld(first), b = this.screenToWorld(second), tolerance = .25 / this.camera.scale;
        const candidates = this.#entities([
            Math.min(a[0], b[0]) - tolerance,
            Math.min(a[1], b[1]) - tolerance,
            Math.max(a[0], b[0]) + tolerance,
            Math.max(a[1], b[1]) + tolerance
        ]);
        return Object.freeze(selectEntitiesInBox(this.#document, a, b, options.mode ?? (second[0] >= first[0] ? 'window' : 'crossing'), {
            ...options,
            spaceId: this.#activeSpaceId(),
            tolerance,
            candidates
        }));
    }
    selectFence(points, options = {}) {
        if (!this.#document) return Object.freeze([]);
        const world = points.map((point)=>this.screenToWorld(point)), tolerance = .25 / this.camera.scale;
        const xs = world.map((point)=>point[0]), ys = world.map((point)=>point[1]);
        const candidates = world.length ? [
            Math.min(...xs) - tolerance,
            Math.min(...ys) - tolerance,
            Math.max(...xs) + tolerance,
            Math.max(...ys) + tolerance
        ] : undefined;
        const entities = this.#entities(candidates);
        return Object.freeze(selectEntitiesByFence(this.#document, world, {
            ...options,
            spaceId: this.#activeSpaceId(),
            tolerance,
            candidates: entities
        }));
    }
    selectAll(options = {}) {
        const document = this.#document;
        if (!document) return Object.freeze([]);
        const query = {
            ...options,
            spaceId: this.#activeSpaceId()
        };
        return Object.freeze(this.#entities().filter((entity)=>isEntitySelectable(document, entity, query)).map((entity)=>entity.id));
    }
    getGrips(ids = [
        ...this.#selection
    ]) {
        const document = this.#document;
        if (!document) return Object.freeze([]);
        const result = [], query = {
            spaceId: this.#activeSpaceId()
        };
        for (const id of ids){
            const entity = document.getObject(id);
            if (!entity || !isEntitySelectable(document, entity, query)) continue;
            try {
                result.push(...getEntityGrips(entity));
            } catch  {}
        }
        return Object.freeze(result);
    }
    hitGrip(screenPoint, tolerancePixels = 7) {
        let best = null, distance = tolerancePixels;
        for (const grip of this.getGrips()){
            const p = this.worldToScreen([
                grip.point[0],
                grip.point[1]
            ]), d = Math.hypot(p[0] - screenPoint[0], p[1] - screenPoint[1]);
            if (d <= distance) {
                best = grip;
                distance = d;
            }
        }
        return best;
    }
    drawGrips(hoverId) {
        this.#navigation.finish();
        this.#painted = null;
        const context = this.context;
        context.save();
        context.setLineDash([]);
        context.lineWidth = 1;
        for (const grip of this.getGrips()){
            const [x, y] = this.worldToScreen([
                grip.point[0],
                grip.point[1]
            ]);
            context.fillStyle = hoverId === `${grip.entityId}:${grip.id}` ? '#ffbf69' : '#2863df';
            context.strokeStyle = '#dceaff';
            context.fillRect(x - 3.5, y - 3.5, 7, 7);
            context.strokeRect(x - 3.5, y - 3.5, 7, 7);
        }
        context.restore();
        return this;
    }
    #lineWindows = new WeakMap();
    #lineWindow(candidates) {
        const scene = this.#spatialScene, indices = scene?.window?.indices;
        if (!scene || !indices || this.#sceneProvider || this.#selection.size || candidates.length < 512 || indices.length > MAX_LINE_WINDOW || this.worldToScreen !== KJCanvasRenderer.prototype.worldToScreen) return null;
        let cache = this.#lineWindows.get(indices);
        if (!cache || cache.revision !== scene.revision) {
            cache = {
                revision: scene.revision,
                run: null
            };
            this.#lineWindows.set(indices, cache);
            const first = candidates[0].payload;
            let minSize = Infinity;
            const xy = new Float64Array(indices.length * 4), normals = new Float64Array(indices.length);
            for(let i = 0; i < indices.length; i++){
                const index = indices[i], entity = scene.entities[index], p = entity.payload;
                if (entity.type !== 'LINE' || p.visible === false || !sameStroke(first, p)) return null;
                const a = point2(p.start), b = point2(p.end), box = scene.bounds[index];
                if (!a || !b || !box) return null;
                minSize = Math.min(minSize, Math.max(box[2] - box[0], box[3] - box[1]));
                normals[i] = normalX(b[0] - a[0], b[1] - a[1]);
                xy[i * 4] = a[0];
                xy[i * 4 + 1] = a[1];
                xy[i * 4 + 2] = b[0];
                xy[i * 4 + 3] = b[1];
            }
            cache.run = {
                xy,
                normals,
                offsets: new Uint32Array(indices.length),
                minSize
            };
        }
        const run = cache.run;
        if (!run || run.minSize * this.camera.scale < .1) return null;
        if (run.clipped === candidates) return run;
        let n = 0;
        for(let i = 0; i < indices.length && n < candidates.length; i++){
            if (scene.entities[indices[i]] === candidates[n]) run.offsets[n++] = i * 4;
        }
        return n === candidates.length ? run : null;
    }
    #navigate(refresh) {
        const scene = this.#spatialScene;
        if (!scene || scene.document !== this.#document || scene.revision !== scene.document.revision || scene.spaceId !== scene.document.spaces.modelSpaceId || scene.snapScale !== null || this.#selection.size || this.#plotMode || this.#sceneProvider || scene.entities.length < 8192 || this.#report.rendered < 400 || this.#backingChanges?.takeRecords().length) {
            this.render();
            return;
        }
        const previous = this.#painted;
        this.#painted = null;
        const ratio = this.canvas.width / Math.max(1, this.#width);
        const source = previous?.document === scene.document && previous.revision === scene.revision ? previous : null;
        const background = this.#background ?? (this.#theme === 'dark' ? '#081016' : '#f8fafc');
        const drawn = this.#navigation.paint(ratio, source, background, (target, margin, reuse)=>{
            const current = {
                ...this.camera
            };
            const report = this.#report;
            this.#motionContext = target;
            try {
                if (reuse) Object.assign(this.camera, {
                    centerX: reuse.centerX,
                    centerY: reuse.centerY,
                    scale: reuse.scale
                });
                this.#drawFrame(margin, !!reuse);
                if (reuse) {
                    target.setTransform(1, 0, 0, 1, 0, 0);
                    target.clearRect(margin, margin, this.canvas.width, this.canvas.height);
                    target.drawImage(this.canvas, margin, margin);
                    this.#report = report;
                }
            } finally{
                Object.assign(this.camera, current);
                this.#motionContext = null;
            }
        }, refresh);
        if (!drawn) this.render();
        else this.#report = Object.freeze({
            ...this.#report,
            scale: this.camera.scale,
            navigationPreview: true
        });
    }
    render() {
        this.#navigation.cancel();
        return this.#drawFrame(0);
    }
    #drawFrame(margin, edgesOnly = false) {
        this.#frameFonts.clear();
        this.#painted = null;
        this.#backingChanges?.takeRecords();
        this.#viewportDiagnostics = [];
        this.#textDrawCount = 0;
        this.#drawnTextTypes.clear();
        this.#viewportWorkRemaining = 100000;
        this.#hatchDiagnostics = [];
        this.#hatchWorkRemaining = 100000;
        this.#hatchSampleWorkRemaining = HATCH_RASTER_FRAME_WORK;
        this.#hatchSamplePixelsRemaining = HATCH_RASTER_PIXEL_LIMIT;
        const context = this.#motionContext ?? this.context;
        const ratio = this.canvas.width / Math.max(1, this.#width);
        const extra = margin / ratio;
        context.setTransform(ratio, 0, 0, ratio, margin, margin);
        context.clearRect(-extra, -extra, this.#width + 2 * extra, this.#height + 2 * extra);
        context.fillStyle = this.#background ?? (this.#theme === 'dark' ? '#081016' : '#f8fafc');
        context.fillRect(-extra, -extra, this.#width + 2 * extra, this.#height + 2 * extra);
        if (this.#grid) this.#drawGrid(extra);
        const document = this.#document;
        if (!document) {
            this.#report = Object.freeze({
                total: 0,
                culled: 0,
                detailCulled: 0,
                overviewEntities: 0,
                overviewPixels: 0,
                rendered: 0,
                approximated: 0,
                hidden: 0,
                unsupported: 0,
                approximateTypes: Object.freeze([]),
                unsupportedTypes: Object.freeze([]),
                width: this.#width,
                height: this.#height,
                scale: this.camera.scale
            });
            return this.#report;
        }
        const paper = this.#paperSheet();
        this.#paperSheetState = paper;
        if (paper) this.#drawPaperSheet(paper);
        let candidates = this.#entities(this.#visibleBounds(extra), true);
        if (edgesOnly) {
            const inner = this.#visibleBounds(-12);
            candidates = candidates.filter((entity)=>{
                const b = this.#detailBounds(entity);
                return !b || b[0] <= inner[0] || b[1] <= inner[1] || b[2] >= inner[2] || b[3] >= inner[3];
            });
        }
        const sceneTotal = this.#sceneProvider ? candidates.length : this.#defaultScene().entities.length;
        const detailEntities = [];
        const layers = new Map(document.getTable('layers')?.records.map((layer)=>[
                layer.id,
                layer.payload
            ]) ?? []);
        const drawingTheme = paper ? 'light' : this.#theme;
        const palette = drawingTheme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
        let rendered = 0, approximated = 0, hidden = 0;
        const approximateTypes = new Set();
        const unsupported = new Set();
        let previous = null;
        const firstColumn = (x)=>Math.floor(x * ratio - .001);
        const lastColumn = (x)=>Math.floor(x * ratio + .001);
        let batchable = false, pending = 0, rightEdge = -Infinity;
        const flush = ()=>{
            if (pending) context.stroke();
            pending = 0;
            rightEdge = -Infinity;
        };
        const run = this.#lineWindow(candidates);
        const canBatch = (dash)=>candidates.length >= 512 && !dash.length && context.globalAlpha === 1 && context.lineCap === 'butt' && !context.shadowBlur && !context.shadowOffsetX && !context.shadowOffsetY && (!context.filter || context.filter === 'none') && context.globalCompositeOperation === 'source-over';
        try {
            if (run) {
                const first = candidates[0], layer = layers.get(String(first.payload.layerId ?? ''));
                if (layer && layer.visible !== false && layer.frozen !== true && !(this.#plotMode && layer.plottable === false)) {
                    const style = this.#beginStroke(first, this.#color(first, layer), layer, layer.transparency);
                    if (style && canBatch(style.dash)) {
                        previous = first.payload;
                        const { xy, offsets, normals } = run;
                        const { centerX, centerY, scale } = this.camera;
                        const halfWidth = this.#width / 2, halfHeight = this.#height / 2, width = context.lineWidth;
                        for(let i = 0; i < candidates.length; i++){
                            const j = offsets[i];
                            const x = (xy[j] - centerX) * scale + halfWidth, u = (xy[j + 2] - centerX) * scale + halfWidth;
                            const margin = normals[j >>> 2] * width * .5;
                            if (pending === 256 || firstColumn(Math.min(x, u) - margin) <= rightEdge) flush();
                            if (!pending) context.beginPath();
                            context.moveTo(x, halfHeight - (xy[j + 1] - centerY) * scale);
                            context.lineTo(u, halfHeight - (xy[j + 3] - centerY) * scale);
                            rightEdge = lastColumn(Math.max(x, u) + margin);
                            pending++;
                        }
                        rendered = candidates.length;
                    } else if (style) context.restore();
                }
            }
            if (!rendered) for (const entity of candidates){
                const selected = this.#selection.has(entity.id);
                if (sceneTotal >= 1000 && !selected && !this.#detailVisible(entity)) {
                    detailEntities.push(entity);
                    continue;
                }
                const payload = entity.payload, layer = layers.get(String(payload.layerId ?? ''));
                if (attributeHidden(entity) || payload.visible === false || layer?.visible === false || layer?.frozen === true || this.#plotMode && entity.type !== 'VIEWPORT' && layer?.plottable === false) {
                    hidden += 1;
                    continue;
                }
                const simple = !selected && layer && (entity.type === 'LINE' || entity.type === 'CIRCLE' || entity.type === 'ARC');
                if (previous && (!simple || !sameStroke(previous, payload))) {
                    flush();
                    context.restore();
                    previous = null;
                }
                if (simple) {
                    if (!previous) {
                        const style = this.#beginStroke(entity, this.#color(entity, layer), layer, layer.transparency);
                        if (!style) {
                            unsupported.add(entity.type);
                            continue;
                        }
                        batchable = canBatch(style.dash);
                        previous = payload;
                    }
                    if (batchable && entity.type === 'LINE') {
                        const start = point2(payload.start), end = point2(payload.end);
                        if (start && end) {
                            const a = this.worldToScreen(start), b = this.worldToScreen(end);
                            const margin = normalX(end[0] - start[0], end[1] - start[1]) * context.lineWidth * .5;
                            if (pending === 256 || firstColumn(Math.min(a[0], b[0]) - margin) <= rightEdge) flush();
                            if (!pending) context.beginPath();
                            context.moveTo(a[0], a[1]);
                            context.lineTo(b[0], b[1]);
                            rightEdge = lastColumn(Math.max(a[0], b[0]) + margin);
                            pending++;
                            rendered++;
                            continue;
                        }
                    }
                    flush();
                    if (this.#strokePrimitive(entity)) rendered++;
                    else unsupported.add(entity.type);
                    continue;
                }
                const color = selected ? this.#selectionColor ?? (this.#theme === 'dark' ? '#b9ff72' : '#0b67e3') : this.#color(entity, layer) ?? palette[colorIndex(layer?.color)];
                const textBefore = this.#textDrawCount;
                if (this.#drawEntity(entity, color, 0, selected)) {
                    rendered += 1;
                    if (APPROXIMATE_TYPES.has(entity.type) || this.#textDrawCount > textBefore || entity.type === 'VIEWPORT' && this.#viewportDiagnostics.at(-1)?.approximated) {
                        approximated += 1;
                        approximateTypes.add(entity.type);
                    }
                } else unsupported.add(entity.type);
            }
        } finally{
            if (previous) {
                try {
                    flush();
                } finally{
                    context.restore();
                }
            }
        }
        const detailCulled = detailEntities.length, considered = candidates.length - detailCulled;
        const overview = this.#drawOverview(detailEntities, layers);
        this.#report = Object.freeze({
            total: sceneTotal,
            culled: Math.max(0, sceneTotal - considered),
            detailCulled,
            overviewEntities: overview.entities,
            overviewPixels: overview.pixels,
            rendered,
            approximated,
            hidden,
            unsupported: considered - rendered - hidden,
            approximateTypes: Object.freeze([
                ...new Set([
                    ...approximateTypes,
                    ...this.#drawnTextTypes
                ])
            ].sort()),
            unsupportedTypes: Object.freeze([
                ...unsupported
            ].sort()),
            hatchDiagnostics: Object.freeze(this.#hatchDiagnostics.map((item)=>Object.freeze(item))),
            viewportDiagnostics: Object.freeze(this.#viewportDiagnostics.map((item)=>Object.freeze({
                    ...item
                }))),
            width: this.#width,
            height: this.#height,
            scale: this.camera.scale
        });
        if (!margin && !this.#sceneProvider && this.#backingChanges && !context.isContextLost?.()) {
            this.#painted = {
                ...this.camera,
                document,
                revision: document.revision,
                pixelRatio: this.#pixelRatio ?? Math.max(1, globalThis.devicePixelRatio || 1)
            };
        }
        this.#frameFonts.clear();
        return this.#report;
    }
    #previewResources = new Map();
    #previewTarget = null;
    get #paintContext() {
        return this.#previewTarget ?? this.#motionContext ?? this.context;
    }
    drawPreview(entities, color = '#77a7ff', offset = [
        0,
        0
    ], resources = [], overlay) {
        if (!overlay || overlay === this.context) this.#navigation.finish();
        if (!overlay || overlay === this.context) this.#painted = null;
        this.#frameFonts.clear();
        const previous = this.#previewResources, target = this.#previewTarget;
        const frame = overlay && {
            hatch: this.#hatchDiagnostics,
            work: this.#hatchWorkRemaining,
            samples: this.#hatchSampleWorkRemaining,
            pixels: this.#hatchSamplePixelsRemaining,
            text: this.#textDrawCount,
            types: this.#drawnTextTypes,
            views: this.#viewportDiagnostics,
            viewport: this.#viewportWorkRemaining
        };
        overlay?.save();
        try {
            if (overlay) {
                this.#previewTarget = overlay;
                const ratio = this.canvas.width / Math.max(1, this.#width);
                overlay.setTransform(ratio, 0, 0, ratio, 0, 0);
                this.#hatchDiagnostics = [];
                this.#hatchWorkRemaining = 100000;
                this.#hatchSampleWorkRemaining = HATCH_RASTER_FRAME_WORK;
                this.#hatchSamplePixelsRemaining = HATCH_RASTER_PIXEL_LIMIT;
                this.#textDrawCount = 0;
                this.#drawnTextTypes = new Set();
                this.#viewportDiagnostics = [];
                this.#viewportWorkRemaining = 100000;
            }
            this.#previewResources = new Map(resources.map((item)=>[
                    item.id,
                    item
                ]));
            for (const [index, spec] of entities.entries()){
                let payload = structuredClone(spec.payload);
                if (offset[0] || offset[1]) payload = transformEntityPayload(spec.type, payload, translation3(offset[0], offset[1]));
                this.#drawEntity({
                    id: `preview-${index}`,
                    handle: '',
                    kind: 'entity',
                    type: spec.type,
                    ownerId: null,
                    name: null,
                    payload,
                    extension: {
                        xdata: {},
                        xrecordIds: [],
                        reactorIds: [],
                        hyperlinks: []
                    },
                    erased: false,
                    source: null
                }, color, 0, true);
            }
            return this;
        } finally{
            this.#previewResources = previous;
            this.#previewTarget = target;
            if (frame) {
                this.#hatchDiagnostics = frame.hatch;
                this.#hatchWorkRemaining = frame.work;
                this.#hatchSampleWorkRemaining = frame.samples;
                this.#hatchSamplePixelsRemaining = frame.pixels;
                this.#textDrawCount = frame.text;
                this.#drawnTextTypes = frame.types;
                this.#viewportDiagnostics = frame.views;
                this.#viewportWorkRemaining = frame.viewport;
            }
            overlay?.restore();
        }
    }
    dispose() {
        this.#navigation.reset();
        navigation.delete(this);
        this.#disposeDocument?.();
        this.#disposeDocument = null;
        this.#observer?.disconnect();
        this.#observer = null;
        if (this.#backingChanges) {
            this.#backingChanges.disconnect();
            this.#backingChanges = null;
            this.canvas.removeEventListener('contextlost', this.#invalidatePaint);
            this.canvas.removeEventListener('contextrestored', this.#invalidatePaint);
        }
        this.#painted = null;
        this.#document = null;
        this.#blocks.clear();
        this.#blockCost = 0;
        this.#spatialScene = null;
        this.#boundsCache = new WeakMap();
        this.#selection.clear();
        this.#hatchRasterCache = [];
    }
    #activeSpaceId() {
        const document = this.#document;
        if (!document) return '';
        return this.#spaceId ?? document.spaces.modelSpaceId;
    }
    #paperSheet() {
        const document = this.#document, spaceId = this.#activeSpaceId();
        if (!document || spaceId === document.spaces.modelSpaceId || !document.spaces.paperSpaceIds.includes(spaceId)) return null;
        const layout = document.spaces.layoutIds.map((id)=>document.getObject(id)).find((item)=>item?.kind === 'layout' && !item.erased && String(item.payload.blockRecordId ?? '') === spaceId);
        const settings = layout?.payload.dxfPlotSettings;
        if (!layout || !settings) return null;
        try {
            const paper = resolvePhysicalPlotPaper(settings);
            if (paper.width > 10000 || paper.height > 10000 || paper.left + paper.right >= paper.width || paper.top + paper.bottom >= paper.height) return null;
            return {
                ...paper,
                layoutId: layout.id
            };
        } catch  {
            return null;
        }
    }
    #drawPaperSheet(paper) {
        const context = this.#paintContext;
        const lowerLeft = this.worldToScreen([
            0,
            0
        ]), upperRight = this.worldToScreen([
            paper.width,
            paper.height
        ]);
        const x = Math.min(lowerLeft[0], upperRight[0]), y = Math.min(lowerLeft[1], upperRight[1]);
        const width = Math.abs(upperRight[0] - lowerLeft[0]), height = Math.abs(upperRight[1] - lowerLeft[1]);
        context.save();
        context.shadowColor = this.#theme === 'dark' ? 'rgba(0,0,0,.48)' : 'rgba(15,23,42,.2)';
        context.shadowBlur = 18;
        context.shadowOffsetY = 5;
        context.fillStyle = '#fffefb';
        context.fillRect(x, y, width, height);
        context.shadowColor = 'transparent';
        context.lineWidth = 1;
        context.strokeStyle = this.#theme === 'dark' ? '#596471' : '#aeb8c2';
        context.strokeRect(x + .5, y + .5, Math.max(0, width - 1), Math.max(0, height - 1));
        const printableMinimum = this.worldToScreen([
            paper.left,
            paper.bottom
        ]);
        const printableMaximum = this.worldToScreen([
            paper.width - paper.right,
            paper.height - paper.top
        ]);
        const printX = Math.min(printableMinimum[0], printableMaximum[0]), printY = Math.min(printableMinimum[1], printableMaximum[1]);
        const printWidth = Math.abs(printableMaximum[0] - printableMinimum[0]), printHeight = Math.abs(printableMaximum[1] - printableMinimum[1]);
        if (printWidth >= 8 && printHeight >= 8 && (paper.left || paper.right || paper.top || paper.bottom)) {
            context.setLineDash([
                3,
                3
            ]);
            context.strokeStyle = 'rgba(92,105,117,.42)';
            context.strokeRect(printX + .5, printY + .5, Math.max(0, printWidth - 1), Math.max(0, printHeight - 1));
        }
        context.restore();
    }
    #color(entity, layer) {
        const theme = this.#paperSheetState ? 'light' : this.#theme;
        const ownTrueColor = entity.payload.trueColor == null ? null : explicitColor(entity.payload.trueColor);
        if (ownTrueColor) return ownTrueColor;
        const color = entity.payload.color;
        if (typeof color === 'string' && !/^(?:bylayer|byblock)$/i.test(color)) {
            const cssColor = /^(?:#|rgb|hsl)/i.test(color) ? explicitColor(color) : null;
            if (cssColor) return cssColor;
        }
        if (color != null && Number.isFinite(Number(color)) && Number(color) > 0 && Number(color) < 256) return aciColor(color, theme);
        return this.#layerColor(layer, theme);
    }
    #layerColor(layer, theme) {
        return (layer?.trueColor == null ? null : explicitColor(layer.trueColor)) ?? (typeof layer?.color === 'string' && /^(?:#|rgb|hsl)/i.test(layer.color) ? explicitColor(layer.color) : null) ?? aciColor(layer?.color ?? 7, theme);
    }
    #fitPoints(entity, depth = 0, unboundedOrigins = []) {
        if (entity.type === 'PROXY_ENTITY' && entity.payload.originalType === 'MULTILEADER') {
            return multiLeaderPreview(entity)?.flatMap((part)=>this.#fitPoints(part, depth, unboundedOrigins)) ?? [];
        }
        if (entity.type === 'XLINE' || entity.type === 'RAY') {
            const origin = point2(entity.payload.origin);
            if (origin) unboundedOrigins.push(origin);
            return [];
        }
        if (attributeHidden(entity)) return [];
        if ([
            'TEXT',
            'MTEXT',
            'ATTRIB',
            'ATTDEF'
        ].includes(entity.type)) {
            try {
                const style = this.#document?.getObject(String(entity.payload.styleId ?? ''))?.payload;
                return (entity.type === 'MTEXT' ? layoutCanvasMText(entity.payload, style) : layoutCadText(entity.payload, style)).corners;
            } catch  {
                return [];
            }
        }
        if (entity.type !== 'INSERT' || depth > 12) return entityPoints(entity);
        const payload = entity.payload;
        const blockId = String(payload.blockRecordId ?? '');
        const block = this.#document?.getObject(blockId);
        const position = point2(payload.position), base = point2(block?.payload.basePoint) ?? [
            0,
            0
        ];
        if (!position || !block) return entityPoints(entity);
        const inputScale = Array.isArray(payload.scale) ? payload.scale : [
            payload.scale ?? 1,
            payload.scale ?? 1
        ];
        const matrix = multiply3(translation3(position[0], position[1]), multiply3(rotation3(finite(payload.rotation)), multiply3(scale3(finite(inputScale[0], 1), finite(inputScale[1], 1)), translation3(-base[0], -base[1]))));
        const output = [];
        for (const child of this.#document?.listEntities({
            ownerId: blockId
        }) ?? []){
            const layer = this.#document?.getObject(String(child.payload.layerId ?? ''))?.payload;
            if (isAttachedAttribute(child) || attributeHidden(child) || child.type === 'ATTDEF' && (Number(child.payload.flags ?? 0) & 2) === 0 || child.payload.visible === false || layer?.visible === false || layer?.frozen === true) continue;
            try {
                const childOrigins = [], transform = (p)=>[
                        matrix[0] * p[0] + matrix[2] * p[1] + matrix[4],
                        matrix[1] * p[0] + matrix[3] * p[1] + matrix[5]
                    ];
                output.push(...this.#fitPoints(child, depth + 1, childOrigins).map(transform));
                unboundedOrigins.push(...childOrigins.map(transform));
            } catch  {
                output.push(position);
            }
        }
        if (this.#document) {
            for (const attribute of insertAttributes(this.#document, entity))if (visibleAttribute(this.#document, attribute)) output.push(...this.#fitPoints(attribute, depth + 1, unboundedOrigins));
        }
        return output;
    }
    #visibleBounds(extra = 0) {
        const lower = this.screenToWorld([
            0,
            this.#height
        ]), upper = this.screenToWorld([
            this.#width,
            0
        ]);
        const margin = (4 + extra) / this.camera.scale;
        return [
            lower[0] - margin,
            lower[1] - margin,
            upper[0] + margin,
            upper[1] + margin
        ];
    }
    #detailBounds(entity) {
        const scene = this.#spatialScene;
        if (scene && !this.#sceneProvider) {
            const index = sourcePosition(entity);
            if (index >= 0 && scene.entities[index] === entity) return scene.bounds[index];
        }
        return this.#boundsCache.get(entity);
    }
    #detailVisible(entity) {
        if (entity.type === 'POINT' || entity.type === 'RAY' || entity.type === 'XLINE') return true;
        const bounds = this.#detailBounds(entity);
        if (!bounds) return true;
        return Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) * this.camera.scale >= .1;
    }
    #drawOverview(entities, layers) {
        if (!entities.length) return {
            entities: 0,
            pixels: 0
        };
        const occupied = new Set();
        let visible = 0;
        for (const entity of entities){
            const layer = layers.get(String(entity.payload.layerId ?? ''));
            if (attributeHidden(entity) || entity.payload.visible === false || layer?.visible === false || layer?.frozen === true || this.#plotMode && entity.type !== 'VIEWPORT' && layer?.plottable === false) continue;
            const bounds = this.#detailBounds(entity);
            if (!bounds) continue;
            const screen = this.worldToScreen([
                (bounds[0] + bounds[2]) / 2,
                (bounds[1] + bounds[3]) / 2
            ]);
            const x = Math.floor(screen[0]), y = Math.floor(screen[1]);
            if (this.#motionContext) {
                if (!visible) {
                    this.#motionContext.save();
                    this.#motionContext.fillStyle = this.#theme === 'dark' ? '#9fb4c8' : '#53687d';
                    this.#motionContext.globalAlpha = .7;
                }
                this.#motionContext.fillRect(x, y, 1, 1);
            } else if (x >= 0 && x < this.#width && y >= 0 && y < this.#height) occupied.add(y * Math.ceil(this.#width) + x);
            visible++;
        }
        if (this.#motionContext && visible) this.#motionContext.restore();
        if (occupied.size) {
            const canvas = this.#paintContext;
            canvas.save();
            canvas.fillStyle = this.#theme === 'dark' ? '#9fb4c8' : '#53687d';
            canvas.globalAlpha = .7;
            const stride = Math.ceil(this.#width);
            for (const key of occupied)canvas.fillRect(key % stride, Math.floor(key / stride), 1, 1);
            canvas.restore();
        }
        return {
            entities: visible,
            pixels: occupied.size
        };
    }
    #bounds(document, entity, cache = this.#boundsCache) {
        const cached = cache.get(entity);
        if (cached !== undefined) return cached;
        const payload = entity.payload;
        let box;
        if (entity.type === 'LINE') {
            box = lineBounds(payload);
        } else if (entity.type === 'CIRCLE') {
            const center = point2(payload.center), r = finite(payload.radius);
            if (center && r > 0) box = [
                center[0] - r,
                center[1] - r,
                center[0] + r,
                center[1] + r
            ];
        }
        if (!box) return displayedEntityBounds(document, entity, cache);
        cache.set(entity, box);
        return box;
    }
    #updateScene(document, ids) {
        const scene = this.#spatialScene;
        if (!scene || scene.document !== document || scene.revision + 1 !== document.revision || scene.spaceId !== this.#activeSpaceId()) return false;
        for (const id of ids){
            const entity = document.getObject(id);
            if (!entity || entity.ownerId !== scene.spaceId) return false;
            const hint = sourcePosition(entity);
            const index = hint >= 0 && scene.entities[hint]?.id === id ? hint : scene.positions.get(id);
            if (index === undefined || entity.type !== scene.entities[index].type) return false;
            indexBounds(scene, index, false);
            scene.entities[index] = entity;
            scene.bounds[index] = this.#bounds(document, entity);
            if (scene.snapScale !== null) scene.snapScale = lineSnapScale(scene.snapScale, entity, scene.bounds[index]);
            indexBounds(scene, index, true);
        }
        if (scene.outside > 256) return false;
        scene.revision = document.revision;
        return true;
    }
    #defaultScene() {
        const document = this.#document;
        if (!document) throw new Error('A document is required for the default canvas scene');
        const spaceId = this.#activeSpaceId();
        if (this.#spatialScene?.document === document && this.#spatialScene.revision === document.revision && this.#spatialScene.spaceId === spaceId) return this.#spatialScene;
        const steps = this.#buildScene(document, spaceId, this.#boundsCache);
        let result = steps.next();
        while(!result.done)result = steps.next();
        this.#spatialScene = result.value;
        return result.value;
    }
    *#buildScene(document, spaceId, cache) {
        const entities = [], bounds = [];
        const positions = new Map();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        let work = 0, snapScale = 1;
        for (const entity of document.listEntities({
            ownerId: spaceId
        })){
            if (++work % 1024 === 0) yield;
            if (isAttachedAttribute(entity)) {
                snapScale = null;
                continue;
            }
            const direct = sourcePosition(entity) === entities.length;
            if (!direct) positions.set(entity.id, entities.length);
            entities.push(entity);
            const value = (direct ? lineBounds(entity.payload) : undefined) ?? this.#bounds(document, entity, cache);
            bounds.push(value);
            if (snapScale !== null) snapScale = lineSnapScale(snapScale, entity, value);
            if (value) {
                minX = Math.min(minX, value[0]);
                minY = Math.min(minY, value[1]);
                maxX = Math.max(maxX, value[2]);
                maxY = Math.max(maxY, value[3]);
            }
        }
        if (!Number.isFinite(minX)) minX = minY = 0, maxX = maxY = 1;
        if (maxX <= minX) maxX = minX + 1;
        if (maxY <= minY) maxY = minY + 1;
        const divisions = Math.max(1, Math.min(128, Math.ceil(Math.sqrt(entities.length / 8))));
        const scene = {
            document,
            revision: document.revision,
            spaceId,
            entities,
            positions,
            cache,
            bounds,
            snapScale,
            window: undefined,
            globals: [],
            buckets: [],
            divisions,
            extent: [
                minX,
                minY,
                maxX,
                maxY
            ],
            outside: 0
        };
        for(let index = 0; index < entities.length; index++){
            if (++work % 1024 === 0) yield;
            indexBounds(scene, index, true);
        }
        return scene;
    }
    canSnapScene(document, spaceId) {
        const scene = this.#spatialScene;
        return !this.#sceneProvider && !!scene && scene.document === document && scene.revision === document.revision && scene.spaceId === spaceId && scene.snapScale !== null;
    }
    snapCandidates(document, spaceId, bounds) {
        if (!this.canSnapScene(document, spaceId) || !bounds.every(Number.isFinite)) return null;
        const pad = this.#spatialScene.snapScale * 3e-12 + Math.max(Math.abs(bounds[0]), Math.abs(bounds[1]), Math.abs(bounds[2]), Math.abs(bounds[3])) * Number.EPSILON * 16;
        const values = this.#entities([
            bounds[0] - pad,
            bounds[1] - pad,
            bounds[2] + pad,
            bounds[3] + pad
        ]);
        return values === this.#spatialScene.entities ? values.slice() : values;
    }
    #entities(bounds, viewport = false) {
        const document = this.#document;
        if (!document) return [];
        const spaceId = this.#activeSpaceId();
        if (this.#sceneProvider) return this.#sceneProvider.listEntities({
            document,
            spaceId,
            ...bounds ? {
                bounds
            } : {}
        }).filter((entity)=>!isAttachedAttribute(entity));
        const scene = this.#defaultScene();
        if (!bounds) return scene.entities;
        const previous = viewport ? scene.window : undefined;
        if (viewport) scene.window = undefined;
        const [minX, minY, maxX, maxY] = scene.extent;
        const intersects = (value)=>value[2] >= bounds[0] && value[0] <= bounds[2] && value[3] >= bounds[1] && value[1] <= bounds[3];
        if (!scene.outside && bounds[0] <= minX && bounds[1] <= minY && bounds[2] >= maxX && bounds[3] >= maxY) return scene.entities;
        const n = scene.divisions;
        let indices;
        if (intersects(scene.extent)) {
            const x0 = cell(bounds[0], minX, maxX, n), x1 = cell(bounds[2], minX, maxX, n);
            const y0 = cell(bounds[1], minY, maxY, n), y1 = cell(bounds[3], minY, maxY, n);
            if ((x1 - x0 + 1) * (y1 - y0 + 1) * 4 >= n * n) {
                return scene.entities.filter((_, index)=>!scene.bounds[index] || intersects(scene.bounds[index]));
            }
            let window = previous;
            if (!window || x0 < window.x0 || x1 > window.x1 || y0 < window.y0 || y1 > window.y1 || window.indices.length > 4096 && (x1 - x0 + 1) * (y1 - y0 + 1) * 4 < (window.x1 - window.x0 + 1) * (window.y1 - window.y0 + 1)) {
                const halo = viewport && x1 - x0 > 2 && y1 - y0 > 2 ? 2 : 0;
                const collect = (dx, dy)=>{
                    const left = Math.max(0, x0 - dx), right = Math.min(n - 1, x1 + dx);
                    const bottom = Math.max(0, y0 - dy), top = Math.min(n - 1, y1 + dy);
                    if (dx > halo || dy > halo) {
                        let entries = scene.globals.length;
                        for(let y = bottom; y <= top; y++)for(let x = left; x <= right; x++){
                            entries += scene.buckets[y * n + x]?.length ?? 0;
                            if (entries > MAX_LINE_WINDOW) return null;
                        }
                    }
                    return {
                        x0: left,
                        x1: right,
                        y0: bottom,
                        y1: top,
                        indices: orderedCells(scene, left, right, bottom, top)
                    };
                };
                const adaptive = halo && scene.snapScale !== null && scene.entities.length >= 8192;
                window = (adaptive ? collect(Math.max(halo, Math.ceil((x1 - x0) / 4)), Math.max(halo, Math.ceil((y1 - y0) / 4))) : null) ?? collect(halo, halo);
            }
            if (viewport) scene.window = window;
            indices = window.indices;
        } else {
            indices = [
                ...scene.globals
            ].sort((a, b)=>a - b);
        }
        const result = [];
        const cache = viewport ? this.#lineWindows.get(indices) : undefined;
        if (cache?.revision === scene.revision && cache.run) {
            const { xy, offsets } = cache.run;
            for(let j = 0; j < xy.length; j += 4){
                const x = xy[j], y = xy[j + 1], u = xy[j + 2], v = xy[j + 3];
                if (x < bounds[0] && u < bounds[0] || x > bounds[2] && u > bounds[2] || y < bounds[1] && v < bounds[1] || y > bounds[3] && v > bounds[3]) continue;
                offsets[result.length] = j;
                result.push(scene.entities[indices[j >>> 2]]);
            }
            cache.run.clipped = result;
            return result;
        }
        for(let i = 0; i < indices.length; i++){
            const index = indices[i];
            const box = scene.bounds[index];
            if (!box || intersects(box)) result.push(scene.entities[index]);
        }
        return result;
    }
    #drawGrid(extra) {
        const context = this.#paintContext;
        let spacing = 10;
        while(spacing * this.camera.scale < 20)spacing *= 2;
        while(spacing * this.camera.scale > 80)spacing /= 2;
        const lower = this.screenToWorld([
            -extra,
            this.#height + extra
        ]), upper = this.screenToWorld([
            this.#width + extra,
            -extra
        ]);
        context.fillStyle = this.#theme === 'dark' ? '#23303b' : '#d8e0e8';
        for(let x = Math.ceil(lower[0] / spacing) * spacing; x < upper[0]; x += spacing){
            for(let y = Math.ceil(lower[1] / spacing) * spacing; y < upper[1]; y += spacing){
                const screen = this.worldToScreen([
                    x,
                    y
                ]);
                context.fillRect(Math.round(screen[0]), Math.round(screen[1]), 1, 1);
            }
        }
    }
    #strokePath(values, close = false) {
        if (!values.length) return false;
        const context = this.#paintContext;
        context.beginPath();
        values.forEach((value, index)=>{
            const screen = this.worldToScreen(value);
            if (index) context.lineTo(screen[0], screen[1]);
            else context.moveTo(screen[0], screen[1]);
        });
        if (close) context.closePath();
        context.stroke();
        return true;
    }
    #denseHatchRaster(payload, lines, bounds, color, create, projection) {
        const ratio = this.canvas.width / Math.max(1, this.#width);
        const topLeft = this.worldToScreen([
            bounds[0],
            bounds[3]
        ]), bottomRight = this.worldToScreen([
            bounds[2],
            bounds[1]
        ]);
        const x = Math.max(0, Math.floor(topLeft[0] * ratio)), y = Math.max(0, Math.floor(topLeft[1] * ratio));
        const width = Math.max(0, Math.min(this.canvas.width, Math.ceil(bottomRight[0] * ratio)) - x);
        const height = Math.max(0, Math.min(this.canvas.height, Math.ceil(bottomRight[1] * ratio)) - y);
        const key = [
            this.camera.centerX,
            this.camera.centerY,
            this.camera.scale,
            this.#width,
            this.#height,
            ratio,
            x,
            y,
            width,
            height,
            this.#paintContext.lineWidth,
            color,
            projection?.instanceKey ?? ''
        ].join('|');
        const sourcePayload = projection?.payload ?? payload;
        const index = this.#hatchRasterCache.findIndex((entry)=>entry.payload === sourcePayload && entry.key === key);
        if (index >= 0) {
            const entry = this.#hatchRasterCache.splice(index, 1)[0];
            this.#hatchRasterCache.push(entry);
            return entry.raster;
        }
        if (!create) return null;
        const result = {
            source: null,
            x: x / ratio,
            y: y / ratio,
            width: width / ratio,
            height: height / ratio
        };
        const pixels = width * height;
        if (!pixels) return result;
        if (!Number.isSafeInteger(pixels) || pixels > HATCH_RASTER_PIXEL_LIMIT || pixels > this.#hatchSamplePixelsRemaining) return {
            ...result,
            reason: 'pixel-budget'
        };
        this.#hatchSamplePixelsRemaining -= pixels;
        const source = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : this.canvas.ownerDocument?.createElement('canvas');
        if (!source) return {
            ...result,
            reason: 'canvas-unavailable'
        };
        source.width = width;
        source.height = height;
        const target = source.getContext('2d');
        if (!target) return {
            ...result,
            reason: 'canvas-unavailable'
        };
        const data = target.createImageData(width, height);
        const sampler = createHatchStrokeCoverage(lines, this.#paintContext.lineWidth / this.camera.scale);
        let reason;
        sampling: for(let row = 0; row < height; row++){
            for(let column = 0; column < width; column++){
                let covered = 0;
                for (const dy of [
                    .25,
                    .75
                ])for (const dx of [
                    .25,
                    .75
                ]){
                    if (this.#hatchSampleWorkRemaining < 1) {
                        reason = 'budget';
                        break sampling;
                    }
                    const point = this.screenToWorld([
                        (x + column + dx) / ratio,
                        (y + row + dy) / ratio
                    ]);
                    const sample = sampler.sample(point, Math.min(32, this.#hatchSampleWorkRemaining));
                    this.#hatchSampleWorkRemaining -= Math.max(1, sample.work);
                    if (sample.covered === null) {
                        reason = sample.reason ?? 'budget';
                        break sampling;
                    }
                    if (sample.covered) covered++;
                }
                const offset = (row * width + column) * 4;
                data.data[offset] = data.data[offset + 1] = data.data[offset + 2] = 255;
                data.data[offset + 3] = Math.round(255 * covered / 4);
            }
        }
        if (reason) result.reason = reason;
        else {
            target.putImageData(data, 0, 0);
            target.globalCompositeOperation = 'source-in';
            target.fillStyle = color;
            target.fillRect(0, 0, width, height);
            result.source = source;
        }
        if (reason !== 'budget') {
            this.#hatchRasterCache.push({
                payload: sourcePayload,
                key,
                raster: result,
                bytes: result.source ? pixels * 4 : 0
            });
            while(this.#hatchRasterCache.length > 8 || this.#hatchRasterCache.reduce((sum, entry)=>sum + entry.bytes, 0) > HATCH_RASTER_CACHE_BYTES)this.#hatchRasterCache.shift();
        }
        return result;
    }
    #beginStroke(entity, color, layerPayload, layerTransparency, projection, inherited) {
        const context = this.#paintContext, payload = entity.payload;
        context.save();
        context.strokeStyle = color;
        context.fillStyle = color;
        const lineweight = payload.lineweight;
        const lineweightName = String(lineweight ?? 'BYLAYER').toUpperCase();
        const rawLineweight = finite(lineweightName === 'BYBLOCK' || Number(lineweight) === -2 ? inherited?.lineweight ?? layerPayload?.lineweight : lineweightName === 'BYLAYER' || Number(lineweight) === -1 ? layerPayload?.lineweight : lineweight, 0);
        const millimeters = rawLineweight > 5 ? rawLineweight / 100 : rawLineweight;
        context.lineWidth = this.#selection.has(entity.id) ? 2 : this.#showLineweights && millimeters > 0 ? Math.max(0.5, Math.min(8, millimeters * 96 / 25.4)) : 1;
        const transparency = finite(payload.transparency ?? layerTransparency, 0);
        context.globalAlpha = transparency > 1 ? Math.max(0.05, 1 - transparency / 255) : transparency > 0 ? Math.max(0.05, 1 - transparency) : 1;
        const ownLinetype = this.#previewResources.get(String(payload.linetypeId ?? '')) ?? this.#document?.getObject(String(payload.linetypeId ?? ''));
        const linetypeName = String(ownLinetype && 'name' in ownLinetype ? ownLinetype.name : payload.linetypeName ?? (payload.linetypeId == null ? 'BYLAYER' : '')).toUpperCase();
        const linetypeId = String(linetypeName === 'BYBLOCK' ? inherited?.linetypeId ?? layerPayload?.linetypeId ?? '' : linetypeName === 'BYLAYER' ? layerPayload?.linetypeId ?? '' : payload.linetypeId ?? layerPayload?.linetypeId ?? '');
        const linetype = this.#previewResources.get(linetypeId) ?? this.#document?.getObject(linetypeId);
        const pattern = Array.isArray(linetype?.payload.patternSegments) ? linetype.payload.patternSegments : Array.isArray(linetype?.payload.pattern) ? linetype.payload.pattern : [];
        const sourcePayload = projection?.payload ?? payload;
        const nativeDashScale = effectiveLinetypeScale(this.#document?.header.systemVariables ?? {}, sourcePayload);
        const transformScale = projection?.matrix ? uniformTransformScale(projection.matrix) : this.#viewportState?.scale ?? 1;
        if (pattern.length && transformScale == null) {
            context.restore();
            return null;
        }
        const dash = pattern.map((value)=>Math.abs(finite(value)) * nativeDashScale * this.camera.scale * (transformScale ?? 1)).filter((value)=>value > 0);
        context.setLineDash(dash);
        return {
            rawLineweight,
            linetypeId,
            transformScale,
            dash
        };
    }
    #strokePrimitive(entity) {
        const context = this.#paintContext, payload = entity.payload;
        if (entity.type === 'LINE') {
            const start = point2(payload.start), end = point2(payload.end);
            if (!start || !end) return this.#strokePath(points([
                payload.start,
                payload.end
            ]));
            const a = this.worldToScreen(start), b = this.worldToScreen(end);
            context.beginPath();
            context.moveTo(a[0], a[1]);
            context.lineTo(b[0], b[1]);
            context.stroke();
            return true;
        }
        const center = point2(payload.center), radius = Math.abs(finite(payload.radius));
        if (!center || !(radius > 0)) return false;
        const start = entity.type === 'ARC' ? finite(payload.startAngle) : 0;
        const end = finite(payload.endAngle);
        const sweep = entity.type !== 'ARC' ? Math.PI * 2 : payload.clockwise === true ? -normalizeSweep(end, start) : normalizeSweep(start, end);
        const screen = this.worldToScreen(center);
        context.beginPath();
        context.arc(screen[0], screen[1], radius * this.camera.scale, -start, -(start + sweep), sweep > 0);
        context.stroke();
        return true;
    }
    #projectChild(child, matrix) {
        if (child.type === 'PROXY_ENTITY' && child.payload.originalType === 'MULTILEADER') return child;
        if (child.type === 'PROXY_ENTITY') child = tracePreview(child) ?? child;
        const p = child.payload;
        if (child.type === 'LINE') return {
            ...child,
            payload: {
                ...p,
                start: transformPoint3(matrix, p.start),
                end: transformPoint3(matrix, p.end)
            }
        };
        if (child.type === 'POINT') return {
            ...child,
            payload: {
                ...p,
                position: transformPoint3(matrix, p.position)
            }
        };
        if (child.type === 'CIRCLE') return {
            ...child,
            payload: {
                ...p,
                center: transformPoint3(matrix, p.center),
                radius: Number(p.radius) * similarityScale3(matrix)
            }
        };
        return {
            ...child,
            payload: transformEntityPayload(child.type, p, matrix)
        };
    }
    #drawEntity(entity, color, depth, overrideColor = false, projection, inherited) {
        if (depth > 12) return false;
        if (entity.type === 'PROXY_ENTITY' && entity.payload.originalType === 'MULTILEADER') {
            const parts = multiLeaderPreview(entity);
            if (!parts) return false;
            for (const part of parts){
                const projected = projection?.matrix && part.type !== 'MTEXT' ? this.#projectChild(part, projection.matrix) : part;
                const identity = projection ? {
                    ...projection,
                    payload: part.payload
                } : undefined;
                if (!this.#drawEntity(projected, color, depth, overrideColor, identity, inherited)) return false;
            }
            return true;
        }
        if (entity.type === 'PROXY_ENTITY') entity = tracePreview(entity) ?? entity;
        if (attributeHidden(entity)) return true;
        const context = this.#paintContext, payload = entity.payload;
        const view = this.#viewportState;
        if (view) {
            if (--this.#viewportWorkRemaining < 0) {
                view.diagnostic.reason = 'budget';
                view.diagnostic.unsupported++;
                return false;
            }
            if (view.frozen.has(String(payload.layerId ?? ''))) {
                view.diagnostic.hidden++;
                return true;
            }
        }
        const layer = this.#previewResources.get(String(payload.layerId ?? '')) ?? this.#document?.getObject(String(payload.layerId ?? ''));
        const layerPayload = layer && 'name' in layer && layer.name === '0' && inherited?.layer || layer?.payload;
        if (this.#plotMode && entity.type !== 'VIEWPORT' && layerPayload?.plottable === false) {
            if (view) view.diagnostic.hidden++;
            return true;
        }
        const style = this.#beginStroke(entity, color, layerPayload, layer?.payload.transparency, projection, inherited);
        if (!style) return false;
        const { rawLineweight, linetypeId, transformScale, dash } = style;
        let drawn = true;
        if (entity.type === 'LINE' || entity.type === 'CIRCLE' || entity.type === 'ARC') drawn = this.#strokePrimitive(entity);
        else if (entity.type === 'RAY' || entity.type === 'XLINE') {
            const origin = point2(payload.origin), direction = point2(payload.direction);
            if (!origin || !direction) drawn = false;
            else {
                const length = Math.hypot(direction[0], direction[1]);
                if (!(length > 0)) drawn = false;
                else {
                    const p = this.worldToScreen(origin), u = [
                        direction[0] / length,
                        -direction[1] / length
                    ];
                    let lo = entity.type === 'RAY' ? 0 : -Infinity, hi = Infinity;
                    for (const [axis, extent] of [
                        [
                            0,
                            this.#width
                        ],
                        [
                            1,
                            this.#height
                        ]
                    ]){
                        if (u[axis] === 0) {
                            if (p[axis] < 0 || p[axis] > extent) {
                                lo = 1;
                                hi = 0;
                                break;
                            }
                        } else {
                            const a = -p[axis] / u[axis], b = (extent - p[axis]) / u[axis];
                            lo = Math.max(lo, Math.min(a, b));
                            hi = Math.min(hi, Math.max(a, b));
                        }
                    }
                    if (lo <= hi && Number.isFinite(lo) && Number.isFinite(hi)) {
                        const at = (t)=>[
                                Math.max(0, Math.min(this.#width, p[0] + u[0] * t)),
                                Math.max(0, Math.min(this.#height, p[1] + u[1] * t))
                            ];
                        const a = at(lo), b = at(hi);
                        const dashCycle = dash.reduce((sum, value)=>sum + value, 0) * (dash.length % 2 ? 2 : 1);
                        if (dashCycle > 0) context.lineDashOffset = lo % dashCycle;
                        context.beginPath();
                        context.moveTo(a[0], a[1]);
                        context.lineTo(b[0], b[1]);
                        context.stroke();
                    }
                }
            }
        } else if (entity.type === 'POINT') {
            const value = point2(payload.position);
            if (!value) drawn = false;
            else {
                const variables = this.#document?.header.systemVariables ?? {};
                const rawMode = Number(variables.PDMODE ?? 0), rawSize = Number(variables.PDSIZE ?? 0);
                const mode = Number.isInteger(rawMode) && rawMode >= 0 && rawMode <= 100 && (rawMode & 31) <= 4 && [
                    0,
                    32,
                    64,
                    96
                ].includes(rawMode & ~31) ? rawMode : 0;
                const size = Number.isFinite(rawSize) && rawSize >= -100 && rawSize <= 1_000_000 ? rawSize : 0;
                const screen = this.worldToScreen(value), base = mode & 31, flags = mode & ~31;
                const pixels = Math.max(1, Math.min(1_000_000, size > 0 ? size * this.camera.scale * (transformScale ?? 1) : this.#height * (size < 0 ? Math.abs(size) / 100 : .05)));
                const half = pixels / 2;
                if (base === 0) context.fillRect(screen[0] - 1, screen[1] - 1, 2, 2);
                if (base !== 1 || flags !== 0) {
                    context.beginPath();
                    if (base === 2) {
                        context.moveTo(screen[0] - half, screen[1]);
                        context.lineTo(screen[0] + half, screen[1]);
                        context.moveTo(screen[0], screen[1] - half);
                        context.lineTo(screen[0], screen[1] + half);
                    } else if (base === 3) {
                        context.moveTo(screen[0] - half, screen[1] - half);
                        context.lineTo(screen[0] + half, screen[1] + half);
                        context.moveTo(screen[0] - half, screen[1] + half);
                        context.lineTo(screen[0] + half, screen[1] - half);
                    } else if (base === 4) {
                        context.moveTo(screen[0], screen[1] - half);
                        context.lineTo(screen[0], screen[1] + half);
                    }
                    if ((flags & 32) !== 0) context.arc(screen[0], screen[1], half, 0, Math.PI * 2);
                    if ((flags & 64) !== 0) {
                        context.moveTo(screen[0] - half, screen[1] - half);
                        context.lineTo(screen[0] + half, screen[1] - half);
                        context.lineTo(screen[0] + half, screen[1] + half);
                        context.lineTo(screen[0] - half, screen[1] + half);
                        context.closePath();
                    }
                    context.stroke();
                }
            }
        } else if ([
            'LWPOLYLINE',
            'POLYLINE'
        ].includes(entity.type)) drawn = this.#strokePath(polylineSamples(payload), payload.closed === true);
        else if (entity.type === 'ELLIPSE') {
            const center = point2(payload.center), axis = point2(payload.majorAxis);
            if (!center || !axis) drawn = false;
            else {
                const radius = Math.hypot(axis[0], axis[1]), ratio = Math.abs(finite(payload.ratio, 1));
                const rotation = Math.atan2(axis[1], axis[0]), start = finite(payload.startParameter), end = finite(payload.endParameter, Math.PI * 2);
                const sweep = normalizeSweep(start, end);
                const screen = this.worldToScreen(center);
                context.beginPath();
                context.ellipse(screen[0], screen[1], radius * this.camera.scale, radius * ratio * this.camera.scale, -rotation, -start, -(start + sweep), true);
                context.stroke();
            }
        } else if (entity.type === 'SPLINE') {
            try {
                drawn = this.#strokePath(splineSamples(payload), payload.closed === true);
            } catch  {
                drawn = false;
            }
        } else if ([
            'TEXT',
            'MTEXT',
            'ATTDEF',
            'ATTRIB'
        ].includes(entity.type)) {
            try {
                const source = projection?.payload ?? payload, style = this.#document?.getObject(String(source.styleId ?? ''))?.payload;
                const font = (height, family, fontStyle = '')=>{
                    const desired = Math.max(.01, height * this.camera.scale);
                    const key = fontStyle + desired + 'px ' + family;
                    let resolved = this.#previewTarget ? undefined : this.#frameFonts.get(key);
                    if (!resolved) {
                        context.font = key;
                        const cap = context.measureText('H').actualBoundingBoxAscent;
                        resolved = fontStyle + (cap > 0 ? desired * desired / cap : desired) + 'px ' + family;
                        if (!this.#previewTarget && this.#frameFonts.size < 512) this.#frameFonts.set(key, resolved);
                    }
                    context.font = resolved;
                };
                const measure = (value, height, family, fontStyle = '')=>{
                    font(height, family, fontStyle);
                    return measureShxText(style ?? {}, value, height) ?? context.measureText(value).width / this.camera.scale;
                };
                const left = !source.attachmentPoint && !source.horizontalAlignment;
                const layout = entity.type === 'MTEXT' ? layoutCanvasMText(source, style, measure) : layoutCadText(source, style, left ? ()=>0 : measure);
                font(layout.height, layout.family);
                const m = projection?.matrix ? multiply3(projection.matrix, layout.matrix) : layout.matrix;
                const origin = this.worldToScreen([
                    m[4],
                    m[5]
                ]);
                context.transform(m[0], -m[1], -m[2], m[3], origin[0], origin[1]);
                context.textBaseline = 'alphabetic';
                context.textAlign = 'left';
                if ('lines' in layout) for (const line of layout.lines)for (const run of line.runs){
                    const format = run.format, stretch = format?.stretch ?? 1;
                    font(format?.height ?? layout.height, run.family, format?.fontStyle);
                    if (format && !overrideColor) {
                        const index = format.color, theme = this.#paperSheetState ? 'light' : this.#theme;
                        context.fillStyle = index === 256 ? this.#layerColor(layerPayload, theme) : index != null && index > 0 ? aciColor(index, theme) : color;
                    }
                    if (run.bar) {
                        const scale = this.camera.scale;
                        const thickness = Math.max(.5, (format?.height ?? layout.height) * scale / 16);
                        context.fillRect(run.bar.left * scale, -(line.baseline + run.bar.offset) * scale - thickness / 2, run.bar.width * scale, thickness);
                    }
                    if (stretch !== 1) context.save();
                    try {
                        if (stretch !== 1) context.scale(stretch, 1);
                        const textX = run.left * this.camera.scale / stretch, textY = -(line.baseline + (run.offset ?? 0)) * this.camera.scale;
                        if (run.format?.family !== layout.family && run.format || !drawShxText(context, style ?? {}, run.text, textX, textY, (format?.height ?? layout.height) * this.camera.scale)) context.fillText(run.text, textX, textY);
                    } finally{
                        if (stretch !== 1) context.restore();
                    }
                }
                else if (!drawShxText(context, style ?? {}, layout.text, layout.left * this.camera.scale, -layout.bottom * this.camera.scale, layout.height * this.camera.scale)) context.fillText(layout.text, layout.left * this.camera.scale, -layout.bottom * this.camera.scale);
                this.#textDrawCount++;
                this.#drawnTextTypes.add(entity.type);
            } catch  {
                drawn = false;
            }
        } else if (entity.type === 'HATCH') {
            const loops = Array.isArray(payload.boundaryLoops) ? payload.boundaryLoops : [];
            let unsupportedBoundary = loops.some((loop)=>Array.isArray(loop.edges) && loop.edges.some((edge)=>![
                        'LINE',
                        'ARC',
                        'ELLIPSE',
                        'SPLINE'
                    ].includes(String(edge.type).toUpperCase())));
            const paths = loops.map((loop)=>{
                const value = loop;
                if (Array.isArray(value.vertices)) {
                    const path = polylineSamples({
                        vertices: value.vertices,
                        closed: true
                    });
                    if (path.length < 3) unsupportedBoundary = true;
                    return path;
                }
                const result = [];
                for (const edge of Array.isArray(value.edges) ? value.edges : []){
                    const e = edge, center = point2(e.center);
                    const edgeType = String(e.type).toUpperCase();
                    if (edgeType === 'SPLINE') {
                        try {
                            result.push(...sampleHatchSpline(e));
                        } catch  {
                            unsupportedBoundary = true;
                            result.length = 0;
                            break;
                        }
                    } else if (edgeType === 'ELLIPSE') {
                        const axis = point2(e.majorAxis), ratio = finite(e.ratio), a = finite(e.startAngle), b = finite(e.endAngle), ccw = e.counterClockwise !== false;
                        if (!center || !axis || !(ratio > 0)) {
                            unsupportedBoundary = true;
                            result.length = 0;
                            break;
                        }
                        const raw = ccw ? b - a : a - b, sweep = (Math.abs(raw) >= Math.PI * 2 - 1e-12 ? Math.PI * 2 : normalizeSweep(0, raw)) * (ccw ? 1 : -1);
                        for(let step = 0; step <= 96; step++){
                            const angle = a + sweep * step / 96;
                            result.push([
                                center[0] + axis[0] * Math.cos(angle) - axis[1] * ratio * Math.sin(angle),
                                center[1] + axis[1] * Math.cos(angle) + axis[0] * ratio * Math.sin(angle)
                            ]);
                        }
                    } else if (edgeType === 'ARC' && center && finite(e.radius) > 0) {
                        const a = finite(e.startAngle), b = finite(e.endAngle), clockwise = e.clockwise === true || e.counterClockwise === false;
                        const sweep = clockwise ? -normalizeSweep(b, a) : normalizeSweep(a, b);
                        for(let step = 0; step <= 72; step++){
                            const angle = a + sweep * step / 72;
                            result.push([
                                center[0] + Math.cos(angle) * finite(e.radius),
                                center[1] + Math.sin(angle) * finite(e.radius)
                            ]);
                        }
                    } else if (edgeType === 'LINE') {
                        const line = points([
                            e.start,
                            e.end
                        ]);
                        if (line.length !== 2) {
                            unsupportedBoundary = true;
                            result.length = 0;
                            break;
                        }
                        result.push(...line);
                    } else {
                        unsupportedBoundary = true;
                        result.length = 0;
                        break;
                    }
                }
                if (result.length < 3) unsupportedBoundary = true;
                return result;
            }).filter((path)=>path.length >= 3);
            drawn = paths.length > 0 && !unsupportedBoundary;
            if (unsupportedBoundary) this.#hatchDiagnostics.push({
                entityId: entity.id,
                reason: 'unsupported-boundary'
            });
            if (drawn) {
                context.beginPath();
                for (const path of paths){
                    path.forEach((value, index)=>{
                        const p = this.worldToScreen(value);
                        index ? context.lineTo(p[0], p[1]) : context.moveTo(p[0], p[1]);
                    });
                    context.closePath();
                }
                const patternName = String(payload.patternName ?? 'ANSI31').toUpperCase();
                if (payload.solid === true || patternName === 'SOLID') context.fill('evenodd');
                else {
                    try {
                        const all = paths.flat(), lower = this.screenToWorld([
                            0,
                            this.#height
                        ]), upper = this.screenToWorld([
                            this.#width,
                            0
                        ]);
                        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
                        for (const p of all){
                            x0 = Math.min(x0, p[0]);
                            y0 = Math.min(y0, p[1]);
                            x1 = Math.max(x1, p[0]);
                            y1 = Math.max(y1, p[1]);
                        }
                        const bounds = [
                            Math.max(x0, lower[0]),
                            Math.max(y0, lower[1]),
                            Math.min(x1, upper[0]),
                            Math.min(y1, upper[1])
                        ];
                        if (bounds[0] <= bounds[2] && bounds[1] <= bounds[3]) {
                            const lines = hatchPatternLines(payload);
                            let raster = this.#denseHatchRaster(payload, lines, bounds, color, false, projection);
                            const strokes = raster?.source ? {
                                segments: [],
                                dots: [],
                                limited: true,
                                work: 0
                            } : this.#hatchWorkRemaining > 0 ? hatchStrokes(lines, bounds, Math.min(20000, this.#hatchWorkRemaining)) : {
                                segments: [],
                                dots: [],
                                limited: true,
                                work: 0
                            };
                            this.#hatchWorkRemaining -= strokes.work;
                            if (strokes.limited && !raster) raster = this.#denseHatchRaster(payload, lines, bounds, color, true, projection);
                            context.clip('evenodd');
                            context.setLineDash([]);
                            context.lineCap = 'butt';
                            if (raster?.source) {
                                context.imageSmoothingEnabled = false;
                                context.drawImage(raster.source, raster.x, raster.y, raster.width, raster.height);
                            } else {
                                context.beginPath();
                                for (const [a, b] of strokes.segments){
                                    const p = this.worldToScreen(a), q = this.worldToScreen(b);
                                    context.moveTo(p[0], p[1]);
                                    context.lineTo(q[0], q[1]);
                                }
                                context.stroke();
                                context.beginPath();
                                for (const dot of strokes.dots){
                                    const p = this.worldToScreen(dot), radius = Math.max(.75, context.lineWidth / 2);
                                    context.moveTo(p[0] + radius, p[1]);
                                    context.arc(p[0], p[1], radius, 0, Math.PI * 2);
                                }
                                context.fill();
                                if (strokes.limited) this.#hatchDiagnostics.push({
                                    entityId: entity.id,
                                    reason: 'budget',
                                    ...raster?.reason ? {
                                        samplingReason: raster.reason
                                    } : {}
                                });
                            }
                        }
                    } catch  {
                        context.stroke();
                        drawn = false;
                        this.#hatchDiagnostics.push({
                            entityId: entity.id,
                            reason: 'unsupported-pattern'
                        });
                    }
                }
            }
        } else if (entity.type === 'TOLERANCE') {
            const position = point2(payload.position), axis = point2(payload.xAxisDirection) ?? [
                1,
                0
            ];
            if (!position || Math.hypot(...axis) <= 1e-12) drawn = false;
            else {
                const rows = toleranceRows(payload.text), style = this.#document?.getObject(String(payload.styleId ?? ''))?.payload;
                const height = Math.max(.01, finite(style?.textHeight, 2.5)), padding = height * .38, rowHeight = height * 1.65;
                context.font = `${height * this.camera.scale}px "Segoe UI Symbol", "Segoe UI", sans-serif`;
                context.textAlign = 'center';
                context.textBaseline = 'middle';
                const widths = rows.map((row)=>row.map((cell)=>Math.max(height * 1.2, context.measureText(cell || ' ').width / this.camera.scale + padding * 2)));
                const screen = this.worldToScreen(position), rotation = Math.atan2(axis[1], axis[0]);
                context.translate(screen[0], screen[1]);
                context.rotate(-rotation);
                let y = 0;
                for(let rowIndex = 0; rowIndex < rows.length; rowIndex++){
                    let x = 0;
                    for(let cellIndex = 0; cellIndex < rows[rowIndex].length; cellIndex++){
                        const width = widths[rowIndex][cellIndex], pixelWidth = width * this.camera.scale, pixelHeight = rowHeight * this.camera.scale;
                        context.strokeRect(x, y, pixelWidth, pixelHeight);
                        context.fillText(rows[rowIndex][cellIndex], x + pixelWidth / 2, y + pixelHeight / 2);
                        x += pixelWidth;
                    }
                    y += rowHeight * this.camera.scale;
                }
            }
        } else if (entity.type === 'DIMENSION') {
            const projected = projection && 'dimension' in projection ? projection.dimension : projectDimension(payload, this.#document?.getObject(String(payload.styleId ?? ''))?.payload);
            drawn = projected !== null;
            if (projected) {
                if (projection?.dimensionMatrix) {
                    const [a, b, c, d, e, f] = projection.dimensionMatrix;
                    const [x, y] = this.worldToScreen([
                        0,
                        0
                    ]), k = this.camera.scale;
                    context.transform(a, -b, -c, d, k * e + x - a * x + c * y, -k * f + y + b * x - d * y);
                }
                for (const arc of projected.arcs){
                    const screen = this.worldToScreen(arc.center);
                    context.beginPath();
                    context.arc(screen[0], screen[1], arc.radius * this.camera.scale, -arc.startAngle, -arc.endAngle, true);
                    context.stroke();
                }
                for (const segment of projected.lines)this.#strokePath(segment);
                for (const arrow of projected.arrows){
                    this.#strokePath(arrow, true);
                    context.fill();
                }
                const label = projected.label, screen = this.worldToScreen(label.position);
                context.translate(screen[0], screen[1]);
                context.rotate(-label.rotation);
                context.font = `${Math.max(.01, label.height * this.camera.scale)}px "Segoe UI", "Microsoft YaHei", sans-serif`;
                context.textAlign = 'center';
                context.textBaseline = 'bottom';
                context.fillText(label.text, 0, 0);
            }
        } else if ([
            'LEADER',
            'MLEADER'
        ].includes(entity.type)) {
            const values = points(Array.isArray(payload.vertices) && payload.vertices.length ? payload.vertices : payload.definitionPoints);
            drawn = this.#strokePath(values);
            if (drawn && entity.type === 'LEADER' && payload.arrowEnabled !== false && values.length >= 2) {
                const tip = this.worldToScreen(values[0]), next = this.worldToScreen(values[1]), length = Math.hypot(next[0] - tip[0], next[1] - tip[1]);
                if (length > 1e-6) {
                    const size = Math.max(5, Math.min(18, Math.abs(finite(payload.arrowSize, finite(payload.textHeight, 2.5))) * this.camera.scale)), ux = (next[0] - tip[0]) / length, uy = (next[1] - tip[1]) / length, rearX = tip[0] + ux * size, rearY = tip[1] + uy * size, half = size * .36;
                    context.beginPath();
                    context.moveTo(tip[0], tip[1]);
                    context.lineTo(rearX - uy * half, rearY + ux * half);
                    context.lineTo(rearX + uy * half, rearY - ux * half);
                    context.closePath();
                    context.fill();
                }
            }
            const position = point2(payload.textPosition);
            if (position && !payload.annotationId) {
                const screen = this.worldToScreen(position);
                const text = payload.text ?? payload.textOverride ?? (payload.measurement == null ? '' : finite(payload.measurement).toFixed(2)), style = this.#document?.getObject(String(payload.styleId ?? ''))?.payload;
                const height = Math.max(.01, finite(payload.textHeight, 2.5));
                context.font = `${height * this.camera.scale}px ${layoutCadText({
                    position: [
                        0,
                        0
                    ],
                    text: String(text),
                    height
                }, style).family}`;
                context.textAlign = 'left';
                context.textBaseline = 'bottom';
                context.fillText(String(text), screen[0], screen[1]);
            }
        } else if (entity.type === 'WIPEOUT') {
            const values = points(payload.vertices);
            drawn = values.length >= 3;
            if (drawn) {
                context.beginPath();
                values.forEach((value, index)=>{
                    const screen = this.worldToScreen(value);
                    if (index === 0) context.moveTo(...screen);
                    else context.lineTo(...screen);
                });
                context.closePath();
                context.globalAlpha = 1;
                context.fillStyle = this.#paperSheetState ? '#fffefb' : this.#background ?? (this.#theme === 'dark' ? '#081016' : '#f8fafc');
                context.fill();
            }
        } else if (entity.type === 'TRACE' && (payload.originalType === 'TRACE' || payload.originalType === 'MULTILEADER')) {
            const values = points(payload.vertices);
            drawn = values.length >= 3;
            if (drawn) {
                context.beginPath();
                values.forEach((value, index)=>{
                    const screen = this.worldToScreen(value);
                    if (index === 0) context.moveTo(...screen);
                    else context.lineTo(...screen);
                });
                context.closePath();
                context.fill();
            }
        } else if ([
            'SOLID',
            'TRACE',
            'REVISION_CLOUD'
        ].includes(entity.type)) {
            const values = points(payload.vertices);
            drawn = this.#strokePath(values, true);
            if (drawn) {
                context.globalAlpha = 0.12;
                context.fill();
                context.globalAlpha = 1;
            }
        } else if (entity.type === 'VIEWPORT') {
            const center = point2(payload.center), width = Math.abs(finite(payload.width)), height = Math.abs(finite(payload.height));
            if (!center || !width || !height) drawn = false;
            else {
                drawn = this.#drawViewport(entity, depth);
                const screen = this.worldToScreen([
                    center[0] - width / 2,
                    center[1] + height / 2
                ]);
                if ((!this.#plotMode || layerPayload?.plottable !== false) && !payload.clippingBoundaryId) context.strokeRect(screen[0], screen[1], width * this.camera.scale, height * this.camera.scale);
            }
        } else if (entity.type === 'TABLE') {
            const position = point2(payload.position);
            const columnWidths = Array.isArray(payload.columnWidths) ? payload.columnWidths.map((value)=>Math.abs(finite(value))) : [];
            const rowHeights = Array.isArray(payload.rowHeights) ? payload.rowHeights.map((value)=>Math.abs(finite(value))) : [];
            if (!position || !columnWidths.length || !rowHeights.length) drawn = false;
            else {
                const totalWidth = columnWidths.reduce((sum, value)=>sum + value, 0), totalHeight = rowHeights.reduce((sum, value)=>sum + value, 0);
                const topLeft = this.worldToScreen([
                    position[0],
                    position[1]
                ]);
                context.strokeRect(topLeft[0], topLeft[1], totalWidth * this.camera.scale, totalHeight * this.camera.scale);
                let cursor = 0;
                for (const width of columnWidths.slice(0, -1)){
                    cursor += width;
                    const x = topLeft[0] + cursor * this.camera.scale;
                    context.beginPath();
                    context.moveTo(x, topLeft[1]);
                    context.lineTo(x, topLeft[1] + totalHeight * this.camera.scale);
                    context.stroke();
                }
                cursor = 0;
                for (const height of rowHeights.slice(0, -1)){
                    cursor += height;
                    const y = topLeft[1] + cursor * this.camera.scale;
                    context.beginPath();
                    context.moveTo(topLeft[0], y);
                    context.lineTo(topLeft[0] + totalWidth * this.camera.scale, y);
                    context.stroke();
                }
            }
        } else if (entity.type === 'IMAGE') {
            const position = point2(payload.position), width = Math.abs(finite(payload.width, 20)), height = Math.abs(finite(payload.height, 12));
            if (!position) drawn = false;
            else {
                const topLeft = this.worldToScreen([
                    position[0],
                    position[1] + height
                ]);
                context.setLineDash([
                    5,
                    4
                ]);
                context.strokeRect(topLeft[0], topLeft[1], width * this.camera.scale, height * this.camera.scale);
                context.beginPath();
                context.moveTo(topLeft[0], topLeft[1]);
                context.lineTo(topLeft[0] + width * this.camera.scale, topLeft[1] + height * this.camera.scale);
                context.moveTo(topLeft[0] + width * this.camera.scale, topLeft[1]);
                context.lineTo(topLeft[0], topLeft[1] + height * this.camera.scale);
                context.stroke();
            }
        } else if (entity.type === 'INSERT') {
            const source = projection?.payload ?? payload;
            const blockRecordId = String(source.blockRecordId ?? '');
            const block = this.#document?.getObject(blockRecordId);
            const position = point2(source.position), base = point2(block?.payload.basePoint) ?? [
                0,
                0
            ];
            if (!block || !position) drawn = false;
            else {
                const reusable = depth === 0 && !projection && !view && !this.#sceneProvider && !this.#previewTarget && this.#spatialScene && this.#spatialScene.entities.length >= 1000;
                let instance = reusable ? this.#blocks.get(entity) : undefined;
                if (!instance) {
                    const inputScale = Array.isArray(source.scale) ? source.scale : [
                        source.scale ?? 1,
                        source.scale ?? 1
                    ];
                    const factorX = finite(inputScale[0], 1), factorY = finite(inputScale[1], factorX);
                    const localMatrix = multiply3(translation3(position[0], position[1]), multiply3(rotation3(finite(source.rotation)), multiply3(scale3(factorX, factorY), translation3(-base[0], -base[1]))));
                    const matrix = projection?.matrix ? multiply3(projection.matrix, localMatrix) : localMatrix;
                    const children = (this.#document?.listEntities({
                        ownerId: blockRecordId
                    }) ?? []).filter((child)=>!isAttachedAttribute(child) && !(child.type === 'ATTDEF' && (Number(child.payload.flags ?? 0) & 2) === 0));
                    const key = (projection?.instanceKey ?? '') + ';' + matrix.join(',');
                    const cost = children.length + 1;
                    instance = {
                        matrix,
                        children,
                        geometry: new Map(),
                        key,
                        cost
                    };
                    if (reusable && cost <= 256) {
                        if (this.#blockCost + cost > 32768) {
                            for (const [oldest, previous] of this.#blocks){
                                this.#blockCost -= previous.cost;
                                this.#blocks.delete(oldest);
                                if (this.#blockCost <= 24576) break;
                            }
                        }
                        this.#blocks.set(entity, instance);
                        this.#blockCost += cost;
                    }
                }
                const { matrix, children } = instance;
                drawn = children.length > 0;
                for (const child of children){
                    if (view && this.#viewportWorkRemaining-- <= 0) {
                        view.diagnostic.reason = 'budget';
                        drawn = false;
                        break;
                    }
                    const childLayer = this.#document?.getObject(String(child.payload.layerId ?? ''));
                    if (attributeHidden(child) || child.payload.visible === false || childLayer?.payload.visible === false || childLayer?.payload.frozen === true) continue;
                    try {
                        let transformed = child;
                        if (![
                            'INSERT',
                            'DIMENSION',
                            'TEXT',
                            'MTEXT',
                            'ATTRIB',
                            'ATTDEF'
                        ].includes(child.type)) {
                            const prior = instance.geometry.get(child);
                            transformed = prior ?? this.#projectChild(child, matrix);
                            if (!prior && reusable && (child.type === 'LINE' || child.type === 'ARC' || child.type === 'CIRCLE' || child.type === 'LWPOLYLINE' && Array.isArray(child.payload.vertices) && child.payload.vertices.length <= 32)) {
                                instance.geometry.set(child, transformed);
                            }
                        }
                        const byBlock = child.payload.trueColor == null && (child.payload.color === 0 || /^byblock$/i.test(String(child.payload.color)));
                        const effectiveLayer = childLayer?.name === '0' ? layerPayload : childLayer?.payload;
                        const childColor = overrideColor || byBlock ? color : this.#color(child, effectiveLayer);
                        const identity = {
                            payload: child.payload,
                            instanceKey: instance.key,
                            matrix,
                            ...child.type === 'DIMENSION' ? this.#dimensionInView(child, matrix) : {}
                        };
                        if (!this.#drawEntity(transformed, childColor, depth + 1, overrideColor, identity, {
                            layer: effectiveLayer,
                            lineweight: rawLineweight,
                            linetypeId
                        })) drawn = false;
                    } catch  {
                        drawn = false;
                    }
                }
                if (this.#document) try {
                    const attributes = insertAttributes(this.#document, entity);
                    if (!children.length && attributes.length) drawn = true;
                    for (const attribute of attributes){
                        if (!visibleAttribute(this.#document, attribute)) continue;
                        const ownLayer = this.#document.getObject(String(attribute.payload.layerId ?? ''));
                        const effectiveLayer = ownLayer?.name === '0' ? layerPayload : ownLayer?.payload;
                        const byBlock = attribute.payload.trueColor == null && (attribute.payload.color === 0 || /^byblock$/i.test(String(attribute.payload.color)));
                        const attributeColor = overrideColor || byBlock ? color : this.#color(attribute, effectiveLayer);
                        const identity = projection?.matrix ? {
                            payload: attribute.payload,
                            matrix: projection.matrix,
                            instanceKey: projection.instanceKey
                        } : undefined;
                        if (!this.#drawEntity(attribute, attributeColor, depth + 1, overrideColor, identity, {
                            layer: effectiveLayer,
                            lineweight: rawLineweight,
                            linetypeId
                        })) drawn = false;
                    }
                } catch  {
                    drawn = false;
                }
            }
        } else if (entity.type === 'SOLID3D') {
            const values = points(payload.vertices);
            if (values.length < 2) drawn = false;
            else {
                const minX = Math.min(...values.map((value)=>value[0])), maxX = Math.max(...values.map((value)=>value[0]));
                const minY = Math.min(...values.map((value)=>value[1])), maxY = Math.max(...values.map((value)=>value[1]));
                drawn = this.#strokePath([
                    [
                        minX,
                        minY
                    ],
                    [
                        maxX,
                        minY
                    ],
                    [
                        maxX,
                        maxY
                    ],
                    [
                        minX,
                        maxY
                    ]
                ], true);
            }
        } else drawn = false;
        context.restore();
        if (view && entity.type !== 'INSERT') {
            if (drawn) {
                view.diagnostic.rendered++;
                if (APPROXIMATE_TYPES.has(entity.type)) view.diagnostic.approximated++;
            } else view.diagnostic.unsupported++;
        }
        return drawn;
    }
    #dimensionInView(entity, matrix) {
        const original = projectDimension(entity.payload, this.#document?.getObject(String(entity.payload.styleId ?? ''))?.payload);
        if (!original) return {
            dimension: null
        };
        const determinant = matrix[0] * matrix[3] - matrix[1] * matrix[2];
        const sx = Math.hypot(matrix[0], matrix[1]), sy = Math.hypot(matrix[2], matrix[3]);
        if (!matrix.every(Number.isFinite) || sx === 0 || sy === 0 || Math.abs(determinant) <= 1e-12 * sx * sy) return {
            dimension: null
        };
        const similarity = determinant > 0 && Math.abs(sx - sy) <= 1e-10 * Math.max(sx, sy) && Math.abs(matrix[0] * matrix[2] + matrix[1] * matrix[3]) <= 1e-10 * sx * sy;
        if (!similarity) return {
            dimension: original,
            dimensionMatrix: matrix
        };
        const point = (p)=>[
                matrix[0] * p[0] + matrix[2] * p[1] + matrix[4],
                matrix[1] * p[0] + matrix[3] * p[1] + matrix[5]
            ];
        const angle = Math.atan2(matrix[1], matrix[0]), scale = Math.hypot(matrix[0], matrix[1]);
        const reflected = matrix[0] * matrix[3] - matrix[1] * matrix[2] < 0;
        const arcs = original.arcs.map((arc)=>({
                ...arc,
                center: point(arc.center),
                radius: arc.radius * scale,
                startAngle: reflected ? angle - arc.endAngle : arc.startAngle + angle,
                endAngle: reflected ? angle - arc.startAngle : arc.endAngle + angle
            }));
        return {
            dimension: {
                ...original,
                arcs,
                lines: original.lines.map(([a, b])=>[
                        point(a),
                        point(b)
                    ]),
                arrows: original.arrows.map((arrow)=>arrow.map(point)),
                label: {
                    ...original.label,
                    position: point(original.label.position),
                    height: original.label.height * Math.hypot(matrix[0], matrix[1]),
                    rotation: original.label.rotation + Math.atan2(matrix[1], matrix[0])
                }
            }
        };
    }
    #drawViewport(entity, depth) {
        if (this.#viewportState) return false;
        const diagnostic = {
            entityId: entity.id,
            rendered: 0,
            hidden: 0,
            approximated: 0,
            unsupported: 0
        };
        this.#viewportDiagnostics.push(diagnostic);
        const document = this.#document, p = entity.payload, center = point2(p.center), viewCenter = point2(p.viewCenter);
        const width = finite(p.width), height = finite(p.height), viewHeight = finite(p.viewHeight), twist = finite(p.twistAngle);
        if (!document || entity.ownerId === document.spaces.modelSpaceId || entity.ownerId !== this.#activeSpaceId()) {
            diagnostic.reason = 'not-paper-space';
            return false;
        }
        if (!center || !viewCenter || width <= 0 || height <= 0 || viewHeight <= 0 || !Number.isFinite(height / viewHeight)) {
            diagnostic.reason = 'invalid-view';
            return false;
        }
        const target = p.viewTarget == null ? [
            0,
            0
        ] : point2(p.viewTarget);
        const direction = p.viewDirection;
        const topView = direction == null || Array.isArray(direction) && direction[0] === 0 && direction[1] === 0 && direction[2] === 1;
        const flags = finite(p.flags);
        if (p.status === 0 || (flags & 0x20000) !== 0 || p.viewportId === 1) {
            diagnostic.hidden++;
            return true;
        }
        const clipping = viewportClip(document, entity), nonRectangular = clipping !== null && clipping !== 'invalid';
        if (clipping === 'invalid' || p.perspective === true || p.clipBoundaryId || p.nonRectangularClip === true && !nonRectangular || !target || !topView || (flags & (0x1 | 0x2 | 0x4 | 0x10)) !== 0 || (flags & 0x10000) !== 0 && !nonRectangular || Array.isArray(p.unresolvedViewportReferences) && p.unresolvedViewportReferences.length > 0) {
            diagnostic.reason = 'unsupported-view';
            return false;
        }
        const scale = height / viewHeight;
        const matrix = multiply3(translation3(center[0] - scale * viewCenter[0], center[1] - scale * viewCenter[1]), multiply3(scale3(scale), multiply3(rotation3(twist), translation3(-target[0], -target[1]))));
        if (!matrix.every(Number.isFinite)) {
            diagnostic.reason = 'invalid-view';
            return false;
        }
        const context = this.#paintContext, corners = clipping?.kind === 'polyline' ? clipping.points : [
            [
                center[0] - width / 2,
                center[1] - height / 2
            ],
            [
                center[0] + width / 2,
                center[1] - height / 2
            ],
            [
                center[0] + width / 2,
                center[1] + height / 2
            ],
            [
                center[0] - width / 2,
                center[1] + height / 2
            ]
        ];
        context.save();
        const previous = this.#viewportState;
        this.#viewportState = {
            frozen: new Set(Array.isArray(p.frozenLayerIds) ? p.frozenLayerIds.map(String) : []),
            scale,
            diagnostic
        };
        let complete = true;
        try {
            context.beginPath();
            if (clipping?.kind === 'circle') {
                const screen = this.worldToScreen(clipping.center);
                context.arc(screen[0], screen[1], clipping.radius * this.camera.scale, 0, Math.PI * 2);
            } else if (clipping?.kind === 'ellipse') {
                const screen = this.worldToScreen(clipping.center);
                context.ellipse(screen[0], screen[1], clipping.radius * this.camera.scale, clipping.radius * clipping.ratio * this.camera.scale, -clipping.rotation, 0, Math.PI * 2);
            } else corners.forEach((point, i)=>{
                const screen = this.worldToScreen(point);
                i ? context.lineTo(...screen) : context.moveTo(...screen);
            });
            context.closePath();
            context.clip();
            const query = {
                document,
                spaceId: document.spaces.modelSpaceId
            };
            for (const model of this.#sceneProvider?.listEntities(query) ?? document.listEntities({
                ownerId: query.spaceId
            })){
                if (this.#viewportWorkRemaining <= 0) {
                    diagnostic.reason = 'budget';
                    complete = false;
                    break;
                }
                this.#viewportWorkRemaining--;
                if (model.ownerId !== query.spaceId || isAttachedAttribute(model)) continue;
                const layer = document.getObject(String(model.payload.layerId ?? ''))?.payload;
                if (model.payload.visible === false || layer?.visible === false || layer?.frozen === true || this.#plotMode && layer?.plottable === false || this.#viewportState.frozen.has(String(model.payload.layerId ?? ''))) {
                    diagnostic.hidden++;
                    continue;
                }
                try {
                    const graphic = model.type === 'PROXY_ENTITY' ? tracePreview(model) ?? model : model;
                    const transformed = graphic.type === 'PROXY_ENTITY' && graphic.payload.originalType === 'MULTILEADER' ? graphic : {
                        ...graphic,
                        payload: transformEntityPayload(graphic.type, graphic.payload, matrix)
                    };
                    const identity = {
                        payload: model.payload,
                        instanceKey: `viewport:${entity.id};${matrix.join(',')}`,
                        matrix,
                        ...model.type === 'DIMENSION' ? this.#dimensionInView(model, matrix) : {}
                    };
                    const before = diagnostic.unsupported;
                    if (!this.#drawEntity(transformed, this.#color(model, layer), depth + 1, false, identity)) {
                        complete = false;
                        if (diagnostic.unsupported === before) diagnostic.unsupported++;
                    }
                } catch  {
                    diagnostic.unsupported++;
                    complete = false;
                }
            }
        } finally{
            this.#viewportState = previous;
            context.restore();
        }
        return complete;
    }
}
