// Generated from plan-tools-topology.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
import { createCommandEditScope } from './edit-policy.js';
import { computeAlgebraicNetwork, computeAlgebraicNetworkRegion } from './planar-contours.js';
import { quadraticRounder } from './geometry/dyadic-ratio.js';
import { bulgedArea } from './geometry/bulged-area.js';
import { deepFreeze } from './utils.js';
function fail(message) {
    throw new KJValidationError(message);
}
const dist = (a, b)=>Math.hypot(a[0] - b[0], a[1] - b[1]);
const midpoint = (a, b)=>[
        a[0] + (b[0] - a[0]) / 2,
        a[1] + (b[1] - a[1]) / 2
    ];
const z = (p)=>[
        ...p,
        0
    ];
const area = (p)=>bulgedArea(p, p.map(()=>0));
const coord = (p)=>{
    if (!Array.isArray(p) || p.length < 2 || !p.every(Number.isFinite) || (p[2] ?? 0) !== 0) fail('Expected finite XY coordinates');
    return [
        p[0],
        p[1]
    ];
};
function tolerance(s) {
    const n = s.tolerance ?? 0.1;
    if (!Number.isFinite(n) || n < 0) fail('Expected nonnegative tolerance');
    return n;
}
function project(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
    if (!len) fail('Collapsed edge');
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
    return t === 0 ? a : t === 1 ? b : [
        a[0] + t * dx,
        a[1] + t * dy
    ];
}
function inside(p, points) {
    let odd = false;
    for(let i = 0; i < points.length; i++){
        const a = points[i], b = points[(i + 1) % points.length];
        if (dist(project(p, a, b), p) === 0) return false;
        if (a[1] > p[1] !== b[1] > p[1] && p[0] - a[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1])) odd = !odd;
    }
    return odd;
}
function polyline(e) {
    if (Number(e.payload.elevation ?? 0) !== 0) fail('Expected XY geometry: ' + e.id);
    const p = e.payload.vertices.map((v)=>{
        if (v.bulge) fail('Select a layer with straight polylines: ' + e.id);
        return coord(v.point);
    });
    if (e.payload.closed && dist(p[0], p.at(-1)) === 0) p.pop();
    return p;
}
const isPoly = (e)=>e.type === 'LWPOLYLINE' || e.type === 'POLYLINE';
const selected = (rows, layer)=>rows.filter((e)=>!layer || e.payload.layerId === layer);
const faces = (rows, layer)=>selected(rows, layer).filter((e)=>isPoly(e) && e.payload.closed).map((e)=>({
            id: e.id,
            points: polyline(e)
        }));
const segments = ({ id, points }, closed = true)=>points.slice(0, closed ? points.length : -1).map((a, i)=>({
            id,
            a,
            b: points[(i + 1) % points.length]
        }));
const curves = (edges)=>edges.map((s)=>({
            start: z(s.a),
            end: z(s.b),
            bulge: 0
        }));
function coords(g) {
    const keys = new Set();
    return g.points.map((p)=>{
        const round = quadraticRounder(BigInt(p.r), BigInt(p.w));
        const q = [
            round(BigInt(p.x), BigInt(p.u), g.exponent),
            round(BigInt(p.y), BigInt(p.v), g.exponent)
        ];
        if (!q.every(Number.isFinite) || keys.has(q.join())) fail('Indistinguishable network vertices');
        keys.add(q.join());
        return q;
    });
}
function ring(g, points, walk) {
    return walk.map((h)=>points[h & 1 ? g.edges[h >> 1].to : g.edges[h >> 1].from]);
}
async function network(rows, scope, picks = []) {
    const segs = selected(rows, scope.layerId).flatMap((e)=>{
        if (e.type === 'LINE') return [
            {
                id: e.id,
                a: coord(e.payload.start),
                b: coord(e.payload.end)
            }
        ];
        return isPoly(e) ? segments({
            id: e.id,
            points: polyline(e)
        }, !!e.payload.closed) : [];
    });
    if (!segs.length) fail('Select lines or straight polylines');
    const snapped = picks.map((p)=>{
        let min = Infinity, hit, index = -1;
        for (const [i, s] of segs.entries()){
            const q = project(p, s.a, s.b), d = dist(p, q);
            if (d < min) {
                min = d;
                hit = q;
                index = i;
            }
        }
        if (!hit || min > tolerance(scope)) fail('Pick a point on the network within tolerance');
        const s = segs[index];
        if (dist(hit, s.a) && dist(hit, s.b)) {
            segs.push({
                ...s,
                a: hit
            });
            s.b = hit;
        }
        return hit;
    });
    const g = await computeAlgebraicNetwork(curves(segs), scope.backend), points = coords(g);
    const adj = points.map(()=>new Map());
    for (const { from, to, uses } of g.edges){
        const ids = [
            ...new Set(uses.map((u)=>segs[u.source].id))
        ];
        adj[from].set(to, ids);
        adj[to].set(from, ids);
    }
    return {
        points,
        adj,
        segs,
        snapped: snapped.map((q)=>points.findIndex((p)=>dist(p, q) === 0))
    };
}
export async function inspectPlanNetwork(rows, scope = {}) {
    const limit = tolerance(scope), issues = [];
    const { points, adj, segs } = await network(rows, scope);
    for (const [i, links] of adj.entries()){
        const location = points[i], ids = [
            ...new Set([
                ...links.values()
            ].flat())
        ];
        const [a, b] = [
            ...links.keys()
        ];
        if (links.size === 2) {
            const x = points[a], y = points[b];
            if (dist(location, project(location, x, y)) <= 1e-9) issues.push({
                kind: 'pseudo',
                location,
                ids
            });
        }
        if (links.size !== 1) continue;
        const len = dist(location, points[a]);
        if (adj[a].size >= 3 && len <= limit) {
            issues.push({
                kind: 'overshoot',
                location,
                ids,
                distance: len
            });
            continue;
        }
        let nearest = Infinity, other = '';
        for (const s of segs){
            if (ids.includes(s.id)) continue;
            const d = dist(location, project(location, s.a, s.b));
            if (d < nearest) {
                nearest = d;
                other = s.id;
            }
        }
        issues.push(nearest <= limit ? {
            kind: 'undershoot',
            location,
            ids: [
                ...ids,
                other
            ],
            distance: nearest
        } : {
            kind: 'dangle',
            location,
            ids
        });
    }
    return issues;
}
async function validateRing(p, scope) {
    if (p.length < 3 || !area(p)) fail('Expected a non-degenerate simple polygon');
    const g = await computeAlgebraicNetwork(curves(segments({
        points: p,
        id: ''
    })), scope.backend);
    if (g.edges.length !== p.length || g.points.length !== p.length || g.faces.length !== 2 || g.edges.some((e)=>e.uses.length !== 1)) fail('Polygon crosses itself or has repeated edges');
}
async function clipped(points, blockers, scope) {
    await validateRing(points, scope);
    const operand = (list)=>({
            fillRule: 'nonzero',
            curves: curves(list.flatMap((f)=>segments(area(f.points) > 0 ? f : {
                    ...f,
                    points: [
                        ...f.points
                    ].reverse()
                })))
        });
    if (!blockers.length) return [
        {
            points,
            closed: true,
            holes: []
        }
    ];
    const { network: g, loops } = await computeAlgebraicNetworkRegion({
        operation: 'difference',
        operands: [
            operand([
                {
                    points,
                    id: 'new'
                }
            ]),
            operand(blockers)
        ]
    }, scope.backend);
    const xy = coords(g), rings = loops.map((walk)=>ring(g, xy, walk));
    const out = rings.filter((p)=>area(p) > 0).map((p)=>({
            points: p,
            closed: true,
            holes: []
        }));
    for (const p of rings){
        await validateRing(p, scope);
        if (area(p) > 0) continue;
        const shell = out.filter((f)=>inside(p[0], f.points)).sort((a, b)=>area(a.points) - area(b.points))[0];
        if (!shell) fail('Cannot represent touching holes');
        shell.holes.push(p);
    }
    return out;
}
const previews = new WeakMap();
export async function previewPlanEdit(doc, request, scope = {}) {
    const edit = structuredClone(request);
    const result = {
        documentId: doc.id,
        revision: doc.revision,
        edit,
        update: [],
        create: [],
        issues: [],
        routes: []
    };
    const rows = doc.listEntities({
        ownerId: doc.modelSpaceId
    });
    if (edit.kind === 'trace') {
        result.routes = await tracePlanPaths(rows, edit.start, edit.end, scope);
        const route = result.routes[edit.candidate ?? 0] ?? fail('Unknown route');
        result.create.push({
            points: route.points,
            closed: false,
            holes: []
        });
    } else if (edit.kind === 'avoid') {
        result.create = await clipped(edit.points.map(coord), faces(rows, scope.layerId), scope);
    } else if (edit.kind === 'moveEdge') {
        const list = faces(rows, scope.layerId);
        const source = list.find((f)=>f.id === edit.id) ?? fail('Select a closed polyline');
        const edge = segments(source)[edit.edge] ?? fail('Select a valid edge index');
        const { a, b } = edge, delta = coord(edit.delta);
        if (!delta[0] && !delta[1]) fail('Expected a nonzero displacement');
        const shared = list.filter((f)=>segments(f).some((s)=>!dist(s.a, a) && !dist(s.b, b) || !dist(s.b, a) && !dist(s.a, b)));
        if (shared.length !== 2) fail('Expected exactly two coincident edges with matching endpoints');
        const moved = [];
        for (const f of list){
            if (!f.points.some((p)=>!dist(p, a) || !dist(p, b))) {
                moved.push(f);
                continue;
            }
            const points = f.points.map((p)=>!dist(p, a) || !dist(p, b) ? [
                    p[0] + delta[0],
                    p[1] + delta[1]
                ] : p);
            if (area(points) * area(f.points) <= 0) fail('The move would invert or collapse a face');
            await validateRing(points, scope);
            const next = {
                id: f.id,
                points
            };
            result.update.push(next);
            moved.push(next);
        }
        result.issues = (await coverage(moved, scope)).filter((i)=>result.update.some((f)=>i.ids.includes(f.id)));
    } else fail('Unknown plan operation');
    deepFreeze(result);
    previews.set(result, doc);
    return result;
}
export async function applyPlanEdit(doc, preview, canApply) {
    if (previews.get(preview) !== doc || preview.documentId !== doc.id) fail('Expected a live preview from this drawing');
    if (!preview.create.length && !preview.update.length) fail('No remaining geometry');
    if (preview.issues.some((i)=>i.kind === 'overlap')) fail('Resolve face overlaps before applying');
    return doc.transact('Plan geometry', (transaction)=>{
        if (canApply && canApply() !== true) fail('The plan preview is no longer editable');
        const { transaction: tx } = createCommandEditScope(transaction, 'PLANTOOLS');
        const ids = [];
        for (const { id, points } of preview.update){
            const vertices = tx.getObject(id).payload.vertices;
            tx.updateObject(id, {
                payload: {
                    vertices: vertices.map((v, i)=>({
                            ...v,
                            point: z(points[i % points.length])
                        }))
                }
            });
            ids.push(id);
        }
        for (const { points, closed, holes } of preview.create){
            const layerId = preview.edit.kind === 'moveEdge' ? undefined : preview.edit.targetLayerId;
            const layer = layerId ? {
                layerId
            } : {};
            const row = holes.length ? tx.createEntity('HATCH', {
                ...layer,
                solid: true,
                patternName: 'SOLID',
                associative: false,
                boundaryLoops: [
                    points,
                    ...holes
                ].map((p, i)=>({
                        closed: true,
                        external: !i,
                        vertices: p.map((q)=>({
                                point: z(q),
                                bulge: 0
                            }))
                    }))
            }) : tx.createEntity('LWPOLYLINE', {
                ...layer,
                closed,
                vertices: points.map(z)
            });
            ids.push(row.id);
        }
        return ids;
    }, {
        expectedRevision: preview.revision,
        source: 'command:PLANTOOLS'
    });
}
export async function tracePlanPaths(rows, start, end, scope = {}) {
    const { points, adj, snapped } = await network(rows, scope, [
        coord(start),
        coord(end)
    ]);
    const first = snapped[0], last = snapped[1];
    if (first < 0 || last < 0 || first === last) fail('Expected distinct network picks');
    function shortest(seed, excluded) {
        const origin = seed.at(-1), blocked = new Set(seed.slice(0, -1));
        const queue = new Set([
            origin
        ]), cost = new Map([
            [
                origin,
                0
            ]
        ]), prev = new Map();
        while(queue.size){
            let best = Infinity, u = -1;
            for (const v of queue)if (cost.get(v) < best) {
                u = v;
                best = cost.get(v);
            }
            if (u === last) {
                const tail = [];
                while(u !== origin){
                    tail.push(u);
                    u = prev.get(u);
                }
                return [
                    ...seed,
                    ...tail.reverse()
                ];
            }
            queue.delete(u);
            for (const v of adj[u].keys()){
                if (blocked.has(v) || u === origin && v === excluded) continue;
                const d = best + dist(points[u], points[v]);
                if (d < (cost.get(v) ?? Infinity)) {
                    prev.set(v, u);
                    cost.set(v, d);
                    queue.add(v);
                }
            }
        }
        return undefined;
    }
    const path = shortest([
        first
    ], -1) ?? fail('No connected path');
    const routes = [
        path
    ];
    for(let i = 0; i < path.length - 1 && routes.length < 12; i++){
        if (adj[path[i]].size < (i ? 3 : 2)) continue;
        const alt = shortest(path.slice(0, i + 1), path[i + 1]);
        if (alt) routes.push(alt);
    }
    return routes.map((p)=>({
            points: p.map((i)=>points[i]),
            branches: p.filter((i)=>adj[i].size >= 3).map((i)=>points[i]),
            length: p.slice(1).reduce((n, v, i)=>n + dist(points[v], points[p[i]]), 0)
        })).sort((a, b)=>a.length - b.length);
}
async function coverage(input, scope) {
    const issues = [];
    if (!input.length) return issues;
    const segs = input.flatMap((f)=>segments(f));
    const g = await computeAlgebraicNetwork(curves(segs), scope.backend), points = coords(g);
    const left = new Int32Array(g.edges.length * 2);
    const edges = g.faces.map(()=>[]);
    for (const [i, f] of g.faces.entries())for (const k of f.shell === null ? f.holes : [
        f.shell,
        ...f.holes
    ])for (const h of g.walks[k]){
        left[h] = i;
        edges[i].push(h);
    }
    const owners = new Map([
        [
            0,
            new Set()
        ]
    ]);
    for (const [i, ids] of owners)for (const h of edges[i]){
        const j = left[h ^ 1];
        if (owners.has(j)) continue;
        const next = new Set(ids);
        for (const u of g.edges[h >> 1].uses){
            const id = segs[u.source].id;
            if (next.has(id)) next.delete(id);
            else next.add(id);
        }
        owners.set(j, next);
    }
    const overlaps = new Set();
    for (const [i, ids] of owners){
        if (!i || ids.size === 1) continue;
        const face = g.faces[i], walk = g.walks[face.shell], p = ring(g, points, walk);
        const net = area(p) + face.holes.reduce((n, k)=>n + area(ring(g, points, g.walks[k])), 0);
        const location = midpoint(p[0], p[1]);
        const involved = [
            ...new Set(edges[i].flatMap((h)=>g.edges[h >> 1].uses.map((u)=>segs[u.source].id)))
        ];
        if (ids.size > 1) {
            issues.push({
                kind: 'overlap',
                ids: [
                    ...ids
                ],
                location,
                area: net
            });
            for (const a of ids)for (const b of ids)overlaps.add(JSON.stringify([
                a,
                b
            ]));
        } else if (involved.length >= 2) issues.push({
            kind: 'gap',
            ids: involved,
            location,
            area: net
        });
    }
    const limit = tolerance(scope);
    if (!limit) return issues;
    const exterior = edges[0].map((h)=>{
        const edge = g.edges[h >> 1];
        return {
            a: points[h & 1 ? edge.to : edge.from],
            b: points[h & 1 ? edge.from : edge.to],
            id: segs[edge.uses[0].source].id
        };
    }).sort((s, t)=>Math.min(s.a[0], s.b[0]) - Math.min(t.a[0], t.b[0]));
    const reported = new Set();
    for (const [i, s] of exterior.entries())for(let j = i + 1; j < exterior.length; j++){
        const t = exterior[j];
        if (Math.min(t.a[0], t.b[0]) > Math.max(s.a[0], s.b[0]) + limit) break;
        const key = JSON.stringify([
            s.id,
            t.id
        ]);
        if (s.id === t.id || overlaps.has(key) || reported.has(key)) continue;
        const len = dist(s.a, s.b), u = (s.b[0] - s.a[0]) / len, v = (s.b[1] - s.a[1]) / len;
        const along = (q)=>(q[0] - s.a[0]) * u + (q[1] - s.a[1]) * v;
        const lo = Math.max(0, along(t.b)), hi = Math.min(len, along(t.a));
        if (hi <= lo || Math.abs((t.b[0] - t.a[0]) * v - (t.b[1] - t.a[1]) * u) > 0.05 * dist(t.a, t.b)) continue;
        const p = [
            s.a[0] + (lo + hi) * u / 2,
            s.a[1] + (lo + hi) * v / 2
        ], q = project(p, t.a, t.b);
        const gap = dist(p, q);
        if ((q[1] - p[1]) * u - (q[0] - p[0]) * v > 0 && gap <= limit) {
            issues.push({
                kind: 'gap',
                ids: [
                    s.id,
                    t.id
                ],
                location: midpoint(p, q),
                distance: gap
            });
            reported.add(key);
        }
    }
    return issues;
}
export async function inspectPlanFaces(rows, scope = {}) {
    return coverage(faces(rows, scope.layerId), scope);
}
export async function inspectPlanLayers(rows, scope) {
    if (!scope.layerId || !scope.otherLayerId || scope.layerId === scope.otherLayerId) fail('Select two distinct layers');
    const parcels = faces(rows, scope.layerId);
    const issues = [];
    if (scope.rule === 'exclusive') {
        const others = faces(rows, scope.otherLayerId);
        const report = await coverage([
            ...parcels,
            ...others
        ], {
            ...scope,
            tolerance: 0
        });
        return report.filter((i)=>i.kind === 'overlap' && i.ids.some((id)=>parcels.some((f)=>f.id === id)) && i.ids.some((id)=>others.some((f)=>f.id === id))).map((i)=>({
                ...i,
                kind: 'excluded'
            }));
    }
    const markers = selected(rows, scope.otherLayerId).filter((e)=>e.type === 'POINT');
    for (const f of parcels){
        const matches = markers.filter((e)=>inside(coord(e.payload.position), f.points));
        if (!matches.length || scope.rule === 'onePoint' && matches.length !== 1) issues.push({
            kind: 'pointCount',
            ids: [
                f.id,
                ...matches.map((e)=>e.id)
            ],
            location: f.points[0],
            count: matches.length
        });
    }
    return issues;
}
