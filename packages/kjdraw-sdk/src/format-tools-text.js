// Generated from format-tools-text.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
import { layoutCadMText, layoutCadText } from './geometry/text-layout.js';
import { measureShxText, shxTextPaths } from './format-tools-shx.js';
const size = 192;
function fail(reason) {
    throw new KJValidationError(reason);
}
function trace(ctx, text, height) {
    const metrics = ctx.measureText(text), cap = ctx.measureText('H').actualBoundingBoxAscent || size;
    const ox = 4 + Math.ceil(metrics.actualBoundingBoxLeft), oy = 4 + Math.ceil(metrics.actualBoundingBoxAscent);
    const w = ox + Math.ceil(metrics.actualBoundingBoxRight) + 4, h = oy + Math.ceil(metrics.actualBoundingBoxDescent) + 4;
    if (!(w > 0 && h > 0 && w * h <= 2_000_000)) fail('Unsupported font metrics');
    const font = ctx.font;
    ctx.canvas.width = w;
    ctx.canvas.height = h;
    ctx.font = font;
    ctx.fillText(text, ox, oy);
    const pixels = ctx.getImageData(0, 0, w, h).data, edges = new Map();
    const edge = (a, b)=>{
        const list = edges.get(a) ?? [];
        list.push(b);
        edges.set(a, list);
    };
    const inside = (x, y)=>pixels[(y * w + x) * 4 + 3] >= 128;
    for(let y = 1; y < h - 1; y++)for(let x = 1; x < w - 1; x++){
        if (!inside(x, y)) continue;
        const p = y * w + x;
        if (!inside(x, y - 1)) edge(p, p + 1);
        if (!inside(x + 1, y)) edge(p + 1, p + 1 + w);
        if (!inside(x, y + 1)) edge(p + 1 + w, p + w);
        if (!inside(x - 1, y)) edge(p + w, p);
    }
    const result = [];
    while(edges.size){
        const first = edges.keys().next().value;
        let p = first;
        const chain = [];
        do {
            chain.push([
                p % w,
                Math.floor(p / w)
            ]);
            const list = edges.get(p) ?? fail('Open font contour');
            const next = list.pop();
            if (!list.length) edges.delete(p);
            p = next;
        }while (p !== first)
        chain.push(chain[0]);
        const keep = new Set([
            0,
            chain.length - 1
        ]), ranges = [
            [
                0,
                chain.length - 1
            ]
        ];
        while(ranges.length){
            const [a, b] = ranges.pop(), [x, y] = chain[a], dx = chain[b][0] - x, dy = chain[b][1] - y;
            let error = 0.75, idx = -1;
            for(let i = a + 1; i < b; i++){
                const u = chain[i][0] - x, v = chain[i][1] - y, t = Math.min(1, Math.max(0, (u * dx + v * dy) / (dx * dx + dy * dy || 1)));
                const d = Math.hypot(u - t * dx, v - t * dy);
                if (d > error) {
                    error = d;
                    idx = i;
                }
            }
            if (idx > 0) {
                keep.add(idx);
                ranges.push([
                    a,
                    idx
                ], [
                    idx,
                    b
                ]);
            }
        }
        if (keep.size >= 4) result.push(chain.filter((_, i)=>keep.has(i)).map(([x, y])=>[
                (x - ox) * height / cap,
                (oy - y) * height / cap
            ]));
    }
    if (!result.length) fail('No visible font contours for ' + text);
    return result;
}
export function planTextConversion(doc, id, mode) {
    const entity = doc.getObject(id);
    if (!entity || entity.erased || ![
        'TEXT',
        'MTEXT'
    ].includes(entity.type)) fail('Select a TEXT or MTEXT entity');
    const p = entity.payload, style = doc.getObject(String(p.styleId ?? ''))?.payload ?? {};
    if (String(p.text).length > 4096) fail('Text exceeds 4096 characters');
    const ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d', {
        willReadFrequently: true
    }) : null;
    const measure = (text, height, family)=>{
        const shx = measureShxText(style, text, height);
        if (shx != null) return shx;
        if (ctx) {
            ctx.font = size + 'px ' + family;
            return height * ctx.measureText(text).width / (ctx.measureText('H').actualBoundingBoxAscent || size);
        }
        return height * [
            ...text
        ].reduce((n, c)=>n + (c.codePointAt(0) > 255 ? 1 : 0.6), 0);
    };
    const layout = entity.type === 'TEXT' ? layoutCadText(p, style, measure) : layoutCadMText(p, style, measure);
    const [a, b, c, d, x, y] = layout.matrix, z = Number(Array.isArray(p.position) ? p.position[2] ?? 0 : 0);
    const world = (u, v)=>[
            x + a * u + c * v,
            y + b * u + d * v,
            z
        ];
    const runs = 'lines' in layout ? layout.lines.flatMap((line)=>line.runs.map((r)=>({
                ...r,
                bottom: line.baseline
            }))) : [
        layout
    ];
    const parts = [], cache = new Map();
    const common = Object.fromEntries([
        'layerId',
        'color',
        'trueColor',
        'lineweight',
        'linetypeId',
        'linetypeName',
        'transparency'
    ].filter((k)=>p[k] != null).map((k)=>[
            k,
            p[k]
        ]));
    const segmenter = new Intl.Segmenter(undefined, {
        granularity: 'grapheme'
    });
    const sx = Math.hypot(a, b), sy = Math.abs(a * d - b * c) / sx;
    const flipped = Boolean(Number(p.generationFlags) & 2 || p.mirrored);
    let count = 0, verticesCount = 0;
    for (const run of runs){
        if (run.family !== layout.family) fail('Inline MTEXT font overrides require separate text objects');
        let left = run.left;
        for (const { segment: text } of segmenter.segment(run.text)){
            const origin = left;
            left += measure(text, layout.height, run.family);
            if (!text.trim()) continue;
            count++;
            if (mode === 'split') {
                parts.push({
                    type: 'TEXT',
                    payload: {
                        ...common,
                        text,
                        styleId: p.styleId,
                        position: world(origin, run.bottom),
                        height: layout.height * sy,
                        widthFactor: sx / sy,
                        rotation: Math.atan2(flipped ? -b : b, flipped ? -a : a),
                        generationFlags: p.generationFlags ?? 0,
                        mirrored: p.mirrored ?? false,
                        obliqueAngle: p.obliqueAngle ?? style.obliqueAngle ?? 0
                    }
                });
            } else {
                let paths = cache.get(text);
                if (!paths) {
                    const shape = shxTextPaths(style, text, layout.height);
                    if (!shape && /\.shx$/i.test(String(style.fontFile))) fail('Missing local SHX glyph: ' + text);
                    paths = shape?.paths ?? (ctx ? trace(ctx, text, layout.height) : fail('Load an SHX font or use a browser canvas'));
                    if (!paths.length) fail('Empty glyph: ' + text);
                    cache.set(text, paths);
                }
                for (const path of paths){
                    if ((verticesCount += path.length) > 500000) fail('Text exceeds 500000 vertices');
                    const vertices = path.map(([u, v])=>world(origin + u, run.bottom + v));
                    const closed = vertices.length > 3 && Math.hypot(vertices[0][0] - vertices.at(-1)[0], vertices[0][1] - vertices.at(-1)[1]) < 1e-10;
                    if (closed) vertices.pop();
                    parts.push({
                        type: 'LWPOLYLINE',
                        payload: {
                            ...common,
                            vertices,
                            closed,
                            elevation: z
                        }
                    });
                }
            }
        }
    }
    if (count < (mode === 'split' ? 2 : 1)) fail('Insufficient visible characters');
    return {
        ownerId: entity.ownerId,
        parts,
        count
    };
}
async function convert(doc, id, mode, keepOriginal) {
    const expectedRevision = doc.revision, plan = planTextConversion(doc, id, mode);
    return doc.transact(mode === 'split' ? 'Split text' : 'Vectorize text', (tx)=>{
        const layer = tx.getObject(String(tx.getObject(id)?.payload.layerId))?.payload;
        if (layer?.locked || layer?.frozen || layer?.visible === false) fail('Text layer is locked, hidden or frozen');
        const ids = plan.parts.map(({ type, payload })=>tx.createEntity(type, payload, {
                ownerId: plan.ownerId
            }).id);
        if (!keepOriginal) tx.eraseObject(id);
        return ids;
    }, {
        expectedRevision
    });
}
export function splitText(doc, id, options = {}) {
    return convert(doc, id, 'split', options.keepOriginal ?? false);
}
export function vectorizeText(doc, id, options = {}) {
    return convert(doc, id, 'vectorize', options.keepOriginal ?? true);
}
