// Generated from network-slab-budget.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
import { at, compare, covers, radical, sign } from './arc-certificate.js';
import { contactHalfAngleInterval, witnessHalfAngleInterval } from './angular-interval.js';
import { normalizedArcPhase, RefineAngle, RetryDyadicOrder } from './angular-cuts.js';
import { between, position, compare as auditCompare } from './network-order.js';
import { dyadic } from './planar-certificate.js';
function cutDyadic(x) {
    if (typeof x === 'number') return dyadic(x);
    const [a, i] = dyadic(x[0]), [b, j] = dyadic(x[1]), k = Math.min(i, j);
    return [
        (a << BigInt(i - k)) + (b << BigInt(j - k)),
        k - 1
    ];
}
function refuse() {
    const reason = 'subdivision budget';
    throw new KJValidationError(reason, {
        status: 'refused',
        code: 'unsupported_geometry',
        reason
    });
}
function coord(p, y) {
    return {
        a: y ? p.y : p.x,
        b: y ? p.v : p.u,
        r: p.r,
        w: p.w
    };
}
function side(p, h) {
    return radical(p.a * h.d - h.n * p.w, p.b * h.d, p.r);
}
function roots(e, y, { n, d }) {
    const c = e.circle;
    if (c) {
        const t = n * c.w - d * (y ? c.y : c.x);
        const r = d * d * c.rr - t * t;
        if (r < 0n) return [];
        return (r ? [
            -1n,
            1n
        ] : [
            0n
        ]).map((s)=>({
                x: y ? d * c.x : n * c.w,
                y: y ? n * c.w : d * c.y,
                u: y ? s : 0n,
                v: y ? 0n : s,
                r,
                w: d * c.w
            }));
    }
    const w = d * (y ? e.dy : e.dx);
    const t = n - d * (y ? e.a.y : e.a.x);
    if (!w) return t ? [] : [
        at(e.a),
        at(e.b)
    ];
    if (w > 0n ? t < 0n || t > w : t > 0n || t < w) return [];
    const k = w < 0n ? -1n : 1n;
    return [
        {
            x: k * (w * e.a.x + t * e.dx),
            y: k * (w * e.a.y + t * e.dy),
            u: 0n,
            v: 0n,
            r: 0n,
            w: k * w
        }
    ];
}
export function slabGridEvents({ axis, cuts }, exponent) {
    const levels = cuts.map((x)=>{
        const [m, p] = cutDyadic(x);
        return {
            n: m << BigInt(Math.max(0, p - exponent)),
            d: 1n << BigInt(Math.max(0, exponent - p))
        };
    });
    return (host, events)=>{
        const y = axis === 1, r = host.dx / 2n, center = y ? host.a.y : host.a.x + r;
        let lo = 0, hi = levels.length;
        while(lo < hi){
            const mid = lo + hi >>> 1, h = levels[mid];
            if (h.n < (center - r) * h.d) lo = mid + 1;
            else hi = mid;
        }
        for(let i = lo; i < levels.length; i++){
            const h = levels[i];
            if (h.n > (center + r) * h.d) break;
            for (const p of roots(host, y, h))events.push(p);
        }
    };
}
function germ(e, p, y) {
    const c = e.circle;
    if (!c) return sign(y ? e.dy : e.dx);
    const dx = radical(p.x * c.w - p.w * c.x, p.u * c.w, p.r);
    const dy = radical(p.y * c.w - p.w * c.y, p.v * c.w, p.r);
    return sign(e.m) * (y ? dx : -dy) || -(y ? dy : dx);
}
function centralProbe(l, h) {
    const w = l.w * h.w;
    for(let bits = 0n;; bits = bits ? bits * 2n : 16n){
        const lift = (v, m)=>({
                a: v.a * m << bits,
                b: v.b * m,
                r: v.r << 2n * bits,
                w: w << bits
            });
        const q = between(lift(l, h.w), lift(h, l.w));
        if (!q) refuse();
        const quarter = (a, b)=>auditCompare({
                a: 3n * a.a,
                b: 3n * a.b,
                r: a.r,
                w: a.w
            }, {
                a: 4n * q.x * b.w - b.a * q.d,
                b: -b.b * q.d,
                r: b.r,
                w: b.w * q.d
            });
        if (quarter(l, h) <= 0 && quarter(h, l) >= 0) return q;
    }
}
function separator(votes, y, left, right) {
    const value = (v)=>coord('point' in v ? v.point : v, y);
    const weight = (v)=>'count' in v ? v.count : 1;
    votes.sort((a, b)=>compare(value(a), value(b)));
    let balance = 2 * (left - right);
    for (const v of votes)balance -= weight(v);
    let best = Infinity, k = 0;
    for(let i = 1; i < votes.length; i++){
        balance += 2 * weight(votes[i - 1]);
        if (Math.abs(balance) < best && compare(value(votes[i - 1]), value(votes[i])) < 0) {
            k = i;
            best = Math.abs(balance);
        }
        if (balance >= 0 && balance >= best) break;
    }
    if (!k) refuse();
    const q = centralProbe(value(votes[k - 1]), value(votes[k]));
    return {
        n: q.x,
        d: q.d
    };
}
function projectionOwners(edges) {
    const owners = new WeakMap();
    for (const e of edges)if (e.trim) {
        for (const p of [
            e.trim.start,
            e.trim.end
        ])if (e.trim.owner.motionBounds(p)) owners.set(p, e);
    }
    return owners;
}
function angularProjection(y, e, p, owners) {
    e = owners?.get(p) ?? e;
    const bound = e.trim?.owner.motionBounds(p);
    if (!bound) return coord(p, y);
    const c = e.circle, center = y ? c.y : c.x;
    const radius = eventLevel({
        a: 0n,
        b: 1n,
        r: c.rr,
        w: 1n
    });
    if (!radius) refuse();
    const q = normalizedArcPhase(0, 90);
    const u = (bound.phase + (y ? 3n * q : 0n)) % (4n * q);
    const rank = u > 2n * q ? 4n * q - u : u;
    const r = radius.n, sign = rank > q ? -1n : 1n, t = rank > q ? 2n * q - rank : rank;
    if (!t) return {
        a: center + sign * r,
        b: 0n,
        r: 0n,
        w: c.w
    };
    if (t === q) return {
        a: center,
        b: 0n,
        r: 0n,
        w: c.w
    };
    if (3n * t === 2n * q) return {
        a: 2n * center + sign * r,
        b: 0n,
        r: 0n,
        w: 2n * c.w
    };
    if (3n * t === q || 2n * t === q) return {
        a: 2n * center,
        b: sign * r,
        r: 2n * t === q ? 2n : 3n,
        w: 2n * c.w
    };
    if (5n * t === 2n * q || 5n * t === 4n * q) return {
        a: 4n * center + (5n * t === 2n * q ? sign : -sign) * r,
        b: sign * r,
        r: 5n,
        w: 4n * c.w
    };
    return {
        ...coord(p, y),
        cosine: {
            center,
            radius: r,
            scale: c.w,
            rank
        }
    };
}
function liftedCosine(rank, q, bits) {
    let g = 4n * q, h = rank;
    while(h)[g, h] = [
        h,
        g % h
    ];
    const n = 4n * q / g;
    if (n > 1048576n && bits <= 393216) return undefined;
    const size = n.toString(2).length;
    let width = 3072;
    const goal = bits + 6;
    const { lo: t } = witnessHalfAngleInterval(rank, q, width);
    const s = 1n << BigInt(width), sum = s * s + t * t;
    let x = (s * s - t * t) * s / sum, y = 2n * s * s * t / sum;
    while(width < goal){
        const next = Math.min(goal, 2 * width - size - 8);
        const shift = BigInt(next - width), scale = BigInt(next);
        x <<= shift;
        y <<= shift;
        let a = x, b = y;
        const power = (n + 1n).toString(2);
        for(let i = 1; i < power.length; i++){
            const real = a * a - b * b >> scale;
            b = 2n * a * b >> scale;
            a = real;
            if (power[i] === '1') {
                const re = a * x - b * y >> scale;
                b = a * y + b * x >> scale;
                a = re;
            }
        }
        x = ((n + 1n) * x - a) / n;
        y = ((n + 1n) * y - b) / n;
        width = next;
    }
    return {
        lo: x - 16n,
        hi: x + 16n,
        unit: 1n << BigInt(width)
    };
}
function projectionBounds(v, bits) {
    const m = v.cosine;
    if (!m) return {
        low: v,
        high: v
    };
    const q = normalizedArcPhase(0, 90), neg = m.rank > q;
    const rank = neg ? 2n * q - m.rank : m.rank;
    if (bits > 49152) {
        const box = liftedCosine(rank, q, bits);
        if (box) {
            const endpoint = (c)=>({
                    a: m.center * box.unit + m.radius * c,
                    b: 0n,
                    r: 0n,
                    w: m.scale * box.unit
                });
            return {
                low: endpoint(neg ? -box.hi : box.lo),
                high: endpoint(neg ? -box.lo : box.hi)
            };
        }
    }
    const interval = bits <= 49152 ? witnessHalfAngleInterval : contactHalfAngleInterval;
    const { lo, hi } = interval(rank, q, bits);
    const u = 1n << BigInt(bits);
    function project(t) {
        const sum = u * u + t * t, delta = u * u - t * t;
        return {
            a: m.center * sum + (neg ? -1n : 1n) * m.radius * delta,
            b: 0n,
            r: 0n,
            w: m.scale * sum
        };
    }
    return neg ? {
        low: project(lo),
        high: project(hi)
    } : {
        low: project(hi),
        high: project(lo)
    };
}
function separateProjections(a, b) {
    for(let bits = 96; bits <= 3145728; bits *= 2){
        const l = projectionBounds(a, bits), r = projectionBounds(b, bits);
        if (auditCompare(l.high, r.low) < 0) return {
            order: -1,
            low: l.high,
            high: r.low
        };
        if (auditCompare(r.high, l.low) < 0) return {
            order: 1,
            low: r.high,
            high: l.low
        };
    }
    const reason = 'slab projection isolation budget';
    throw new KJValidationError(reason, {
        status: 'refused',
        code: 'precision_exhausted',
        reason
    });
}
function cosineSector(rank) {
    const q = normalizedArcPhase(0, 90);
    return 3n * rank < 2n * q ? 1n : rank < q ? 0n : 3n * rank < 4n * q ? -1n : -2n;
}
function affineOrder(l, r) {
    const phase = sign(r.rank - l.rank);
    const dc = l.center * r.scale - r.center * l.scale;
    const dr = l.radius * r.scale - r.radius * l.scale;
    if (!dr) return !dc ? phase : !phase || sign(dc) === phase ? sign(dc) : undefined;
    const check = (rank)=>{
        const a = 2n * dc + dr * cosineSector(rank), b = a + dr;
        if (phase >= 0 && a >= 0n && b >= 0n) return 1;
        if (phase <= 0 && a <= 0n && b <= 0n) return -1;
        return undefined;
    };
    const direct = check(l.rank) ?? (phase ? check(r.rank) : undefined);
    if (direct !== undefined || !phase) return direct;
    const q = normalizedArcPhase(0, 90);
    const side = l.rank < q ? 1 : -1;
    if (l.rank < q === r.rank < q) {
        const x = l.rank < q ? q - l.rank : l.rank - q;
        const y = r.rank < q ? q - r.rank : r.rank - q;
        const linear = l.radius * r.scale * x - r.radius * l.scale * y;
        const direction = x < y ? side : -side;
        if ((x < y ? linear >= 0n : linear <= 0n) && (!dc || sign(dc) === direction)) return direction;
    }
    if (dc !== -dr && dc !== dr) return undefined;
    const east = dc === -dr, half = 2n * normalizedArcPhase(0, 90);
    const u = east ? l.rank : half - l.rank;
    const v = east ? r.rank : half - r.rank;
    const left = l.radius * r.scale * u * u, right = r.radius * l.scale * v * v;
    if (u < v ? left >= right : left <= right) return -phase;
    return undefined;
}
function projectedOrder(a, b) {
    const l = a.cosine, r = b.cosine;
    if (!l && !r) return auditCompare(a, b);
    if (l && r) {
        const order = affineOrder(l, r);
        if (order !== undefined) return order;
    }
    return separateProjections(a, b).order;
}
function branchKey(e) {
    const c = e.circle;
    const terms = c ? [
        c.w,
        c.x,
        c.y,
        c.c
    ] : [
        e.dy,
        -e.dx,
        e.dx * e.a.y - e.dy * e.a.x
    ];
    let g = 0n;
    for (let x of terms){
        if (x < 0n) x = -x;
        while(x)[g, x] = [
            x,
            g % x
        ];
    }
    if (terms.find((x)=>x !== 0n) < 0n) g = -g;
    return terms.map((x)=>x / g).join(',');
}
function projectedEvents(y, levels, edges, copies, includeEvents, symbolic = false, owners) {
    const events = [];
    for (const [i, h] of levels.entries()){
        events.push({
            v: {
                a: h.n,
                b: 0n,
                r: 0n,
                w: h.d
            },
            starts: 0,
            fence: i
        });
    }
    for (const e of edges){
        const n = 1 + (copies.get(e)?.length ?? 0);
        const a = e.trim?.start ?? at(e.a), b = e.trim?.end ?? at(e.b);
        const base = branchKey(e);
        const project = (p)=>symbolic ? angularProjection(y, e, p, owners) : coord(p, y);
        for (const p of e.cuts){
            const v = project(p);
            const end = !compare(coord(p, y), coord(b, y)) && !compare(coord(p, !y), coord(b, !y));
            const row = {
                v,
                starts: end ? 0 : n
            };
            if (includeEvents) row.touch = {
                point: p,
                base,
                curve: e
            };
            events.push(row);
        }
        const points = [
            a
        ], c = e.circle;
        if (c) {
            const low = position(e, a), high = position(e, b);
            const turns = [];
            for (const k of [
                -1n,
                1n
            ]){
                const p = {
                    x: c.x,
                    y: c.y,
                    u: y ? 0n : k,
                    v: y ? k : 0n,
                    r: c.rr,
                    w: c.w
                };
                const t = position(e, p);
                if (compare(low, t) < 0 && compare(t, high) < 0) turns.push(p);
            }
            turns.sort((p, q)=>compare(position(e, p), position(e, q)));
            points.push(...turns);
            if (includeEvents) for (const p of turns)events.push({
                v: coord(p, y),
                starts: 0,
                touch: {
                    point: p,
                    base,
                    curve: e
                }
            });
        }
        points.push(b);
        for(let j = 1; j < points.length; j++){
            const p = project(points[j - 1]), q = project(points[j]), d = projectedOrder(p, q);
            if (!d) continue;
            const forward = d < 0;
            const key = c ? base + ':' + Number(forward === e.m > 0n) : base;
            events.push({
                v: forward ? p : q,
                starts: 0,
                leg: {
                    key,
                    forward,
                    delta: n
                }
            });
            events.push({
                v: forward ? q : p,
                starts: 0,
                leg: {
                    key,
                    forward,
                    delta: -n
                }
            });
        }
    }
    return events.sort((p, q)=>projectedOrder(p.v, q.v));
}
function eventLevel(v) {
    if (!v.b || !v.r) return {
        n: v.a,
        d: v.w
    };
    let root = 1n << BigInt(Math.ceil(v.r.toString(2).length / 2));
    for(;;){
        const next = root + v.r / root >> 1n;
        if (next >= root) break;
        root = next;
    }
    if (root * root !== v.r) return undefined;
    return {
        n: v.a + v.b * root,
        d: v.w
    };
}
function eventCharge(y, events, start, end, active, symbolic = false, owners) {
    const touched = new Set(), hits = [];
    let aligned = 0;
    for(let i = start; i < end; i++){
        const event = events[i];
        if (!event.touch) continue;
        const { point, base, curve } = event.touch;
        const value = coord(point, !y), c = curve.circle;
        if (!c) {
            if (!(y ? curve.dy : curve.dx)) {
                aligned += event.starts;
                if (compare(value, coord(at(curve.a), !y)) && compare(value, coord(at(curve.b), !y))) continue;
            } else touched.add(base);
        } else {
            const s = radical(value.a * c.w - value.w * (y ? c.x : c.y), value.b * c.w, value.r);
            const branch = y ? s : -s;
            if (branch >= 0) touched.add(base + ':1');
            if (branch <= 0) touched.add(base + ':0');
        }
        hits.push(symbolic ? angularProjection(!y, curve, point, owners) : value);
    }
    let spans = active.size + 1;
    for (const key of touched)if (active.has(key)) spans--;
    hits.sort(projectedOrder);
    for(let i = 0; i < hits.length; i++)if (!i || projectedOrder(hits[i - 1], hits[i])) spans++;
    return spans + aligned;
}
function planGaps(y, levels, limit, edges, copies, extra, includeEvents = false, symbolic = false) {
    const fees = {
        toLeft: new Float64Array(levels.length),
        toRight: new Float64Array(levels.length)
    };
    chargeSlabs(y, levels, limit, edges, copies, 0, fees)();
    const owners = includeEvents ? projectionOwners(edges) : undefined;
    const events = projectedEvents(y, levels, edges, copies, includeEvents, symbolic, owners);
    const active = new Map();
    let increasing = 0, decreasing = 0, starts = 0;
    const out = [];
    let routes = [
        {
            fee: 0,
            depth: 0,
            level: undefined
        }
    ];
    function first(end) {
        let l = 0, r = routes.length;
        while(l < r){
            const m = l + r >>> 1;
            if (routes[m].fee + end <= limit) r = m;
            else l = m + 1;
        }
        return l;
    }
    function close(end) {
        const k = first(end);
        if (k === routes.length || routes[k].depth > extra) refuse();
        extra -= routes[k].depth;
        const path = [];
        for(let t = routes[k]; t.previous; t = t.previous){
            if (t.level) {
                path.push(t.level);
                continue;
            }
            const bounds = symbolic ? separateProjections(t.lo, t.hi) : {
                low: t.lo,
                high: t.hi
            };
            const q = centralProbe(bounds.low, bounds.high);
            path.push({
                n: q.x,
                d: q.d
            });
        }
        for(let j = path.length - 1; j >= 0; j--)out.push(path[j]);
    }
    function offer(end, fee, lo, hi, level) {
        const k = first(end);
        if (k === routes.length || routes[k].depth >= extra) return;
        const previous = routes[k], depth = previous.depth + 1, next = routes[k + 1];
        if (fee >= previous.fee || next && next.depth === depth && fee >= next.fee) return;
        let j = k + 1;
        while(j < routes.length && routes[j].fee >= fee)j++;
        routes.splice(k + 1, j - k - 1, {
            fee,
            depth,
            previous,
            lo,
            hi,
            level
        });
    }
    for(let i = 0; i < events.length;){
        const start = i, leftward = decreasing;
        let stationary = false;
        const v = events[i].v;
        let fence, mass = 0;
        do {
            const event = events[i++];
            mass += event.starts;
            const touch = event.touch;
            if (touch && !owners?.has(touch.point) && !touch.curve.trim?.owner.motionBounds(touch.point)) stationary = true;
            if (event.fence !== undefined) fence = event.fence;
            const leg = event.leg;
            if (leg) {
                const n = (active.get(leg.key) ?? 0) + leg.delta;
                if (n) active.set(leg.key, n);
                else active.delete(leg.key);
                if (leg.forward) increasing += leg.delta;
                else decreasing += leg.delta;
            }
        }while (i < events.length && !projectedOrder(v, events[i].v))
        if (fence !== undefined) {
            close(starts + fees.toLeft[fence]);
            out.push(levels[fence]);
            routes = [
                {
                    fee: fees.toRight[fence],
                    depth: 0,
                    level: undefined
                }
            ];
            starts = 0;
        } else {
            if (includeEvents && extra && (stationary || symbolic)) {
                const level = symbolic ? {
                    projection: v
                } : eventLevel(v);
                if (level) {
                    const common = eventCharge(y, events, start, i, active, symbolic, owners);
                    offer(starts + leftward + common, increasing + common - starts - mass, v, v, level);
                }
            }
            starts += mass;
        }
        if (i === events.length || !extra) continue;
        const spans = active.size + 1;
        offer(starts + decreasing + spans, increasing + spans - starts, v, events[i].v);
    }
    close(starts);
    return out;
}
function recountProjected(y, selected, limit, edges, copies) {
    const levels = selected.map((h)=>'projection' in h ? h.projection : {
            a: h.n,
            b: 0n,
            r: 0n,
            w: h.d
        });
    const size = levels.length;
    const owners = projectionOwners(edges);
    const uses = new Float64Array(size + 2), spans = new Float64Array(size + 1);
    const endpoints = new Map();
    const occupied = new Map();
    for(let i = 1; i < size; i++)if (projectedOrder(levels[i - 1], levels[i]) >= 0) refuse();
    function locate(v) {
        let l = 0, r = size;
        while(l < r){
            const m = l + r >>> 1;
            if (projectedOrder(levels[m], v) < 0) l = m + 1;
            else r = m;
        }
        return {
            index: l,
            on: l < size && !projectedOrder(v, levels[l])
        };
    }
    for (const e of edges){
        const n = 1 + (copies.get(e)?.length ?? 0), c = e.circle;
        const points = e.cuts.map((p)=>({
                p,
                t: position(e, p),
                turn: false
            }));
        if (c) {
            const a = position(e, e.trim?.start ?? at(e.a)), b = position(e, e.trim?.end ?? at(e.b));
            for (const k of [
                -1n,
                1n
            ]){
                const p = {
                    x: c.x,
                    y: c.y,
                    u: y ? 0n : k,
                    v: y ? k : 0n,
                    r: c.rr,
                    w: c.w
                };
                const t = position(e, p);
                if (auditCompare(a, t) < 0 && auditCompare(t, b) < 0) points.push({
                    p,
                    t,
                    turn: true
                });
            }
        }
        points.sort((a, b)=>auditCompare(a.t, b.t) || Number(a.turn) - Number(b.turn));
        const key = branchKey(e);
        let last;
        for(let i = 0; i < points.length; i++){
            const { p, t, turn } = points[i];
            if (i && !auditCompare(t, points[i - 1].t)) continue;
            const v = angularProjection(y, e, p, owners);
            const { index, on } = locate(v);
            if (on) {
                let row = endpoints.get(index);
                if (!row) endpoints.set(index, row = []);
                row.push(angularProjection(!y, e, p, owners));
            } else if (turn) {
                uses[index] = uses[index] - n;
                uses[index + 1] = uses[index + 1] + n;
            }
            const current = {
                v,
                index,
                on
            };
            if (last) {
                const d = projectedOrder(last.v, v);
                if (!d) {
                    if (c || (y ? e.dy : e.dx)) refuse();
                    uses[index] = uses[index] + n;
                    const end = index + (on ? 2 : 1);
                    uses[end] = uses[end] - n;
                } else {
                    const lo = d < 0 ? last : current, hi = d < 0 ? current : last;
                    const left = lo.index + Number(lo.on), right = hi.index;
                    uses[left] = uses[left] + n;
                    uses[right + 1] = uses[right + 1] - n;
                    if (left < right) {
                        const id = c ? key + ':' + Number(d < 0 === e.m > 0n) : key;
                        let list = occupied.get(id);
                        if (!list) occupied.set(id, list = []);
                        list.push([
                            left,
                            right
                        ]);
                    }
                }
            }
            last = current;
        }
    }
    for (const list of occupied.values()){
        list.sort((a, b)=>a[0] - b[0]);
        let end = 0;
        for (const [first, stop] of list){
            const start = Math.max(first, end);
            if (start >= stop) continue;
            spans[start] = spans[start] + 1;
            spans[stop] = spans[stop] - 1;
            end = stop;
        }
    }
    let active = 0, previous = 0, total = 0;
    for(let i = 0; i <= size; i++){
        total += uses[i];
        active += spans[i];
        let fence = i < size ? 1 + active : 0;
        const row = endpoints.get(i);
        if (row) {
            row.sort(projectedOrder);
            for(let j = 0; j < row.length; j++)if (!j || projectedOrder(row[j - 1], row[j])) fence++;
        }
        if (total < 0 || total + previous + fence > limit) refuse();
        previous = fence;
    }
}
export function slabLedger({ axis, cuts, adaptive, clippedPorts }, exponent, limit, edges, copies) {
    const y = axis === 1;
    const levels = cuts.map((x)=>{
        const [m, p] = cutDyadic(x);
        return {
            n: m << BigInt(Math.max(0, p - exponent)),
            d: 1n << BigInt(Math.max(0, exponent - p))
        };
    });
    if (clippedPorts && (adaptive || clippedPorts.length !== levels.length)) refuse();
    const initial = chargeSlabs(y, levels, limit, edges, copies, adaptive?.maxExtraCuts ?? 0, undefined, clippedPorts);
    function checkPartition(selected) {
        function fail() {
            const reason = 'invalid adaptive partition';
            throw new KJValidationError(reason, {
                status: 'refused',
                code: 'validation_failed',
                reason
            });
        }
        if (!adaptive || selected.length < cuts.length || selected.length - cuts.length > adaptive.maxExtraCuts) fail();
        let next = 0, previous;
        for (const h of selected){
            if ('n' in h && h.d <= 0n) fail();
            const v = 'projection' in h ? h.projection : {
                a: h.n,
                b: 0n,
                r: 0n,
                w: h.d
            };
            if (previous && projectedOrder(previous, v) >= 0) fail();
            previous = v;
            if (next < cuts.length && 'n' in h) {
                const [m, p] = cutDyadic(cuts[next]);
                const left = h.n << BigInt(Math.max(0, exponent - p));
                const right = h.d * m << BigInt(Math.max(0, p - exponent));
                if (left === right) next++;
            }
        }
        if (next !== cuts.length) fail();
    }
    function balanced() {
        let current = levels, run = initial;
        for(;;){
            const refined = run();
            if (!refined) {
                if (adaptive) {
                    checkPartition(current);
                    adaptive.blocks = current.length + 1;
                }
                return;
            }
            if (refined.length <= current.length) refuse();
            checkPartition(refined);
            current = refined;
            const remaining = adaptive.maxExtraCuts - (current.length - levels.length);
            run = chargeSlabs(y, current, limit, edges, copies, remaining);
        }
    }
    function budget(error) {
        return error instanceof KJValidationError && error.details?.reason === 'subdivision budget';
    }
    function rational(extra) {
        let selected;
        try {
            selected = planGaps(y, levels, limit, edges, copies, extra);
        } catch (failure) {
            if (!budget(failure)) throw failure;
            selected = planGaps(y, levels, limit, edges, copies, extra, true);
        }
        if (!selected.every((h)=>'n' in h)) refuse();
        checkPartition(selected);
        chargeSlabs(y, selected, limit, edges, copies, 0)();
        return selected.length + 1;
    }
    return ()=>{
        try {
            try {
                balanced();
                return;
            } catch (error) {
                if (!adaptive?.maxExtraCuts || !budget(error)) throw error;
                adaptive.blocks = rational(adaptive.maxExtraCuts);
            }
        } catch (failure) {
            const pending = failure instanceof RefineAngle || failure instanceof RetryDyadicOrder;
            if (!adaptive?.maxExtraCuts || !pending && !budget(failure) || !edges.some((e)=>e.circle)) throw failure;
            const selected = planGaps(y, levels, limit, edges, copies, adaptive.maxExtraCuts, true, true);
            checkPartition(selected);
            recountProjected(y, selected, limit, edges, copies);
            adaptive.blocks = selected.length + 1;
        }
    };
}
function chargeSlabs(y, levels, limit, edges, copies, remaining, fees, clippedPorts) {
    const base = new Int32Array(levels.length + 1).fill(limit);
    const fences = remaining ? new Uint32Array(levels.length) : undefined;
    function locate(v) {
        let l = 0, r = levels.length;
        while(l < r){
            const m = l + r >>> 1;
            if (side(v, levels[m]) > 0) l = m + 1;
            else r = m;
        }
        return l;
    }
    function take(row, k, n) {
        if (fees) return;
        if (row[k] < n) {
            if (!remaining || !edges.length) refuse();
            row[k] = -1;
            return;
        }
        row[k] = row[k] - n;
    }
    function both(row, k, n) {
        if (fees) {
            fees.toLeft[k] = fees.toLeft[k] + n;
            fees.toRight[k] = fees.toRight[k] + n;
        }
        take(row, k, n);
        take(row, k + 1, n);
    }
    const same = (p, q)=>!compare(coord(p, false), coord(q, false)) && !compare(coord(p, true), coord(q, true));
    const weight = (e)=>1 + (copies.get(e)?.length ?? 0);
    const starts = new Map();
    function charge(e, p, i) {
        const s = germ(e, p, y), n = weight(e);
        if (!s) both(base, i, n);
        else if (fees) {
            const fee = s > 0 ? fees.toRight : fees.toLeft;
            fee[i] = fee[i] + n;
        } else take(base, i + Number(s > 0), n);
    }
    for (const e of edges){
        const abs = (x)=>x < 0n ? -x : x;
        const pad = (abs(e.m) * (abs(e.dx) + abs(e.dy)) + 2n * e.n - 1n) / (2n * e.n);
        const x0 = y ? e.a.y : e.a.x, x1 = y ? e.b.y : e.b.x;
        const lo = (x0 < x1 ? x0 : x1) - pad, hi = (x0 > x1 ? x0 : x1) + pad;
        const first = locate({
            a: lo,
            b: 0n,
            r: 0n,
            w: 1n
        });
        if (first === levels.length) continue;
        if (!starts.has(first)) starts.set(first, []);
        starts.get(first).push({
            e,
            hi
        });
    }
    const active = new Map();
    for (const [i, h] of levels.entries()){
        const hits = [];
        for (const { e, hi } of starts.get(i) ?? [])active.set(e, hi);
        for (const [e, hi] of active){
            if (h.n > hi * h.d) {
                active.delete(e);
                continue;
            }
            const a = e.trim?.start ?? at(e.a), b = e.trim?.end ?? at(e.b);
            for (const p of roots(e, y, h)){
                if (e.circle && !covers(e, p)) continue;
                if (e.trim) {
                    const { owner } = e.trim;
                    if (owner.order(a, p) * owner.order(b, p) > 0) continue;
                }
                if (clippedPorts && (e.circle || weight(e) !== 1 || same(p, a) || same(p, b))) refuse();
                hits.push(coord(p, !y));
                if (!same(p, a) && !same(p, b)) charge(e, p, i);
            }
        }
        hits.sort(compare);
        let spans = 1;
        for(let j = 0; j < hits.length; j++)if (!j || compare(hits[j - 1], hits[j])) spans++;
        if (clippedPorts) {
            if (hits.length !== clippedPorts[i] || spans !== hits.length + 1) refuse();
            spans = Math.max(0, hits.length - 1);
        }
        if (fences) fences[i] = spans;
        both(base, i, spans);
    }
    for (const e of edges){
        const a = e.trim?.start ?? at(e.a), n = weight(e);
        const v = coord(a, y), k = locate(v);
        if (k < levels.length && !side(v, levels[k])) charge(e, a, k);
        else take(base, k, n);
    }
    return ()=>{
        const left = base.slice();
        for (const e of edges){
            const a = e.trim?.start ?? at(e.a), b = e.trim?.end ?? at(e.b), n = weight(e);
            for (const p of e.cuts){
                if (same(p, a) || same(p, b)) continue;
                const v = coord(p, y), k = locate(v);
                if (k === levels.length || side(v, levels[k])) take(left, k, n);
                else if (!e.circle && !(y ? e.dy : e.dx)) both(left, k, n);
            }
        }
        if (fees) return;
        const groups = new Map();
        for(let i = 0; i < left.length; i++)if (left[i] < 0) {
            if (groups.size >= remaining) refuse();
            groups.set(i, []);
        }
        if (!groups.size) return;
        for (const e of edges){
            const count = weight(e);
            for (const p of e.cuts){
                const v = coord(p, y), k = locate(v);
                const vote = count === 1 ? p : {
                    point: p,
                    count
                };
                groups.get(k)?.push(vote);
                if (k < levels.length && !side(v, levels[k])) groups.get(k + 1)?.push(vote);
            }
        }
        const refined = [];
        for(let i = 0; i <= levels.length; i++){
            const group = groups.get(i);
            if (group) refined.push(separator(group, y, fences[i - 1] ?? 0, fences[i] ?? 0));
            if (i < levels.length) refined.push(levels[i]);
        }
        return refined;
    };
}
