// Generated from trace-preview.ts by scripts/build-typescript.mjs. Do not edit directly.
const numbers = new Set([
    10,
    11,
    12,
    13,
    20,
    21,
    22,
    23,
    30,
    31,
    32,
    33,
    39,
    210,
    220,
    230
]);
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const same = (a, b)=>a[0] === b[0] && a[1] === b[1];
function turn(a, b, c) {
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function crosses(a, b, c, d) {
    return Math.sign(turn(a, b, c)) !== Math.sign(turn(a, b, d)) && Math.sign(turn(c, d, a)) !== Math.sign(turn(c, d, b));
}
export function tracePreview(entity) {
    const p = entity.payload;
    if (entity.type !== 'PROXY_ENTITY' || p.originalType !== 'TRACE' || p.importError || !Array.isArray(p.rawTags)) return null;
    for (const normal of [
        p.normal,
        p.extrusionDirection
    ]){
        if (normal !== undefined && (!Array.isArray(normal) || normal.length !== 3 || normal[0] !== 0 || normal[1] !== 0 || normal[2] !== 1)) return null;
    }
    const values = new Map();
    for (const tag of p.rawTags){
        if (!tag || !Number.isInteger(tag.code) || typeof tag.value !== 'string') return null;
        if (!numbers.has(tag.code)) continue;
        if (values.has(tag.code) || !decimal.test(tag.value.trim())) return null;
        const n = Number(tag.value);
        if (!Number.isFinite(n)) return null;
        values.set(tag.code, n);
    }
    if ((values.get(39) ?? 0) !== 0 || (values.get(210) ?? 0) !== 0 || (values.get(220) ?? 0) !== 0 || (values.get(230) ?? 1) !== 1) return null;
    const vertices = [];
    for (const code of [
        10,
        11,
        13,
        12
    ]){
        const x = values.get(code), y = values.get(code + 10), z = values.get(code + 20) ?? 0;
        if (x === undefined || y === undefined || z !== (values.get(30) ?? 0)) return null;
        vertices.push([
            x,
            y,
            z
        ]);
    }
    const [a, b, c, d] = vertices;
    if (same(c, d)) vertices.pop();
    else if (crosses(a, b, c, d) || crosses(b, c, d, a)) return null;
    for(let i = 0; i < vertices.length; i++){
        const area = turn(vertices[i], vertices[(i + 1) % vertices.length], vertices[(i + 2) % vertices.length]);
        if (!Number.isFinite(area) || !area) return null;
    }
    return {
        ...entity,
        type: 'TRACE',
        payload: {
            ...p,
            vertices
        }
    };
}
