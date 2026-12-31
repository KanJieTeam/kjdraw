// Generated from format-tools-hpgl.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJDocument } from './document.js';
import { KJValidationError } from './errors.js';
function fail(reason) {
    throw new KJValidationError('HPGL/2: ' + reason);
}
export async function readHPGL(input) {
    if ((typeof input === 'string' ? input.length : input.byteLength) > 16 * 1024 ** 2) fail('input exceeds 16 MiB');
    let text = typeof input === 'string' ? input : new TextDecoder('windows-1252').decode(input);
    const enter = /\x1b%[-+]?\d+B/i.exec(text);
    if (enter) text = text.slice(enter.index + enter[0].length).split(/\x1b%[-+]?\d+A/i, 1)[0];
    const document = KJDocument.create({
        units: 'millimeter'
    }), warnings = new Set();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const extend = ([x, y])=>{
        if (!(Math.max(Math.abs(x), Math.abs(y)) < 1e9)) fail('coordinate outside limits');
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    };
    await document.transact('Import HPGL/2', (tx)=>{
        const base = document.toJSON().objects[document.snapshot().tables.layers.currentId].payload;
        const layers = new Map();
        let pen = 1, down = false, relative = false, position = [
            0,
            0
        ], terminator = '\x03', height = 3.5, angle = 0;
        let sx = 1 / 40, sy = 1 / 40, ox = 0, oy = 0, ip = [
            0,
            0,
            10160,
            7840
        ];
        let cursor = 0, count = 0, vertices = 0;
        const layer = ()=>{
            if (!layers.has(pen)) layers.set(pen, tx.upsertTableRecord('layers', {
                name: 'Pen-' + pen,
                payload: {
                    ...base,
                    color: pen === 1 ? 7 : Math.max(1, pen % 256),
                    visible: true,
                    plottable: true
                }
            }).id);
            return layers.get(pen);
        };
        const point = (x, y, delta = false)=>[
                x * sx + (delta ? position[0] : ox),
                y * sy + (delta ? position[1] : oy)
            ];
        const path = (points, closed = false)=>{
            if (!pen || points.length < 2) return;
            if ((vertices += points.length) > 500000) fail('too many plot vertices');
            points.forEach(extend);
            tx.createEntity('LWPOLYLINE', {
                layerId: layer(),
                vertices: points,
                closed
            });
            count++;
        };
        while(cursor < text.length){
            if (count > 100000) fail('too many entities');
            if (/[\s;\0]/.test(text[cursor])) {
                cursor++;
                continue;
            }
            const op = text.slice(cursor, cursor + 2).toUpperCase();
            if (!/^[A-Z]{2}$/.test(op)) fail('bad instruction at ' + cursor);
            cursor += 2;
            if (op === 'LB') {
                const end = text.indexOf(terminator, cursor);
                if (end < 0) fail('unterminated label');
                const label = text.slice(cursor, end);
                cursor = end + 1;
                if (/[\r\n\0]/.test(label)) fail('multiline label unsupported');
                const width = height * label.length * 0.65;
                if (label && pen) {
                    tx.createEntity('TEXT', {
                        layerId: layer(),
                        position,
                        text: label,
                        height,
                        rotation: angle
                    });
                    extend(position);
                    extend([
                        position[0] + width,
                        position[1] + height
                    ]);
                    count++;
                }
                position = [
                    position[0] + width * Math.cos(angle),
                    position[1] + width * Math.sin(angle)
                ];
                continue;
            }
            const start = cursor;
            if ([
                'DT',
                'PE',
                'CO'
            ].includes(op)) {
                while(cursor < text.length && text[cursor] !== ';')cursor++;
            } else {
                while(cursor < text.length && !/[A-Za-z;]/.test(text[cursor]))cursor++;
            }
            const body = text.slice(start, cursor).trim();
            if (op === 'DT') {
                terminator = body[0] ?? '\x03';
                continue;
            }
            if (op === 'CO') continue;
            if (op === 'PE') {
                warnings.add(op);
                continue;
            }
            if (body.length > 2_000_000) fail('command too large');
            const n = (body.match(/[+-]?(?:\d+(?:\.\d*)?|\.\d+)/g) ?? []).map(Number);
            if (n.some((v)=>!Number.isFinite(v)) || /[^+.,\s\d-]/.test(body)) fail('invalid parameters for ' + op);
            const expect = (...values)=>{
                if (!values.includes(n.length)) fail('bad ' + op + ' parameter count');
            };
            if (op === 'IN' || op === 'DF') {
                down = relative = false;
                pen = 1;
                angle = ox = oy = 0;
                sx = sy = 1 / 40;
                terminator = '\x03';
                height = 3.5;
                if (op === 'IN') {
                    position = [
                        0,
                        0
                    ];
                    ip = [
                        0,
                        0,
                        10160,
                        7840
                    ];
                }
            } else if (op === 'SP') {
                expect(0, 1);
                pen = n[0] ?? 0;
                if (!Number.isInteger(pen) || pen < 0 || pen > 255) fail('invalid pen');
            } else if (op === 'IP') {
                expect(0, 4);
                ip = n.length ? n : [
                    0,
                    0,
                    10160,
                    7840
                ];
            } else if (op === 'SC') {
                expect(0, 4, 5);
                if (!n.length) {
                    sx = sy = 1 / 40;
                    ox = oy = 0;
                    continue;
                }
                if (n[4] || n[1] === n[0] || n[3] === n[2]) fail('unsupported scaling');
                sx = (ip[2] - ip[0]) / (n[1] - n[0]) / 40;
                sy = (ip[3] - ip[1]) / (n[3] - n[2]) / 40;
                ox = ip[0] / 40 - n[0] * sx;
                oy = ip[1] / 40 - n[2] * sy;
            } else if ([
                'PA',
                'PR',
                'PU',
                'PD'
            ].includes(op)) {
                if (n.length % 2) fail('unpaired coordinates');
                if (op === 'PA' || op === 'PR') relative = op === 'PR';
                else down = op === 'PD';
                const points = [
                    position
                ];
                for(let i = 0; i < n.length; i += 2){
                    position = point(n[i], n[i + 1], relative);
                    points.push(position);
                }
                if (down) path(points);
            } else if (op === 'EA' || op === 'ER' || op === 'RA' || op === 'RR') {
                expect(2);
                const [x, y] = point(n[0], n[1], op[1] === 'R');
                path([
                    position,
                    [
                        x,
                        position[1]
                    ],
                    [
                        x,
                        y
                    ],
                    [
                        position[0],
                        y
                    ]
                ], true);
                if (op[0] === 'R') warnings.add(op + ' (outline)');
            } else if (op === 'CI') {
                expect(1, 2);
                const rx = Math.abs(sx * n[0]), ry = Math.abs(sy * n[0]);
                if (pen) {
                    if (rx === ry) {
                        tx.createEntity('CIRCLE', {
                            layerId: layer(),
                            center: position,
                            radius: rx
                        });
                        count++;
                        extend([
                            position[0] - rx,
                            position[1] - ry
                        ]);
                        extend([
                            position[0] + rx,
                            position[1] + ry
                        ]);
                    } else path(Array.from({
                        length: 90
                    }, (_, i)=>[
                            position[0] + rx * Math.cos(i * Math.PI / 45),
                            position[1] + ry * Math.sin(i * Math.PI / 45)
                        ]), true);
                }
            } else if (op === 'AA' || op === 'AR') {
                expect(3, 4);
                const [x, y] = point(n[0], n[1], op === 'AR'), u = (position[0] - x) / sx, v = (position[1] - y) / sy;
                const steps = Math.max(1, Math.ceil(Math.abs(n[2]) / Math.min(5, Math.max(0.5, n[3] ?? 5))));
                if (steps > 4096) fail('arc sweep exceeds limits');
                const points = [
                    position
                ];
                for(let i = 1; i <= steps; i++){
                    const a = i / steps * n[2] * Math.PI / 180;
                    points.push([
                        x + sx * (u * Math.cos(a) - v * Math.sin(a)),
                        y + sy * (u * Math.sin(a) + v * Math.cos(a))
                    ]);
                }
                if (down) path(points);
                position = points.at(-1);
            } else if (op === 'SI') {
                expect(0, 2);
                height = n.length ? n[1] * 10 : 3.5;
            } else if (op === 'DI') {
                expect(0, 2);
                angle = n.length ? Math.atan2(n[1], n[0]) : 0;
            } else if (op !== 'PG') warnings.add(op);
        }
        if (!count) fail('no supported graphics');
        const paperWidth = maxX - minX + 10, paperHeight = maxY - minY + 10;
        tx.updateObject(document.spaces.activeLayoutId, {
            payload: {
                dxfPlotSettings: {
                    paperWidth,
                    paperHeight,
                    windowMinX: minX - 5,
                    windowMinY: minY - 5,
                    windowMaxX: maxX + 5,
                    windowMaxY: maxY + 5,
                    scaleNumerator: 1,
                    scaleDenominator: 1,
                    paperUnits: 1,
                    plotType: 4
                }
            }
        });
    });
    return {
        document,
        warnings: [
            ...warnings
        ]
    };
}
