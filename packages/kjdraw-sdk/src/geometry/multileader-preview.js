// Generated from multileader-preview.ts by scripts/build-typescript.mjs. Do not edit directly.
import { layoutCanvasMText } from './canvas-mtext.js';
const invalid = ()=>{
    throw new Error('Unsupported MULTILEADER preview');
};
const numberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
function numeric(input) {
    const value = Number(input.value);
    if (!numberPattern.test(input.value.trim()) || !Number.isFinite(value)) invalid();
    return value;
}
function fields(tags) {
    const read = (code, fallback)=>{
        const values = tags.filter((t)=>t.code === code);
        if (values.length === 0 && fallback !== undefined) return fallback;
        if (values.length !== 1) invalid();
        return numeric(values[0]);
    };
    const point = (code)=>[
            read(code),
            read(code + 10),
            read(code + 20, 0)
        ];
    return {
        read,
        point
    };
}
function parse(entity, tags) {
    if (tags.length > 32768 || tags.some((t)=>!t || !Number.isInteger(t.code) || typeof t.value !== 'string')) invalid();
    let cursor = tags.findIndex((t)=>t.code === 300);
    function consume(code, value) {
        const t = tags[cursor++];
        if (t?.code !== code || t.value !== value) invalid();
    }
    function until(...end) {
        const start = cursor;
        while(cursor < tags.length && !end.includes(tags[cursor].code))cursor++;
        if (cursor === tags.length) invalid();
        return tags.slice(start, cursor);
    }
    consume(300, 'CONTEXT_DATA{');
    const context = until(302, 301);
    const { read, point } = fields(context);
    if (read(290) !== 1 || read(296, 0) !== 0 || read(292, 0) !== 0 || read(173, 0) !== 0 || read(297, 0) !== 0 || ![
        1,
        5,
        6
    ].includes(read(172, 1))) invalid();
    if (read(11, 0) !== 0 || read(21, 0) !== 0 || read(31, 1) !== 1 || read(33, 0) !== 0) invalid();
    if (read(131, 0) !== 0 || read(132, 0) !== 0 || read(111, 1) * read(122, 1) - read(121, 0) * read(112, 0) <= 0) invalid();
    const contents = context.filter((t)=>t.code === 304);
    if (contents.length !== 1 || !contents[0].value.trim() || contents[0].value.includes('%<')) invalid();
    const position = point(12), height = read(41), size = read(140, 0), gap = read(145, 0), scale = read(40, 1);
    const width = read(43, 0) * scale, attachmentPoint = read(171, 1);
    const dx = read(13, 1), dy = read(23, 0);
    if (!Math.hypot(dx, dy) || !(height > 0 && scale > 0) || size < 0 || gap < 0 || width < 0 || !Number.isFinite(width)) invalid();
    const rotation = context.some((t)=>t.code === 13) ? Math.atan2(dy, dx) : read(42, 0);
    const label = {
        text: contents[0].value,
        position,
        height,
        rotation,
        attachmentPoint,
        lineSpacingFactor: read(45, 1),
        ...width ? {
            width
        } : {}
    };
    const layout = layoutCanvasMText(label);
    if (!layout.lines.some((line)=>line.runs.length)) invalid();
    const end = tags.findIndex((t, i)=>i >= cursor && t.code === 301);
    if (end < 0 || tags.slice(end + 1).some((t)=>[
            300,
            301,
            302,
            303,
            304,
            305,
            345
        ].includes(t.code))) invalid();
    const common = tags.slice(end + 1);
    const outside = fields(common).read;
    if (outside(170, 1) !== 1 || outside(292, 0) !== 0) invalid();
    const custom = common.filter((t)=>t.code === 342 && t.value !== '0');
    if (custom.length && (custom.length !== 1 || entity.payload.dxfMLeaderNoArrow !== true)) invalid();
    const parts = [];
    const add = (type, payload)=>{
        if (parts.length >= 4096) invalid();
        parts.push({
            ...entity,
            type,
            payload: {
                ...entity.payload,
                ...payload
            }
        });
    };
    let leaders = 0;
    while(tags[cursor]?.code === 302){
        consume(302, 'LEADER{');
        leaders++;
        const data = until(304, 303);
        const leader = fields(data), elbow = leader.point(10), dog = leader.read(40, 0);
        if (data.some((t)=>t.code === 12 || t.code === 13) || leader.read(290, 1) !== 1 || dog < 0 || elbow[2] !== position[2]) invalid();
        const direction = leader.read(291, 1) ? leader.point(11) : [
            1,
            0,
            0
        ];
        const length = Math.hypot(direction[0], direction[1]);
        if (!length || direction[2] !== 0) invalid();
        const joint = [
            elbow[0] + direction[0] / length * dog,
            elbow[1] + direction[1] / length * dog,
            elbow[2]
        ];
        let lines = 0;
        while(tags[cursor]?.code === 304){
            consume(304, 'LEADER_LINE{');
            const line = until(305);
            consume(305, '}');
            const vertices = [];
            for(let i = 0; i < line.length; i++){
                const tag = line[i];
                if ([
                    91,
                    92
                ].includes(tag.code)) continue;
                if (tag.code !== 10 || line[i + 1]?.code !== 20) invalid();
                const x = numeric(tag), y = numeric(line[++i]), z = line[i + 1]?.code === 30 ? numeric(line[++i]) : 0;
                if (z !== position[2]) invalid();
                vertices.push([
                    x,
                    y,
                    z
                ]);
            }
            if (!vertices.length) invalid();
            if (outside(291, 1) && dog) vertices.push(elbow);
            vertices.push(joint);
            const tip = vertices[0], u = vertices[1][0] - tip[0], v = vertices[1][1] - tip[1], len = Math.hypot(u, v);
            if (!(len > 0 && Number.isFinite(len))) invalid();
            if (!custom.length && size > 0 && len > 2 * size) {
                const ax = u * size / len, ay = v * size / len;
                add('TRACE', {
                    vertices: [
                        tip,
                        [
                            tip[0] + ax - ay * 0.16,
                            tip[1] + ay + ax * 0.16,
                            tip[2]
                        ],
                        [
                            tip[0] + ax + ay * 0.16,
                            tip[1] + ay - ax * 0.16,
                            tip[2]
                        ]
                    ]
                });
            }
            for(let i = 1; i < vertices.length; i++)add('LINE', {
                start: vertices[i - 1],
                end: vertices[i]
            });
            lines++;
        }
        if (!lines || fields(until(303)).read(271, 0) !== 0) invalid();
        consume(303, '}');
        const tx = Math.cos(rotation), ty = Math.sin(rotation);
        const side = (joint[0] - position[0]) * tx + (joint[1] - position[1]) * ty <= 0 ? 1 : -1;
        if ([
            5,
            6,
            8
        ].includes(outside(side === 1 ? 173 : 95, 0))) {
            const span = side * (layout.width + gap);
            add('LINE', {
                start: joint,
                end: [
                    joint[0] + tx * span,
                    joint[1] + ty * span,
                    position[2]
                ]
            });
        }
    }
    if (!leaders || until(301).some((t)=>![
            272,
            273
        ].includes(t.code))) invalid();
    consume(301, '}');
    add('MTEXT', label);
    return parts;
}
export function multiLeaderPreview(entity) {
    if (entity.type !== 'PROXY_ENTITY' || entity.payload.originalType !== 'MULTILEADER' || entity.payload.importError || !Array.isArray(entity.payload.rawTags)) return null;
    try {
        return parse(entity, entity.payload.rawTags);
    } catch  {
        return null;
    }
}
