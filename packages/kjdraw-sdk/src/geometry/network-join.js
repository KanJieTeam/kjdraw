// Generated from network-join.ts by scripts/build-typescript.mjs. Do not edit directly.
import { slabCover, beyond } from './network-slab-cover.js';
import { checkSweep } from './network-sweep.js';
import { piece } from './arc-certificate.js';
import { normalizedArcPhase } from './angular-cuts.js';
import { position, compare } from './network-order.js';
import { checkDirectedCover } from './network-directed.js';
import { checkJoinedEmbedding } from './network-embedding.js';
import { overlaySlabs } from './network-overlay.js';
import { KJValidationError } from '../errors.js';
import { dyadic } from './planar-certificate.js';
import { arrangementSpanLimit, constructAuditedNetwork, constructSlabNetwork, freezeNetwork } from './algebraic-boundary.js';
function reject(reason, code = 'unsupported_geometry') {
    throw new KJValidationError(reason, {
        status: 'refused',
        code,
        reason
    });
}
function check(ok, reason) {
    if (!ok) reject('network join: ' + reason, 'validation_failed');
}
class UseOverlay extends Error {
}
class UseVirtualCuts extends Error {
}
class RationalPort extends UseOverlay {
    counts;
    constructor(counts){
        super();
        this.counts = counts;
    }
}
function grid(exponent) {
    return (v)=>{
        const [m, e] = dyadic(v);
        check(e >= exponent, 'coordinate scale');
        return m << BigInt(e - exponent);
    };
}
function ordinate(a, b, exponent) {
    if (a === 0n) return 0;
    while(b % 2n === 0n){
        b /= 2n;
        exponent--;
    }
    if (a % b !== 0n) return undefined;
    let m = a / b;
    while(m % 2n === 0n){
        m /= 2n;
        exponent++;
    }
    if (exponent < -1074 || m <= -(1n << 53n) || m >= 1n << 53n) return undefined;
    const value = Number(m) * 2 ** exponent;
    const [k, e] = dyadic(value);
    check(Number.isFinite(value) && m === k && exponent === e, 'seam conversion');
    return value;
}
function partition(curves, axis, cuts, box) {
    const other = axis === 0 ? 1 : 0;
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
    const lift = grid(exponent), levels = cuts.map(lift);
    function index(x) {
        let lo = 0, hi = levels.length;
        while(lo < hi){
            const mid = Math.floor((lo + hi) / 2);
            if (levels[mid] < x) lo = mid + 1;
            else hi = mid;
        }
        if (levels[lo] === x) throw new UseOverlay();
        return lo;
    }
    const starts = new Map(), last = new Int32Array(curves.length);
    for (const [id, c] of curves.entries()){
        const { low, high } = box(c, id, lift);
        const first = index(low[axis]), end = index(high[axis]);
        if (first !== end && ('center' in c || c.bulge !== 0)) throw new UseOverlay();
        if (!starts.has(first)) starts.set(first, []);
        starts.get(first).push(id);
        last[id] = end;
    }
    function portCounts() {
        const n = cuts.length;
        if (!starts.has(0)) return;
        const ports = new Int32Array(n + 1), spans = new Int32Array(n + 2);
        for (const [a, ids] of starts)for (const id of ids){
            const b = last[id], c = curves[id];
            const cost = 'center' in c && !('startAngle' in c) ? 2 : 1;
            spans[a] = spans[a] + cost;
            spans[b + 1] = spans[b + 1] - cost;
            ports[a] = ports[a] + 1;
            ports[b] = ports[b] - 1;
        }
        let count = 0, used = 0, left = 0;
        for(let k = 0; k <= n; k++){
            count += ports[k];
            ports[k] = count;
            used += spans[k];
            const right = Math.max(0, count - 1);
            if (used + left + right > arrangementSpanLimit) return;
            left = right;
        }
        if (used) return ports.subarray(0, n);
    }
    function* generate() {
        const active = new Set();
        let lo;
        for(let k = 0; k <= cuts.length; k++){
            const slab = {
                curves: [],
                ids: [],
                spans: 0
            };
            const add = (c, id)=>{
                slab.spans += 'center' in c && !('startAngle' in c) ? 2 : 1;
                if (slab.spans > arrangementSpanLimit) throw new UseVirtualCuts();
                slab.curves.push(c);
                slab.ids.push(id);
            };
            let hi = k === cuts.length ? undefined : {
                ports: [],
                inside: []
            };
            const entry = new Map(lo?.ports.map((p)=>[
                    p.source,
                    p.at
                ]));
            for (const id of starts.get(k) ?? [])active.add(id);
            for (const id of [
                ...active
            ].sort((a, b)=>a - b)){
                const c = curves[id], begin = entry.get(id), ends = last[id] === k;
                if (ends) active.delete(id);
                if (!begin && ends) {
                    add(c, id);
                    continue;
                }
                check('start' in c && c.bulge === 0, 'nonlinear port');
                const forward = c.start[axis] < c.end[axis];
                const [a, b] = forward ? [
                    c.start,
                    c.end
                ] : [
                    c.end,
                    c.start
                ];
                let end = b;
                if (!ends) {
                    check(hi, 'missing next seam');
                    const x = lift(a[axis]), dx = lift(b[axis]) - x, y = lift(a[other]), dy = lift(b[other]) - y;
                    const h = ordinate(y * dx + (levels[k] - x) * dy, dx, exponent);
                    if (h === undefined) throw new RationalPort(portCounts());
                    end = axis === 0 ? [
                        cuts[k],
                        h,
                        0
                    ] : [
                        h,
                        cuts[k],
                        0
                    ];
                    hi.ports.push({
                        at: end,
                        source: id,
                        dart: -1
                    });
                }
                const start = begin ?? a;
                add({
                    start: forward ? start : end,
                    end: forward ? end : start,
                    bulge: 0
                }, id);
            }
            if (hi && !hi.ports.length) {
                if (k === 0 && !starts.has(0) || k + 1 === cuts.length && !starts.has(k + 1)) reject('empty network seam');
                hi = undefined;
            }
            if (hi) hi.ports.sort((a, b)=>a.at[other] - b.at[other]);
            for (const seam of [
                lo,
                hi
            ])if (seam) {
                for(let j = 1; j < seam.ports.length; j++){
                    const start = seam.ports[j - 1].at, end = seam.ports[j].at;
                    if (start[other] === end[other]) throw new UseOverlay();
                    add({
                        start,
                        end,
                        bulge: 0
                    }, -1);
                }
            }
            if (slab.curves.length) yield {
                k,
                slab,
                lo,
                hi
            };
            lo = hi;
        }
    }
    return {
        slabs: generate(),
        exponent: original,
        portCounts
    };
}
function disjoint() {
    const parent = [];
    function find(i) {
        while(parent[i] !== i){
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        return i;
    }
    return {
        parent,
        find,
        add: ()=>parent.push(parent.length) - 1,
        union: (i, j)=>{
            parent[find(i)] = find(j);
        }
    };
}
function scalePoint(p, shift) {
    if (!shift) return p;
    if (shift < 0) return {
        ...p,
        w: String(BigInt(p.w) << BigInt(-shift))
    };
    const mul = (s)=>s === '0' ? s : String(BigInt(s) << BigInt(shift));
    return {
        ...p,
        x: mul(p.x),
        y: mul(p.y),
        u: mul(p.u),
        v: mul(p.v)
    };
}
function portMap(g, axis, lo, hi) {
    const lift = grid(g.exponent);
    const tag = new Map();
    const normal = axis === 0 ? 'x' : 'y', along = axis === 0 ? 'y' : 'x';
    for (const seam of [
        lo,
        hi
    ])if (seam) {
        const x = lift(seam.ports[0].at[axis]);
        const pending = new Map(seam.ports.map((p)=>[
                lift(p.at[axis === 0 ? 1 : 0]),
                p
            ]));
        for (const [i, p] of g.points.entries()){
            if (p.r !== '0' && (p.u !== '0' || p.v !== '0')) continue;
            const w = BigInt(p.w);
            if (BigInt(p[normal]) !== x * w) continue;
            const v = BigInt(p[along]), key = v / w, port = pending.get(key);
            check(v % w === 0n && port && !tag.has(i), 'unexpected seam vertex');
            tag.set(i, port);
            pending.delete(key);
        }
        check(!pending.size, 'missing seam vertex');
    }
    return tag;
}
function joinedAtoms(network) {
    const lift = grid(network.exponent), cache = new Map();
    function carrier(u) {
        const key = 4 * u.source + 2 * (u.half ?? 0) + Number(u.reverse);
        const saved = cache.get(key);
        if (saved) return saved;
        const s = network.sources[u.source];
        let a, b, m, n;
        if ('center' in s) {
            const x = lift(s.center[0]), y = lift(s.center[1]);
            const r = lift(s.radius) * (u.half === 1 ? -1n : 1n);
            a = {
                x: x - r,
                y
            };
            b = {
                x: x + r,
                y
            };
            m = s.clockwise ? -1n : 1n;
            n = 1n;
        } else {
            a = {
                x: lift(s.start[0]),
                y: lift(s.start[1])
            };
            b = {
                x: lift(s.end[0]),
                y: lift(s.end[1])
            };
            const [k, e] = dyadic(s.bulge);
            m = k << BigInt(Math.max(0, e));
            n = 1n << BigInt(Math.max(0, -e));
        }
        const value = u.reverse ? piece(b, a, u.source, -m, n) : piece(a, b, u.source, m, n);
        cache.set(key, value);
        return value;
    }
    return network.edges.map((e)=>({
            a: e.from,
            b: e.to,
            source: carrier(e.uses[0])
        }));
}
function orthogonalSweep(points, atoms) {
    if (atoms.some(({ source: s })=>s.circle || s.dx && s.dy)) return false;
    const size = points.length;
    function ranks(y) {
        const dict = new Map(), ids = new Uint32Array(size);
        for(let i = 0; i < size; i++){
            const p = points[i], a = y ? p.y : p.x, b = y ? p.v : p.u;
            if (b && p.r || a % p.w) return undefined;
            const key = a / p.w;
            let slot = dict.get(key);
            if (slot === undefined) {
                slot = dict.size;
                dict.set(key, slot);
            }
            ids[i] = slot;
        }
        const rank = new Uint32Array(dict.size);
        let k = 0;
        for (const x of [
            ...dict.keys()
        ].sort((a, b)=>a < b ? -1 : a > b ? 1 : 0))rank[dict.get(x)] = ++k;
        for(let i = 0; i < size; i++)ids[i] = rank[ids[i]];
        return {
            ids,
            count: k
        };
    }
    const rows = ranks(true), cols = ranks(false);
    if (!rows || !cols) return false;
    const X = cols.ids, Y = rows.ids;
    const order = Uint32Array.from({
        length: size
    }, (_, i)=>i);
    order.sort((a, b)=>X[a] - X[b] || Y[a] - Y[b]);
    const up = new Uint32Array(size), flags = new Uint8Array(size);
    for (const { a, b } of atoms){
        if (X[a] === X[b]) {
            const i = Y[a] < Y[b] ? a : b, j = i === a ? b : a;
            check(Y[i] !== Y[j] && !up[i], 'duplicate vertical run');
            up[i] = j + 1;
        } else {
            const i = X[a] < X[b] ? a : b, j = i === a ? b : a;
            check(Y[i] === Y[j] && !(flags[i] & 1) && !(flags[j] & 2), 'invalid horizontal run');
            flags[i] = flags[i] | 1;
            flags[j] = flags[j] | 2;
        }
    }
    const tree = new Uint32Array(rows.count + 1), active = new Uint8Array(rows.count + 1);
    function change(k, delta) {
        check(active[k] === (delta === 1 ? 0 : 1), 'overlapping horizontal runs');
        active[k] = delta === 1 ? 1 : 0;
        for(; k < tree.length; k += k & -k)tree[k] = tree[k] + delta;
    }
    function count(k) {
        let n = 0;
        for(; k > 0; k -= k & -k)n += tree[k];
        return n;
    }
    for(let a = 0; a < size;){
        let b = a + 1;
        while(b < size && X[order[b]] === X[order[a]]){
            check(Y[order[b]] !== Y[order[b - 1]], 'duplicate joined vertex');
            b++;
        }
        for(let k = a; k < b; k++){
            const i = order[k];
            if (flags[i] & 2) change(Y[i], -1);
        }
        for(let k = a; k < b; k++){
            const i = order[k], lo = Y[i];
            check(!active[lo], 'unsplit horizontal contact');
            if (up[i]) {
                const j = up[i] - 1;
                check(k + 1 < b && order[k + 1] === j, 'unsplit vertical contact');
                check(count(Y[j]) === count(lo), 'unsplit orthogonal crossing');
            }
        }
        for(let k = a; k < b; k++){
            const i = order[k];
            if (flags[i] & 1) change(Y[i], 1);
        }
        a = b;
    }
    check(count(rows.count) === 0, 'unterminated horizontal runs');
    return true;
}
function assemble(axis, exponent) {
    const points = [], edges = [], angles = [];
    const faces = disjoint(), outside = faces.add();
    const next = [], left = [];
    let occupied = false;
    const witnesses = new Map();
    function signature(c, b) {
        check('startAngle' in c, 'unexpected angular witness');
        const start = normalizedArcPhase(c.startAngle, c.startAngleDegrees);
        const end = normalizedArcPhase(c.endAngle, c.endAngleDegrees);
        const [a, z] = c.clockwise ? [
            end,
            start
        ] : [
            start,
            end
        ];
        const key = [
            c.center[0],
            c.center[1],
            c.radius,
            a.toString(16),
            z.toString(16)
        ].join(',');
        const sb = b.startBits ?? b.bits, eb = b.endBits ?? b.bits;
        return {
            key,
            first: c.clockwise ? eb : sb,
            last: c.clockwise ? sb : eb,
            from: c.clockwise ? b.end : b.start,
            to: c.clockwise ? b.start : b.end
        };
    }
    function remember(g, b) {
        const { key, first, last, from, to } = signature(g.sources[b.source], b);
        if (witnesses.has(key)) return;
        witnesses.set(key, {
            p: g.points[from],
            q: g.points[to],
            shift: g.exponent - exponent,
            first,
            last
        });
    }
    function checkWitnesses(g, decoded, useOccupied) {
        check(g.angularContacts === (useOccupied ? 'occupied' : undefined), 'changed contact policy');
        const same = (p, v, shift)=>{
            const m = 1n << BigInt(Math.max(shift, 0)), w = BigInt(p.w) << BigInt(Math.max(-shift, 0));
            const r = BigInt(p.r);
            return compare({
                a: m * BigInt(p.x),
                b: m * BigInt(p.u),
                r,
                w
            }, {
                a: v.x,
                b: v.u,
                r: v.r,
                w: v.w
            }) === 0 && compare({
                a: m * BigInt(p.y),
                b: m * BigInt(p.v),
                r,
                w
            }, {
                a: v.y,
                b: v.v,
                r: v.r,
                w: v.w
            }) === 0;
        };
        for (const b of g.angleBounds ?? []){
            const { key, first, last, from, to } = signature(g.sources[b.source], b);
            const saved = witnesses.get(key);
            check(saved && saved.first === first && saved.last === last && same(saved.p, decoded[from], saved.shift) && same(saved.q, decoded[to], saved.shift), 'changed angular witness');
        }
    }
    function absorb(g, ids, lo, hi) {
        const ports = portMap(g, axis, lo, hi);
        const incoming = new Set(lo?.ports);
        const vertices = new Int32Array(g.points.length).fill(-1);
        if (points.length + g.points.length >= 2 ** 31 || edges.length + g.edges.length >= 2 ** 30 || faces.parent.length + g.faces.length >= 2 ** 31) reject('joined index capacity');
        for (const [i, p] of g.points.entries())if (!ports.has(i)) vertices[i] = points.push(scalePoint(p, g.exponent - exponent)) - 1;
        for (const b of g.angleBounds ?? []){
            remember(g, b);
            const start = vertices[b.start], end = vertices[b.end];
            check(start >= 0 && end >= 0, 'angle at seam');
            angles.push({
                ...b,
                source: ids[b.source],
                start,
                end
            });
        }
        occupied ||= g.angularContacts === 'occupied';
        const face = new Int32Array(2 * g.edges.length).fill(-1);
        const set = (walk, f)=>{
            for (const d of g.walks[walk])face[d] = f;
        };
        for (const [i, r] of g.faces.entries()){
            const f = i === 0 ? outside : faces.add();
            if (r.shell !== null) set(r.shell, f);
            for (const w of r.holes)set(w, f);
        }
        const darts = new Int32Array(2 * g.edges.length).fill(-1);
        const lowFences = lo ? lo.ports.length - 1 : 0;
        const fenceStart = ids.length - lowFences - (hi ? hi.ports.length - 1 : 0);
        let fences = 0;
        const seen = new Set();
        for (const [i, e] of g.edges.entries()){
            const use = e.uses[0], source = ids[use.source], a = ports.get(e.from), b = ports.get(e.to);
            if (source === -1) {
                const offset = use.source - fenceStart, low = offset < lowFences;
                const seam = low ? lo : hi, j = low ? offset : offset - lowFences;
                check(seam && a && b && e.uses.length === 1 && seam.ports[j] === (use.reverse ? b : a) && seam.ports[j + 1] === (use.reverse ? a : b), 'fence order');
                const backwards = axis === 0 ? low : !low;
                const inner = 2 * i + Number(use.reverse !== backwards);
                check(face[inner ^ 1] === outside && face[inner] >= 0, 'fence exterior');
                if (low) {
                    check(seam.inside[j] !== undefined, 'missing fence side');
                    faces.union(seam.inside[j], face[inner]);
                } else seam.inside[j] = face[inner];
                fences++;
                continue;
            }
            for (const p of [
                a,
                b
            ])if (p) {
                check(e.uses.length === 1 && source === p.source && !seen.has(p), 'port incidence');
                seen.add(p);
            }
            const u = vertices[e.from], v = vertices[e.to];
            let d;
            if (a && incoming.has(a) || b && incoming.has(b)) {
                const flip = !!(b && incoming.has(b)), entry = flip ? b : a;
                check(entry.dart >= 0, 'missing continuation');
                d = entry.dart ^ Number(flip);
                const edge = edges[d >> 1];
                check(edge.uses[0].reverse === (use.reverse !== !!(d & 1)), 'source reversal');
                const end = entry.dart & 1 ? 'from' : 'to';
                check(edge[end] === -1, 'duplicate continuation');
                edge[end] = flip ? u : v;
            } else {
                d = 2 * edges.length;
                const uses = e.uses.length === 1 ? [
                    source === use.source ? use : {
                        ...use,
                        source
                    }
                ] : e.uses.map((s)=>({
                        ...s,
                        source: ids[s.source]
                    }));
                edges.push({
                    from: u,
                    to: v,
                    uses
                });
                next.push(-1, -1);
                left.push(-1, -1);
            }
            if (a && !incoming.has(a)) a.dart = d ^ 1;
            if (b && !incoming.has(b)) b.dart = d;
            darts[2 * i] = d;
            darts[2 * i + 1] = d ^ 1;
        }
        check(seen.size === ports.size && fences === ids.length - fenceStart, 'incomplete seam');
        for (const walk of g.walks){
            let prev = walk[walk.length - 1];
            for (const local of walk){
                const d = darts[local], e = g.edges[local >> 1];
                if (d >= 0) {
                    const f = face[local];
                    check(f >= 0, 'missing face');
                    if (left[d] === -1) left[d] = f;
                    else check(faces.find(left[d]) === faces.find(f), 'disconnected seam face');
                    if (!ports.has(local & 1 ? e.to : e.from)) {
                        const before = darts[prev];
                        check(before >= 0 && next[before] === -1, 'ambiguous turn');
                        next[before] = d;
                    }
                }
                prev = local;
            }
        }
    }
    function finish(sources, useOccupied = occupied) {
        const components = disjoint();
        for(let i = 0; i < points.length; i++)components.add();
        for (const e of edges){
            check(e.from >= 0 && e.to >= 0 && e.from !== e.to, 'open or collapsed edge');
            components.union(e.from, e.to);
        }
        const walks = [];
        const regions = [];
        const ids = new Int32Array(faces.parent.length).fill(-1);
        for (const i of faces.parent.keys()){
            const root = faces.find(i);
            if (ids[root] === -1) ids[root] = regions.push({
                shell: null,
                holes: []
            }) - 1;
        }
        check(ids[faces.find(outside)] === 0, 'outside index');
        const head = new Int32Array(regions.length + points.length).fill(-1);
        const adj = [], link = [];
        const attach = (a, b)=>{
            link.push(head[a]);
            head[a] = adj.push(b) - 1;
        };
        const origin = (d)=>d & 1 ? edges[d >> 1].to : edges[d >> 1].from;
        for(let i = 0; i < next.length; i++){
            if (next[i] === -2) continue;
            const walk = [], f = faces.find(left[i]);
            let d = i;
            do {
                const n = next[d];
                check(n >= 0 && faces.find(left[d]) === f && origin(d ^ 1) === origin(n), 'broken orbit');
                next[d] = -2;
                walk.push(d);
                d = n;
            }while (d !== i)
            walks.push(walk);
            const a = ids[f], b = regions.length + components.find(origin(i));
            attach(a, b);
            attach(b, a);
        }
        const visited = new Uint8Array(head.length);
        visited[0] = 1;
        const queue = [
            0
        ];
        for(let k = 0; k < queue.length; k++){
            const a = queue[k];
            for(let i = head[a]; i >= 0; i = link[i]){
                const b = adj[i];
                if (visited[b]) continue;
                visited[b] = 1;
                queue.push(b);
                if (a < regions.length) regions[a].holes.push(i >> 1);
                else regions[b].shell = i >> 1;
            }
        }
        check(queue.length === walks.length + 1 && regions.every((f, i)=>i === 0 || f.shell !== null), 'face incidence tree');
        angles.sort((a, b)=>a.source - b.source);
        const network = freezeNetwork({
            schema: 'kjdraw.algebraic-network.v1',
            sources,
            exponent,
            ...angles.length ? {
                angleBounds: angles
            } : {},
            ...useOccupied ? {
                angularContacts: 'occupied'
            } : {},
            points,
            edges,
            walks,
            faces: regions
        });
        check(network.walks === walks && network.faces === regions, 'changed joined topology');
        const decoded = checkDirectedCover(network, sources);
        checkWitnesses(network, decoded, useOccupied);
        const atoms = joinedAtoms(network);
        if (!orthogonalSweep(decoded, atoms)) checkSweep(decoded, atoms, position);
        checkJoinedEmbedding(decoded, atoms, walks, regions, position);
        return network;
    }
    return {
        absorb,
        finish,
        output: {
            points,
            edges,
            next,
            left,
            angles,
            faces,
            outside,
            scalePoint,
            remember
        }
    };
}
function recoverBulgePorts(curves, axis, cuts, box) {
    if (!curves.some((c)=>'bulge' in c && c.bulge !== 0)) return;
    const tight = (c, id, lift)=>{
        if (!('bulge' in c) || !c.bulge) return box(c, id, lift);
        let lo = 0, hi = cuts.length;
        while(lo < hi){
            const mid = lo + hi >>> 1;
            if (cuts[mid] < c.start[axis]) lo = mid + 1;
            else hi = mid;
        }
        if (lo && !beyond(c, axis, cuts[lo - 1], 1) || lo < cuts.length && !beyond(c, axis, cuts[lo], -1)) throw new UseOverlay();
        const at = [
            lift(c.start[0]),
            lift(c.start[1])
        ];
        return {
            low: at,
            high: at
        };
    };
    try {
        return partition(curves, axis, cuts, tight).portCounts();
    } catch (e) {
        if (!(e instanceof UseOverlay)) throw e;
        return undefined;
    }
}
export async function joinAuditedSlabs(curves, axis, cuts, options, box) {
    try {
        return await clippedSlabs(curves, axis, cuts, options, box);
    } catch (error) {
        if (error instanceof UseVirtualCuts) {
            const network = await constructSlabNetwork(curves, options, {
                axis,
                cuts
            });
            return Object.freeze({
                network,
                blocks: cuts.length + 1
            });
        }
        if (!(error instanceof UseOverlay)) throw error;
        let network;
        try {
            network = await overlaySlabs(curves, axis, cuts, options, box, (e)=>assemble(axis, e));
        } catch (cause) {
            if (!(cause instanceof KJValidationError)) throw cause;
            const detail = cause.details;
            if (detail?.code !== 'unsupported_geometry' || detail.reason !== 'subdivision budget') throw cause;
            try {
                network = await constructSlabNetwork(curves, options, {
                    axis,
                    cuts
                });
            } catch (failure) {
                if (!(failure instanceof KJValidationError)) throw failure;
                const reason = failure.details;
                if (reason?.code !== 'unsupported_geometry' || reason.reason !== 'subdivision budget') throw failure;
                const clippedPorts = error instanceof RationalPort ? error.counts : recoverBulgePorts(curves, axis, cuts, box);
                if (!clippedPorts) throw failure;
                network = await constructSlabNetwork(curves, options, {
                    axis,
                    cuts,
                    clippedPorts
                });
            }
        }
        return Object.freeze({
            network,
            blocks: cuts.length + 1
        });
    }
}
async function clippedSlabs(curves, axis, cuts, options, box) {
    const { slabs, exponent } = partition(curves, axis, cuts, box);
    const graph = assemble(axis, exponent);
    const coverage = slabCover(curves, axis, cuts, false);
    for (const { k, slab, lo, hi } of slabs){
        const { network } = await constructAuditedNetwork(slab.curves, options);
        coverage.visit(k, network.sources, slab.ids, [], undefined, lo, hi);
        graph.absorb(network, slab.ids, lo, hi);
    }
    coverage.finish();
    return Object.freeze({
        network: graph.finish(curves),
        blocks: cuts.length + 1
    });
}
