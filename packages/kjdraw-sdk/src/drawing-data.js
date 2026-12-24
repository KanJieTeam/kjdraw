// Generated from drawing-data.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
import { applyPlateInTransaction } from './engineering.js';
const MAX_ROWS = 10000, MAX_TEXT = 4 * 1024 * 1024;
const reserved = new Set([
    '__proto__',
    'prototype',
    'constructor'
]);
function fail(message) {
    throw new KJValidationError(message);
}
function field(name) {
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(name) || reserved.has(name)) fail('Invalid column or recipe name');
}
function cleanRow(value, index) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`Row ${index} must be an object`);
    const row = Object.create(null);
    const keys = Object.keys(value);
    if (keys.length > 64) fail(`Row ${index} has more than 64 columns`);
    for (const key of keys){
        field(key);
        const cell = Object.getOwnPropertyDescriptor(value, key)?.value;
        if (typeof cell === 'number' && Number.isFinite(cell)) row[key] = cell;
        else if (typeof cell === 'string' && cell.length <= 2048) {
            if (cell.trim()) row[key] = cell.trim();
        } else fail(`Invalid cell in row ${index}, column ${key}`);
    }
    if (typeof row.kind !== 'string') fail(`Missing kind in row ${index}`);
    field(row.kind);
    return Object.freeze(row);
}
function rowsFromTable(text, separator) {
    const rows = [];
    let names;
    let record = [], cell = '', quoted = false, closed = false;
    const flush = ()=>{
        if (record.length >= 64 || cell.length > 2048) fail('Table cell or column limit exceeded');
        record.push(cell.trim());
        cell = '';
        closed = false;
    };
    for(let i = 0; i <= text.length; i++){
        const c = text[i] ?? '\n';
        if (quoted) {
            if (c !== '"') cell += c;
            else if (text[i + 1] === '"') {
                cell += '"';
                i++;
            } else {
                quoted = false;
                closed = true;
            }
        } else if (c === separator) flush();
        else if (c === '\r' || c === '\n') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            flush();
            const cells = record;
            record = [];
            if (!cells.some(Boolean)) continue;
            if (!names) {
                names = cells;
                names.forEach(field);
                if (!names.includes('kind') || new Set(names).size !== names.length) fail('Expected unique column names including kind');
            } else {
                if (cells.length !== names.length) fail(`Wrong column count at row ${rows.length + 1}`);
                if (rows.length === MAX_ROWS) fail('Too many data rows');
                rows.push(cleanRow(Object.fromEntries(names.map((name, k)=>[
                        name,
                        cells[k]
                    ])), rows.length + 1));
            }
        } else if (c === '"' && !cell && !closed) quoted = true;
        else if (closed || c === '"') fail('Invalid quote in table');
        else cell += c;
    }
    if (quoted) fail('Unclosed quoted field');
    return rows;
}
export function parseDrawingData(source, format) {
    if (typeof source !== 'string' || source.length > MAX_TEXT || new TextEncoder().encode(source).length > MAX_TEXT) fail('Expected up to 4 MiB of text');
    const text = source.replace(/^\uFEFF/, '');
    if (format === 'json') {
        const rows = JSON.parse(text);
        if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) fail('Expected 1 to 10000 JSON rows');
        return rows.map((row, i)=>cleanRow(row, i + 1));
    }
    if (format !== 'csv' && format !== 'tsv') fail('Unsupported drawing data format');
    const rows = rowsFromTable(text, format === 'tsv' ? '\t' : ',');
    if (!rows.length) fail('Expected at least one data row');
    return rows;
}
function numeric(value, key) {
    if (value === undefined || typeof value === 'string' && !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) || !Number.isFinite(Number(value))) fail(`Expected a finite number for ${key}`);
    return Number(value);
}
function allow(row, keys) {
    for (const key of Object.keys(row))if (key !== 'kind' && !keys.includes(key)) fail(`Unexpected column ${key}`);
}
function plate(tx, row) {
    const { kind, id } = row;
    if (id === undefined) fail('Plate id required');
    const op = {
        kind,
        id: String(id)
    };
    const fields = kind === 'create' || kind === 'update' ? [
        'width',
        'height',
        'rows',
        'columns',
        'diameter',
        'margin'
    ] : kind === 'setDiameter' ? [
        'diameter'
    ] : [
        'hole',
        'x',
        'y'
    ];
    allow(row, [
        'id',
        ...fields,
        ...kind === 'create' ? [
            'x',
            'y'
        ] : kind === 'setDiameter' ? [
            'holes'
        ] : []
    ]);
    for (const key of fields)if (row[key] !== undefined) op[key] = numeric(row[key], key);
    if (kind === 'create' && (row.x !== undefined || row.y !== undefined)) op.origin = [
        numeric(row.x, 'x'),
        numeric(row.y, 'y')
    ];
    if (kind === 'setDiameter') op.holes = String(row.holes ?? '').split('|').map((part)=>numeric(part.trim(), 'holes'));
    applyPlateInTransaction(tx, op);
}
function primitive(tx, row) {
    const { kind } = row;
    const target = tx._draft().tables.layers.currentId;
    const layer = target ? tx.getObject(target) : null;
    if (!layer || layer.erased || layer.payload.locked || layer.payload.frozen || layer.payload.visible === false) fail('Missing or protected layer');
    const x = numeric(row.x, 'x'), y = numeric(row.y, 'y');
    if (kind === 'line') {
        allow(row, [
            'x',
            'y',
            'x2',
            'y2'
        ]);
        const x2 = numeric(row.x2, 'x2'), y2 = numeric(row.y2, 'y2');
        if (x === x2 && y === y2) fail('Zero-length line');
        tx.createEntity('LINE', {
            start: [
                x,
                y
            ],
            end: [
                x2,
                y2
            ]
        });
        return;
    }
    if (kind === 'circle') {
        allow(row, [
            'x',
            'y',
            'radius'
        ]);
        tx.createEntity('CIRCLE', {
            center: [
                x,
                y
            ],
            radius: numeric(row.radius, 'radius')
        });
        return;
    }
    if (kind === 'point') {
        allow(row, [
            'x',
            'y',
            'z',
            'label',
            'textHeight'
        ]);
        tx.createEntity('POINT', {
            position: [
                x,
                y,
                numeric(row.z ?? 0, 'z')
            ]
        });
    } else {
        allow(row, [
            'x',
            'y',
            'width',
            'height',
            'label',
            'textHeight'
        ]);
        const w = numeric(row.width, 'width'), h = numeric(row.height, 'height');
        if (x + w <= x || y + h <= y) fail('Width and height must be positive at drawing precision');
        tx.createEntity('LWPOLYLINE', {
            closed: true,
            vertices: [
                [
                    x,
                    y
                ],
                [
                    x + w,
                    y
                ],
                [
                    x + w,
                    y + h
                ],
                [
                    x,
                    y + h
                ]
            ]
        });
        if (kind === 'equipment') {
            tx.createEntity('LINE', {
                start: [
                    x,
                    y
                ],
                end: [
                    x + w,
                    y + h
                ]
            });
            tx.createEntity('LINE', {
                start: [
                    x + w,
                    y
                ],
                end: [
                    x,
                    y + h
                ]
            });
        }
    }
    if (row.label !== undefined) {
        const height = numeric(row.textHeight ?? 12, 'textHeight');
        const label = String(row.label);
        if (/[\u0000-\u001f]/.test(label)) fail('Use a single-line label');
        tx.createEntity('TEXT', {
            text: label,
            position: [
                x + height,
                y + height
            ],
            height
        });
    }
}
const builtins = Object.freeze({
    create: plate,
    update: plate,
    moveHole: plate,
    editRow: plate,
    setDiameter: plate,
    line: primitive,
    circle: primitive,
    point: primitive,
    room: primitive,
    equipment: primitive
});
export async function applyDrawingData(document, input, options = {}) {
    if (!Array.isArray(input) || !input.length || input.length > MAX_ROWS) fail('Expected 1 to 10000 drawing rows');
    const recipes = new Map(Object.entries(builtins));
    for (const [key, recipe] of Object.entries(options.recipes ?? {})){
        field(key);
        if (recipes.has(key) || typeof recipe !== 'function') fail(`Invalid or duplicate recipe ${key}`);
        recipes.set(key, recipe);
    }
    const { signal } = options;
    signal?.throwIfAborted();
    const rows = Array.from(input, (value, i)=>cleanRow(value, i + 1));
    if (rows.filter((row)=>builtins[String(row.kind)] === plate).length > 64) fail('At most 64 plate operations per batch');
    const expectedRevision = options.expectedRevision ?? document.revision;
    return document.transact('Draw from table', (tx)=>{
        for (const [i, row] of rows.entries()){
            signal?.throwIfAborted();
            const recipe = recipes.get(String(row.kind));
            if (!recipe) fail(`Row ${i + 1} has unknown recipe ${row.kind}`);
            try {
                const result = recipe(tx, row);
                if (result && typeof result.then === 'function') {
                    void Promise.resolve(result).catch(()=>{});
                    fail('Recipes must be synchronous');
                }
            } catch (error) {
                fail(`Row ${i + 1} (${row.kind}) failed. ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        signal?.throwIfAborted();
        return rows.length;
    }, {
        expectedRevision
    });
}
