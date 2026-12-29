// Generated from network-overlay.ts by scripts/build-typescript.mjs. Do not edit directly.
import { slabCover } from './network-slab-cover.js';
import { groupReplicas } from './network-replicas.js';
import { KJValidationError } from '../errors.js';
import { dyadic } from './planar-certificate.js';
import { compare, radical } from './network-order.js';
import { arrangementSpanLimit, constructAuditedNetwork, constructSlabNetwork } from './algebraic-boundary.js';
function refuse(reason, code = 'unsupported_geometry') {
    throw new KJValidationError(reason, {
        status: 'refused',
        code,
        reason
    });
}
function check(ok, reason) {
    if (!ok) refuse('network overlay: ' + reason, 'validation_failed');
}
function value(p, axis) {
    return {
        a: BigInt(axis ? p.y : p.x),
        b: BigInt(axis ? p.v : p.u),
        r: BigInt(p.r),
        w: BigInt(p.w)
    };
}
function equal(p, q) {
    return compare(value(p, 0), value(q, 0)) === 0 && compare(value(p, 1), value(q, 1)) === 0;
}
function liftAt(exponent) {
    return (v)=>{
        const [m, p] = dyadic(v);
        check(p >= exponent, 'grid exponent');
        return m << BigInt(p - exponent);
    };
}
function schedule(curves, axis, cuts, box) {
    let exponent = 0;
    const include = (v)=>{
        exponent = Math.min(exponent, dyadic(v)[1]);
    };
    for (const c of curves){
        if ('center' in c) {
            c.center.forEach(include);
            include(c.radius);
        } else {
            c.start.forEach(include);
            c.end.forEach(include);
        }
    }
    const original = exponent;
    cuts.forEach(include);
    const lift = liftAt(exponent), levels = cuts.map(lift), other = axis === 0 ? 1 : 0;
    const starts = new Map(), last = new Int32Array(curves.length);
    const maxFence = 1e9;
    let span = 1;
    function index(x, upper) {
        let a = 0, b = levels.length;
        while(a < b){
            const m = Math.floor((a + b) / 2);
            if (levels[m] < x || upper && levels[m] === x) a = m + 1;
            else b = m;
        }
        return a;
    }
    for (const [i, c] of curves.entries()){
        const { low, high } = box(c, i, lift);
        const first = index(low[axis], false);
        last[i] = index(high[axis], true);
        if (!starts.has(first)) starts.set(first, []);
        starts.get(first).push(i);
        while(low[other] <= -lift(span) || high[other] >= lift(span)){
            if (span === maxFence) return undefined;
            span = Math.min(2 * span, maxFence);
        }
    }
    function* generate() {
        const active = new Set();
        for(let k = 0; k <= cuts.length; k++){
            for (const i of starts.get(k) ?? [])active.add(i);
            const ids = [
                ...active
            ].sort((a, b)=>a - b), input = ids.map((i)=>curves[i]);
            for (const i of ids)if (last[i] === k) active.delete(i);
            const fences = [];
            for (const low of [
                true,
                false
            ]){
                const cut = cuts[low ? k - 1 : k];
                if (cut === undefined) continue;
                fences.push({
                    source: input.length,
                    low,
                    cut
                });
                input.push({
                    start: axis === 0 ? [
                        cut,
                        -span,
                        0
                    ] : [
                        -span,
                        cut,
                        0
                    ],
                    end: axis === 0 ? [
                        cut,
                        span,
                        0
                    ] : [
                        span,
                        cut,
                        0
                    ],
                    bulge: 0
                });
            }
            const halves = new Map();
            if (axis === 1) for (const [i, c] of input.entries()){
                if (!('center' in c) || 'startAngle' in c) continue;
                const fence = fences.find((f)=>f.cut === c.center[1]);
                if (!fence) continue;
                const right = fence.low !== c.clockwise;
                input[i] = {
                    ...c,
                    startAngle: right ? 0 : Math.PI,
                    endAngle: right ? Math.PI : 0
                };
                halves.set(i, fence.low);
            }
            let count = input.length;
            for (const c of input)if ('center' in c && !('startAngle' in c)) count++;
            if (count > arrangementSpanLimit) {
                yield null;
                return;
            }
            yield {
                input,
                ids,
                fences,
                halves
            };
        }
    }
    return {
        exponent: original,
        slabs: generate()
    };
}
function signature(e, d, ids) {
    return e.uses.map((u)=>[
            ids ? ids[u.source] : u.source,
            u.half ?? '-',
            Number(u.reverse !== !!(d & 1))
        ].join('/')).join(',');
}
function matches(a, b) {
    return a.length === b.length && a.every((s, i)=>s === b[i]);
}
function suppress({ edges, next, left, faces }) {
    const renumber = new Int32Array(next.length).fill(-1);
    const origin = (d)=>d & 1 ? edges[d >> 1].to : edges[d >> 1].from;
    const ends = [], runs = [], records = [];
    let used = 0, count = 0;
    for(let i = 0; i < next.length; i++){
        if (renumber[i] !== -1 || origin(i) < 0) continue;
        const first = origin(i);
        let d = i;
        for(;;){
            check(renumber[d] === -1 && next[d] >= 0 && next[d ^ 1] >= 0, 'invalid continuation');
            renumber[d] = 2 * count;
            renumber[d ^ 1] = 2 * count + 1;
            used++;
            if (origin(d ^ 1) >= 0) break;
            const n = next[d];
            check(next[n ^ 1] === (d ^ 1) && signature(edges[d >> 1], d) === signature(edges[n >> 1], n) && faces.find(left[d]) === faces.find(left[n]) && faces.find(left[d ^ 1]) === faces.find(left[n ^ 1]), 'source or face changed across cut');
            d = n;
        }
        const last = origin(d ^ 1), edge = edges[i >> 1];
        const uses = i & 1 ? edge.uses.map((u)=>({
                ...u,
                reverse: !u.reverse
            })) : edge.uses;
        ends.push(first, last);
        runs.push(i, d);
        records.push(uses);
        count++;
    }
    check(used === edges.length, 'unanchored loop');
    const turns = new Int32Array(2 * count), regions = new Int32Array(2 * count);
    for(let k = 0; k < count; k++){
        const i = runs[2 * k], d = runs[2 * k + 1];
        turns[2 * k] = renumber[next[d]];
        turns[2 * k + 1] = renumber[next[i ^ 1]];
        regions[2 * k] = left[i];
        regions[2 * k + 1] = left[i ^ 1];
        edges[k] = {
            from: ends[2 * k],
            to: ends[2 * k + 1],
            uses: records[k]
        };
    }
    edges.length = count;
    next.length = left.length = 2 * count;
    for(let i = 0; i < next.length; i++){
        next[i] = turns[i];
        left[i] = regions[i];
    }
}
function exactNumber(m, e) {
    if (!m) return 0;
    const magnitude = m < 0n ? -m : m;
    const zeros = (magnitude & -magnitude).toString(2).length - 1;
    m >>= BigInt(zeros);
    e += zeros;
    if (e < -1074 || m <= -(1n << 53n) || m >= 1n << 53n) return undefined;
    const value = Number(m) * 2 ** e;
    if (!Number.isFinite(value)) return undefined;
    const [k, p] = dyadic(value);
    return k === m && p === e ? value : undefined;
}
function shorter(c, axis, lo, hi) {
    if ('center' in c || c.bulge !== 0 || c.start[axis] === c.end[axis]) return c;
    const forward = c.start[axis] < c.end[axis];
    const [a, b] = forward ? [
        c.start,
        c.end
    ] : [
        c.end,
        c.start
    ];
    const exponent = Math.min(0, ...[
        ...a,
        ...b,
        lo ?? 0,
        hi ?? 0
    ].map((v)=>dyadic(v)[1]));
    const lift = liftAt(exponent), x = lift(a[axis]), dx = lift(b[axis]) - x;
    function tail(cut, low) {
        const distance = lift(cut) - x;
        check(distance >= 0n && distance <= dx, 'tail projection');
        for(let i = 0; i < 52; i++){
            const p = i < 37 ? 16 + i : 52 - i;
            const n = 1n << BigInt(p);
            const k = low ? (distance * n - 1n) / dx : distance * n / dx + 1n;
            if (k <= 0n || k >= n) continue;
            const coordinate = (j)=>exactNumber((n - k) * lift(a[j]) + k * lift(b[j]), exponent - p);
            const u = coordinate(0), v = coordinate(1);
            if (u === undefined || v === undefined) continue;
            const result = [
                u,
                v,
                0
            ];
            check(low ? result[axis] < cut : result[axis] > cut, 'tail on wrong side');
            return result;
        }
        return undefined;
    }
    const start = lo !== undefined && a[axis] < lo ? tail(lo, true) ?? a : a;
    const end = hi !== undefined && b[axis] > hi ? tail(hi, false) ?? b : b;
    if (a === start && b === end) return c;
    return {
        start: forward ? start : end,
        end: forward ? end : start,
        bulge: 0
    };
}
async function solve(input, ids, axis, fences, options) {
    try {
        return await constructAuditedNetwork(input, options);
    } catch (e) {
        if (!(e instanceof KJValidationError)) throw e;
        const reason = e.details;
        if (reason?.code !== 'unsupported_geometry' || reason.reason !== 'subdivision budget') throw e;
        const lo = fences.find((f)=>f.low)?.cut, hi = fences.find((f)=>!f.low)?.cut;
        const retry = input.map((c, i)=>i < ids.length ? shorter(c, axis, lo, hi) : c);
        if (retry.every((c, i)=>c === input[i])) throw e;
        return constructAuditedNetwork(retry, options);
    }
}
function overlay(out, axis, exponent, weights, limit) {
    const { points, edges, next, left, faces, outside, angles, scalePoint } = out;
    const tips = new Map();
    let previous, occupied = false;
    function absorb(g, ids, halves, fences) {
        if (points.length + g.points.length >= 2 ** 31 || edges.length + g.edges.length >= 2 ** 30 || faces.parent.length + g.faces.length >= 2 ** 31) refuse('overlay index capacity');
        let remaining = limit;
        function charge(e) {
            for (const u of e.uses){
                remaining -= u.source < ids.length ? weights[ids[u.source]] : 1;
                if (remaining < 0) refuse('subdivision budget');
            }
        }
        const shift = g.exponent - exponent;
        const point = (i)=>scalePoint(g.points[i], shift);
        const origin = (d)=>d & 1 ? g.edges[d >> 1].to : g.edges[d >> 1].from;
        const clockwise = new Int32Array(2 * g.edges.length).fill(-1);
        const region = new Int32Array(clockwise.length).fill(-1);
        const label = (w, f)=>{
            const walk = g.walks[w];
            let prev = walk[walk.length - 1];
            for (const d of walk){
                clockwise[prev ^ 1] = d;
                region[d] = f;
                prev = d;
            }
        };
        for (const [i, f] of g.faces.entries()){
            if (f.shell !== null) label(f.shell, i);
            for (const w of f.holes)label(w, i);
        }
        const faceIds = new Int32Array(g.faces.length).fill(-1);
        faceIds[0] = outside;
        const owner = (d)=>{
            const f = region[d];
            check(f >= 0, 'missing owner');
            if (faceIds[f] === -1) faceIds[f] = faces.add();
            return faceIds[f];
        };
        const tags = new Map(), inside = new Set();
        const darts = new Int32Array(clockwise.length).fill(-1);
        const onFence = new Uint8Array(g.edges.length);
        const fenceEdges = new Map(fences.map((f)=>[
                f.source,
                []
            ]));
        for (const [i, e] of g.edges.entries())for (const use of e.uses){
            const fence = fenceEdges.get(use.source);
            if (fence) {
                onFence[i] = 1;
                fence.push(2 * i + Number(use.reverse));
            }
        }
        const pending = [];
        const segment = (a, b)=>{
            const rays = [];
            let d = clockwise[a];
            while(d !== b){
                check(d >= 0 && d !== a && rays.length < clockwise.length, 'broken fence rotation');
                rays.push(d);
                d = clockwise[d];
            }
            return rays;
        };
        for (const { low, source } of fences){
            const poles = new Set();
            const lift = liftAt(g.exponent);
            const order = fenceEdges.get(source);
            const byStart = new Map(order.map((d)=>[
                    origin(d),
                    d
                ]));
            const ends = new Set(order.map((d)=>origin(d ^ 1)));
            const start = order.find((d)=>!ends.has(origin(d)));
            check(start !== undefined && byStart.size === order.length && ends.size === order.length, 'broken fence');
            const prior = previous;
            const boundary = {
                ports: [],
                regions: [],
                along: []
            };
            const backwards = axis === 0 ? low : !low;
            let d = start;
            for(let j = 0; j < order.length; j++){
                check(d !== undefined, 'truncated fence');
                const f = owner(d ^ Number(backwards));
                if (j === 0 || j === order.length - 1) check(f === outside, 'envelope endpoint');
                if (weights) charge(g.edges[d >> 1]);
                const real = g.edges[d >> 1].uses.filter((u)=>u.source !== source);
                if (low) {
                    check(prior && prior.regions[j] !== undefined, 'unpaired strip');
                    if (prior.along[j] >= 0 !== real.length > 0) refuse('inconsistent shared seam');
                    if (!real.length) faces.union(prior.regions[j], f);
                } else boundary.regions.push(f);
                const v = origin(d ^ 1);
                const up = byStart.get(v);
                if (up !== undefined) {
                    const down = d ^ 1;
                    const a = backwards ? up : down, b = backwards ? down : up;
                    const local = segment(a, b), remote = segment(b, a);
                    if (g.edges[b >> 1].uses.length > 1) local.push(b);
                    if (g.edges[a >> 1].uses.length > 1) remote.push(a);
                    const key = (r)=>signature({
                            uses: g.edges[r >> 1].uses.filter((u)=>u.source !== source)
                        }, r, ids);
                    const anchors = [];
                    const sector = (rays, inward)=>rays.map((r)=>{
                            const uses = g.edges[r >> 1].uses.filter((u)=>{
                                if (u.source === source) return false;
                                if (halves.get(u.source) !== low) return true;
                                const c = g.sources[u.source];
                                check(inward && 'startAngle' in c, 'unexpected diameter ray');
                                const half = Number(low !== c.clockwise);
                                const reverse = u.reverse !== !!(r & 1);
                                const right = reverse !== (half === 1);
                                const x = lift(c.center[0]) + (right ? 1n : -1n) * lift(c.radius);
                                const anchor = ids[u.source] + '/' + Number(right);
                                check(u.half === half && !poles.has(anchor) && compare(value(g.points[v], 0), {
                                    a: x,
                                    b: 0n,
                                    r: 0n,
                                    w: 1n
                                }) === 0, 'invalid diameter pole');
                                poles.add(anchor);
                                anchors.push(anchor);
                                return false;
                            });
                            return signature({
                                uses
                            }, r, ids);
                        }).filter(Boolean);
                    const inner = sector(local, true), outer = sector(remote, false);
                    anchors.sort();
                    const all = [
                        ...local,
                        ...remote
                    ];
                    check(all.length > 0 && !tags.has(v), 'empty crossing');
                    const artificial = !anchors.length && all.length === 2 && key(all[0]) === key(all[1] ^ 1);
                    const p = point(v);
                    let port;
                    if (low) {
                        const old = prior?.ports[j];
                        if (!old || !equal(p, old.p) || !matches(anchors, old.anchors) || !matches(inner, old.outer) || !matches(outer, old.inner) || old.vertex < 0 !== artificial) refuse('inconsistent network seam');
                        port = old;
                    } else {
                        port = {
                            p,
                            vertex: artificial ? -1 : points.push(p) - 1,
                            rays: [],
                            inner,
                            outer,
                            anchors
                        };
                        boundary.ports.push(port);
                    }
                    for (const r of local)inside.add(r);
                    tags.set(v, port);
                    pending.push({
                        low,
                        port,
                        local
                    });
                }
                if (real.length) {
                    const start = tags.get(origin(d)), end = tags.get(v);
                    check(start && end, 'unbounded occupied interval');
                    const id = low ? prior.along[j] : 2 * edges.length;
                    if (!low) {
                        const uses = real.map((u)=>({
                                source: ids[u.source],
                                reverse: u.reverse !== !!(d & 1)
                            }));
                        edges.push({
                            from: start.vertex,
                            to: end.vertex,
                            uses
                        });
                        next.push(-1, -1);
                        left.push(-1, -1);
                        boundary.along.push(id);
                    } else {
                        const e = edges[id >> 1];
                        check(e.from === start.vertex && e.to === end.vertex && signature(e, id) === signature({
                            uses: real
                        }, d, ids), 'shared interval binding');
                    }
                    left[id ^ Number(backwards)] = f;
                    darts[d] = id;
                    darts[d ^ 1] = id ^ 1;
                } else if (!low) boundary.along.push(-1);
                d = up;
            }
            for (const [i, side] of halves)if (side === low) {
                check(poles.has(ids[i] + '/0') && poles.has(ids[i] + '/1'), 'missing diameter pole');
            }
            check(d === undefined, 'cyclic fence');
            if (low && prior?.regions.length !== order.length) refuse('inconsistent network seam length');
            previous = low ? undefined : boundary;
        }
        const levels = fences.map((f)=>({
                low: f.low,
                x: liftAt(g.exponent)(f.cut)
            }));
        const vertices = new Int32Array(g.points.length).fill(-2);
        function vertex(i) {
            const port = tags.get(i);
            if (port) return port.vertex;
            if (vertices[i] !== -2) return vertices[i];
            const p = g.points[i], v = value(p, axis);
            for (const { low, x } of levels){
                const side = radical(v.a - x * v.w, v.b, v.r);
                check(side !== 0, 'untagged vertex on cut');
                if (side > 0 !== low) return vertices[i] = -3;
            }
            return vertices[i] = points.push(point(i)) - 1;
        }
        for (const [i, e] of g.edges.entries()){
            if (onFence[i]) continue;
            const u = vertex(e.from), v = vertex(e.to);
            const keep = tags.has(e.from) ? inside.has(2 * i) : u !== -3;
            check(keep === (tags.has(e.to) ? inside.has(2 * i + 1) : v !== -3), 'edge crosses an unrecorded cut');
            if (!keep) continue;
            if (weights) charge(e);
            const d = 2 * edges.length;
            darts[2 * i] = d;
            darts[2 * i + 1] = d + 1;
            edges.push({
                from: u,
                to: v,
                uses: e.uses.map((s)=>({
                        ...s,
                        source: ids[s.source]
                    }))
            });
            left.push(owner(2 * i), owner(2 * i + 1));
            next.push(-1, -1);
        }
        for (const [i, d] of darts.entries())if (d >= 0 && !tags.has(origin(i))) {
            const n = darts[clockwise[i]];
            check(n >= 0, 'lost interior ray');
            next[d ^ 1] = n;
        }
        for (const { low, port, local } of pending){
            for (const i of local){
                check(darts[i] >= 0, 'lost boundary ray');
                port.rays.push(darts[i]);
            }
            if (low) {
                const rays = port.rays;
                for (const [i, d] of rays.entries())next[d ^ 1] = rays[(i + 1) % rays.length];
            }
        }
        for (const b of g.angleBounds ?? []){
            if (halves.has(b.source)) continue;
            occupied ||= g.angularContacts === 'occupied';
            const id = ids[b.source], p = point(b.start), q = point(b.end);
            let tip = tips.get(id);
            if (!tip) {
                out.remember(g, b);
                tip = {
                    p,
                    q,
                    bounds: {
                        ...b,
                        source: id,
                        start: -1,
                        end: -1
                    }
                };
                tips.set(id, tip);
            }
            const t = tip.bounds;
            if (!equal(tip.p, p) || !equal(tip.q, q) || t.startExact !== b.startExact || t.endExact !== b.endExact || t.bits !== b.bits || t.startBits !== b.startBits || t.endBits !== b.endBits) return false;
            const start = vertex(b.start), end = vertex(b.end);
            check((start < 0 || t.start < 0 || start === t.start) && (end < 0 || t.end < 0 || end === t.end), 'ambiguous ARC tip');
            tip.bounds = {
                ...t,
                start: Math.max(t.start, start),
                end: Math.max(t.end, end)
            };
        }
        return true;
    }
    function finish() {
        check(!previous, 'unfinished boundary');
        for (const { bounds: b } of tips.values()){
            check(b.start >= 0 && b.end >= 0, 'missing ARC tip');
            angles.push(b);
        }
        suppress(out);
        return occupied;
    }
    return {
        absorb,
        finish
    };
}
export async function overlaySlabs(curves, axis, cuts, options, box, create) {
    const { unique, weights, restore } = groupReplicas(curves);
    const plan = schedule(unique, axis, cuts, box);
    if (!plan) return constructSlabNetwork(curves, options, {
        axis,
        cuts
    });
    const { exponent, slabs } = plan;
    const target = create(exponent), graph = overlay(target.output, axis, exponent, weights, options.maxSubdivisions ?? arrangementSpanLimit);
    const coverage = slabCover(unique, axis, cuts, true);
    let ordinal = 0;
    for (const slab of slabs){
        if (!slab) return constructSlabNetwork(curves, options, {
            axis,
            cuts
        });
        const { input, ids, fences, halves } = slab;
        const { network } = await solve(input, ids, axis, fences, options);
        coverage.visit(ordinal++, network.sources, ids, fences, halves);
        if (!graph.absorb(network, ids, halves, fences)) return constructSlabNetwork(curves, options, {
            axis,
            cuts
        });
    }
    coverage.finish();
    const occupied = graph.finish();
    restore(target.output.edges, target.output.angles);
    return target.finish(curves, occupied);
}
