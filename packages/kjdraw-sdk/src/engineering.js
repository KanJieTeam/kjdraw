// Generated from engineering.ts by scripts/build-typescript.mjs. Do not edit directly.
import { lookupRecord } from './object-registry.js';
import { KJValidationError } from './errors.js';
import { canonicalStringify } from './utils.js';
const INDEX = 'kjdraw.plates.v1';
const TYPE = 'KJDRAW_PLATE';
const key = (id, part)=>'kj.plate:' + id + ':' + part;
function fail(message) {
    throw new KJValidationError('Plate: ' + message);
}
function checkId(id) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(id) || /^(?:prototype|constructor)$/i.test(id) || Object.hasOwn(Object.prototype, id)) fail('invalid plate id');
}
function checkOperation(op) {
    if (!op || typeof op !== 'object' || Array.isArray(op)) fail('expected a plate operation');
    checkId(op.id);
    const parameters = [
        'width',
        'height',
        'rows',
        'columns',
        'diameter',
        'margin'
    ];
    let fields;
    switch(op.kind){
        case 'create':
            fields = [
                ...parameters,
                'origin'
            ];
            break;
        case 'update':
            if (!parameters.some((name)=>Object.hasOwn(op, name))) fail('missing update parameters');
            fields = parameters;
            break;
        case 'moveHole':
        case 'editRow':
            fields = [
                'hole',
                'x',
                'y'
            ];
            break;
        case 'setDiameter':
            fields = [
                'holes',
                'diameter'
            ];
            break;
        default:
            return fail('unsupported operation');
    }
    for (const [name, value] of Object.entries(op)){
        if (name === 'kind' || name === 'id') continue;
        if (!fields.includes(name) || value == null) fail('unknown or empty field ' + name);
    }
}
function checkDimensions(p) {
    if (!Number.isInteger(p.rows) || !Number.isInteger(p.columns) || p.rows < 1 || p.columns < 1 || p.rows > 64 || p.columns > 64 || p.rows * p.columns > 256) fail('expected 1–64 rows/columns and at most 256 holes');
    if (![
        p.width,
        p.height,
        p.diameter,
        p.margin
    ].every((v)=>Number.isFinite(v) && v > 0 && v <= 1e6)) fail('invalid or oversized dimensions');
    if (p.margin * 2 >= Math.min(p.width, p.height) || p.diameter >= Math.min(p.width, p.height)) fail('invalid grid margin or diameter');
    if (!Array.isArray(p.origin) || p.origin.length !== 2 || ![
        p.origin[0],
        p.origin[1]
    ].every((v)=>Number.isFinite(v) && Math.abs(v) <= 1e7)) fail('invalid origin');
}
function checkRecipe(p) {
    checkDimensions(p);
    const [x, y] = p.origin;
    if (!Array.isArray(p.holes) || p.holes.length !== p.rows * p.columns) fail('invalid hole list');
    for(let i = 0; i < p.holes.length; i++){
        const a = p.holes[i];
        if (!a || ![
            a.x,
            a.y,
            a.diameter
        ].every(Number.isFinite) || a.diameter <= 0) fail('invalid hole ' + (i + 1));
        const r = a.diameter / 2;
        if (a.x - r <= x || a.x + r >= x + p.width || a.y - r <= y || a.y + r >= y + p.height) fail('hole ' + (i + 1) + ' touches or crosses the plate boundary');
        for(let j = 0; j < i; j++){
            const b = p.holes[j];
            if (Math.hypot(a.x - b.x, a.y - b.y) <= r + b.diameter / 2) fail('holes ' + (j + 1) + ' and ' + (i + 1) + ' overlap or touch');
        }
    }
}
function gridPoint(p, i) {
    const offset = (size, n, k)=>n === 1 ? size / 2 : p.margin + k * (size - 2 * p.margin) / (n - 1);
    return [
        p.origin[0] + offset(p.width, p.columns, i % p.columns),
        p.origin[1] + offset(p.height, p.rows, Math.floor(i / p.columns))
    ];
}
function revise(old, op) {
    if (op.kind === 'create' || op.kind === 'update') {
        if (op.kind === 'create' && old) fail('duplicate plate id');
        if (op.kind === 'update' && !old) return fail('plate not found');
        const dimensions = op.kind === 'create' ? {
            id: op.id,
            width: op.width,
            height: op.height,
            rows: op.rows,
            columns: op.columns,
            diameter: op.diameter,
            margin: op.margin ?? Math.max(op.diameter * .55, Math.min(op.width, op.height) / 8),
            origin: op.origin ?? [
                0,
                0
            ]
        } : {
            id: old.id,
            width: op.width ?? old.width,
            height: op.height ?? old.height,
            rows: op.rows ?? old.rows,
            columns: op.columns ?? old.columns,
            diameter: op.diameter ?? old.diameter,
            margin: op.margin ?? old.margin,
            origin: old.origin
        };
        checkDimensions(dimensions);
        const holes = Array.from({
            length: dimensions.rows * dimensions.columns
        }, (_, i)=>{
            const [x, y] = gridPoint(dimensions, i);
            const previous = old?.holes[i];
            if (!old || !previous) return {
                x,
                y,
                diameter: dimensions.diameter
            };
            const [u, v] = gridPoint(old, i);
            return {
                ...previous.x === u && previous.y === v ? {
                    x,
                    y
                } : {
                    x: previous.x,
                    y: previous.y
                },
                diameter: op.diameter ?? previous.diameter
            };
        });
        return {
            ...dimensions,
            holes
        };
    }
    if (!old) return fail('plate not found');
    const next = structuredClone(old);
    const hole = (n)=>Number.isInteger(n) && n >= 1 && n <= next.holes.length ? next.holes[n - 1] : fail('invalid hole number');
    if (op.kind === 'setDiameter') {
        if (!Array.isArray(op.holes) || !op.holes.length || op.holes.length > next.holes.length || new Set(op.holes).size !== op.holes.length) fail('invalid or duplicate hole numbers');
        for (const n of op.holes)hole(n).diameter = op.diameter;
    } else {
        const selected = hole(op.hole);
        selected.x = op.x;
        selected.y = op.y;
    }
    return next;
}
function cellText(value, width) {
    const raw = String(value);
    if (raw.length <= width) return raw;
    if (Math.abs(value) < 1e-5) return value.toExponential(3);
    const sign = value < 0 ? 1 : 0;
    const digits = String(Math.trunc(Math.abs(value))).length;
    const decimals = Math.max(0, Math.min(6, width - sign - digits - 1));
    return String(Number(value.toFixed(decimals)));
}
function layout(p) {
    checkRecipe(p);
    const parts = new Map();
    const add = (role, type, payload)=>{
        const id = key(p.id, role);
        parts.set(id, {
            type,
            payload
        });
        return id;
    };
    const [x, y] = p.origin;
    const top = y + p.height, right = x + p.width;
    const h = Math.min(p.width, p.height) / 40;
    const text = (role, value, left, bottom, height = h)=>add(role, 'TEXT', {
            text: value,
            position: [
                left,
                bottom,
                0
            ],
            height,
            rotation: 0
        });
    const corners = [
        [
            x,
            y,
            0
        ],
        [
            right,
            y,
            0
        ],
        [
            right,
            top,
            0
        ],
        [
            x,
            top,
            0
        ]
    ];
    const outlineId = add('outline', 'LWPOLYLINE', {
        closed: true,
        elevation: 0,
        vertices: corners.map((point)=>({
                point,
                startWidth: 0,
                endWidth: 0,
                bulge: 0
            }))
    });
    function dimension(role, end, anchor, measurement) {
        return add(role, 'DIMENSION', {
            dimensionType: 'ALIGNED',
            definitionPoints: [
                anchor,
                corners[0],
                corners[end]
            ],
            measurement,
            textHeight: h,
            arrowSize: h,
            dimensionAssociations: [
                0,
                end
            ].map((vertexIndex, index)=>({
                    entityId: outlineId,
                    feature: 'vertex',
                    vertexIndex,
                    definitionPointIndex: index + 1
                }))
        });
    }
    const dimensionIds = [
        dimension('width', 1, [
            right,
            y - 4 * h,
            0
        ], p.width),
        dimension('height', 3, [
            x - 4 * h,
            top,
            0
        ], p.height)
    ];
    const cols = [
        0,
        5,
        18,
        31,
        41
    ];
    const tableX = right + 5 * h, rowHeight = h * 2.2;
    const pageSize = 16;
    for(let first = 0; first < p.holes.length; first += pageSize){
        const grid = 'grid-' + first;
        const line = (role, x0, y0, x1, y1)=>add(grid + '-' + role, 'LINE', {
                start: [
                    x0,
                    y0,
                    0
                ],
                end: [
                    x1,
                    y1,
                    0
                ],
                reviewGridId: key(p.id, grid)
            });
        const left = tableX + first / pageSize * 43 * h;
        const rows = Math.min(pageSize, p.holes.length - first) + 1;
        for(let j = 0; j <= rows; j++){
            const y0 = top - j * rowHeight;
            line('h' + j, left, y0, left + 41 * h, y0);
        }
        cols.forEach((offset, j)=>line('v' + j, left + offset * h, top, left + offset * h, top - rows * rowHeight));
        [
            'NO.',
            'X (mm)',
            'Y (mm)',
            'D (mm)'
        ].forEach((title, j)=>text('heading-' + first + '-' + j, title, left + (cols[j] + .5) * h, top - 1.6 * h));
    }
    const groups = new Map();
    const holes = p.holes.map((bore, index)=>{
        const hole = index + 1, tag = 'H' + String(hole).padStart(2, '0');
        const entityId = add('hole-' + hole, 'CIRCLE', {
            center: [
                bore.x,
                bore.y,
                0
            ],
            radius: bore.diameter / 2,
            normal: [
                0,
                0,
                1
            ]
        });
        const labelId = text('label-' + hole, tag, bore.x + bore.diameter * .42, bore.y + bore.diameter * .42, h * .8);
        const left = tableX + Math.floor(index / pageSize) * 43 * h;
        const baseline = top - (index % pageSize + 1) * rowHeight - 1.6 * h;
        const cell = (j, value)=>text('cell-' + hole + '-' + j, value, left + (cols[j] + .5) * h, baseline);
        const rowIds = [
            cell(0, tag),
            cell(1, cellText(bore.x, 12)),
            cell(2, cellText(bore.y, 12)),
            cell(3, cellText(bore.diameter, 9))
        ];
        groups.set(bore.diameter, (groups.get(bore.diameter) ?? 0) + 1);
        return {
            ...bore,
            hole,
            entityId,
            labelId,
            rowIds
        };
    });
    const bottom = top - (Math.min(p.holes.length, pageSize) + 1) * rowHeight;
    text('summary', 'HOLES   ' + holes.length + '     /     DIAMETER (mm)    x    QTY', tableX, bottom - 2.5 * h);
    const quantities = [
        ...groups
    ].sort(([a], [b])=>a - b).map(([diameter, count], i)=>({
            diameter,
            count,
            entityId: text('quantity-' + i, 'D ' + diameter + '    x    ' + count, tableX, bottom - (4.5 + 2 * i) * h)
        }));
    return {
        parts,
        state: {
            ...p,
            outlineId,
            dimensionIds,
            holes,
            quantities,
            entityIds: [
                ...parts.keys()
            ]
        }
    };
}
const marker = (id)=>({
        format: TYPE,
        plateId: id
    });
const equal = (left, right)=>left === right || canonicalStringify(left) === canonicalStringify(right);
function stored(get, id, dictionary) {
    checkId(id);
    const record = get(key(id, 'parameters'));
    if (!record) return null;
    if (record.kind !== 'custom' || record.type !== TYPE || record.erased || record.ownerId !== dictionary || record.payload.id !== id || record.payload.version !== 1 || !equal(record.source, marker(id))) return fail('invalid parameter record for ' + id);
    const { version, ...recipe } = record.payload;
    const fields = [
        'id',
        'width',
        'height',
        'rows',
        'columns',
        'diameter',
        'margin',
        'origin',
        'holes'
    ];
    if (Object.keys(recipe).some((key)=>!fields.includes(key))) fail('unknown parameter field');
    return structuredClone(recipe);
}
function component(record, model, plate, spec) {
    if (!record || record.kind !== 'entity' || record.type !== spec.type || record.ownerId !== model || !equal(record.source, marker(plate))) return fail('missing or conflicting ' + spec.type + ' on ' + plate);
    return record;
}
function verify(plan, get, model, allowed) {
    for (const [id, spec] of plan.parts){
        const record = component(get(id), model, plan.state.id, spec);
        if (record.erased) fail('erased component ' + id);
        for (const [name, value] of Object.entries(spec.payload)){
            if (!allowed?.get(id)?.includes(name) && !equal(record.payload[name], value)) fail('conflicting edit to ' + id + '.' + name);
        }
    }
}
function requireUnits(units) {
    if (units !== 'millimeter') fail('requires a millimeter drawing');
}
export function readPlate(doc, id) {
    const get = (part)=>doc.getObject(part, {
            includeErased: true
        });
    const recipe = stored(get, id, doc.namedObjectsDictionaryId);
    if (plateIndex(doc.getOpaquePayload(INDEX)).includes(id) !== Boolean(recipe)) return fail('inconsistent plate index');
    if (!recipe) return null;
    requireUnits(doc.header.units);
    const plan = layout(recipe);
    verify(plan, get, doc.spaces.modelSpaceId);
    return plan.state;
}
function plateIndex(index) {
    if (index === undefined) return [];
    if (!Array.isArray(index) || new Set(index).size !== index.length) return fail('invalid plate index');
    for (const id of index)checkId(id);
    return [
        ...index
    ];
}
function writable(tx, id) {
    const layer = typeof id === 'string' ? tx.getObject(id) : null;
    if (!layer || layer.erased || layer.payload.locked || layer.payload.frozen || layer.payload.visible === false) fail('missing or protected layer');
}
function write(tx, old, recipe) {
    const { id } = recipe, plan = layout(recipe);
    const draft = tx._draft(), model = draft.spaces.modelSpaceId;
    const newLayer = draft.tables.layers.currentId;
    const parameterId = key(id, 'parameters');
    const payload = {
        version: 1,
        ...recipe
    };
    const source = marker(id);
    if (old) for (const part of old.parts.keys()){
        if (plan.parts.has(part)) continue;
        writable(tx, tx.getObject(part)?.payload.layerId);
        tx.eraseObject(part);
    }
    for (const [part, spec] of plan.parts){
        const current = tx.getObject(part);
        if (!current) {
            if (old?.parts.has(part)) fail('lost binding ' + part);
            writable(tx, newLayer);
            tx.createEntity(spec.type, spec.payload, {
                id: part,
                ownerId: model,
                source
            });
            continue;
        }
        component(current, model, id, spec);
        if (!old || !current.erased && !old.parts.has(part)) fail('component id in use ' + part);
        if (!current.erased && equal(old.parts.get(part)?.payload, spec.payload) && Object.entries(spec.payload).every(([name, value])=>equal(current.payload[name], value))) continue;
        writable(tx, current.payload.layerId);
        const patch = {};
        for (const [name, value] of Object.entries(spec.payload))if (!equal(current.payload[name], value)) patch[name] = value;
        if (current.erased || Object.keys(patch).length) tx.updateObject(part, {
            erased: false,
            payload: patch
        });
    }
    if (old) tx.updateObject(parameterId, {
        payload
    });
    else {
        tx.createObject({
            id: parameterId,
            kind: 'custom',
            type: TYPE,
            ownerId: draft.namedObjectsDictionaryId,
            payload,
            source
        });
        tx.putOpaquePayload(INDEX, [
            ...plateIndex(draft.opaquePayloads[INDEX]),
            id
        ]);
    }
    return plan.state;
}
const planned = new WeakMap();
export function applyPlateInTransaction(tx, op) {
    checkOperation(op);
    requireUnits(tx._draft().header.units);
    const get = (part)=>tx.getObject(part);
    const draft = tx._draft();
    const current = stored(get, op.id, draft.namedObjectsDictionaryId);
    if (plateIndex(draft.opaquePayloads[INDEX]).includes(op.id) !== Boolean(current)) return fail('inconsistent plate index');
    const previous = current ? layout(current) : null;
    if (previous) verify(previous, get, tx._draft().spaces.modelSpaceId);
    const recipe = revise(current, op);
    const result = write(tx, previous, recipe);
    const batch = planned.get(draft) ?? new Map();
    batch.set(op.id, structuredClone(recipe));
    planned.set(draft, batch);
    return result;
}
export async function applyPlateOperation(doc, op, expectedRevision = doc.revision) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) return fail('invalid expected revision');
    checkOperation(op);
    const request = structuredClone(op);
    return doc.transact('Plate ' + request.kind, (tx)=>applyPlateInTransaction(tx, request), {
        expectedRevision,
        source: 'engineering:plate'
    });
}
function numberCell(text) {
    if (typeof text !== 'string' || text.length > 40 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text.trim())) return fail('invalid numeric table cell');
    const value = Number(text);
    return Number.isFinite(value) ? value : fail('invalid numeric table cell');
}
export function syncPlateAssociations(tx, before) {
    const draft = tx._draft(), batch = planned.get(draft);
    const index = draft.opaquePayloads[INDEX], prior = before.opaquePayloads[INDEX];
    const changes = new Set(batch?.keys());
    for (const part of tx._editedObjectIds()){
        if (!part.startsWith('kj.plate:')) continue;
        const id = part.split(':')[1];
        if (lookupRecord(before, key(id, 'parameters'))?.type === TYPE || equal(lookupRecord(before, part)?.source, marker(id))) changes.add(id);
    }
    if (!changes.size && index === undefined && prior === undefined) return;
    const ids = new Set(plateIndex(index));
    const previousIds = new Set(plateIndex(prior));
    for (const id of previousIds)if (!ids.has(id)) fail('removed plate index entry');
    for (const id of ids)if (!previousIds.has(id) && !batch?.has(id)) fail('unexpected plate index entry');
    if (ids.size) requireUnits(draft.header.units);
    const get = (part)=>tx.getObject(part);
    const original = (part)=>lookupRecord(before, part) ?? null;
    for (const id of changes){
        if (!ids.has(id)) fail('missing plate index entry');
        const recipe = stored(get, id, draft.namedObjectsDictionaryId) ?? fail('missing plate parameters');
        const previous = layout(recipe);
        const prepared = batch?.get(id);
        if (prepared) {
            if (!equal(recipe, prepared)) fail('unexpected parameter edit');
        } else {
            const priorRecipe = stored(original, id, before.namedObjectsDictionaryId);
            if (!equal(recipe, priorRecipe)) fail('unexpected parameter edit');
            verify(previous, original, before.spaces.modelSpaceId);
        }
        const inputs = new Map();
        for (const hole of previous.state.holes){
            inputs.set(hole.entityId, [
                'center',
                'radius'
            ]);
            for (const cell of hole.rowIds.slice(1))inputs.set(cell, [
                'text'
            ]);
        }
        verify(previous, get, draft.spaces.modelSpaceId, inputs);
        let changed = false;
        for (const hole of previous.state.holes){
            const circle = get(hole.entityId).payload;
            const center = circle.center;
            if (!Array.isArray(center) || center[2] !== 0 || typeof circle.radius !== 'number') fail('invalid hole geometry');
            const dimensions = [
                center[0],
                center[1],
                circle.radius * 2
            ];
            const target = recipe.holes[hole.hole - 1];
            const names = [
                'x',
                'y',
                'diameter'
            ];
            for (const [index, name] of names.entries()){
                const original = hole[name], geometry = dimensions[index];
                const cell = get(hole.rowIds[index + 1]);
                const currentText = cell.payload.text;
                const edited = currentText !== previous.parts.get(cell.id).payload.text;
                if (geometry === original && !edited) continue;
                const cellValue = edited ? numberCell(currentText) : original;
                if (edited && geometry !== original && geometry !== cellValue) fail('conflicting hole and table edits');
                if (edited) writable(tx, cell.payload.layerId);
                target[name] = edited ? cellValue : geometry;
                changed = true;
            }
        }
        if (changed) write(tx, previous, recipe);
    }
}
