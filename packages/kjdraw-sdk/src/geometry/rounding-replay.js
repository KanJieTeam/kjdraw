// Generated from rounding-replay.ts by scripts/build-typescript.mjs. Do not edit directly.
import { checkLinearCells } from './rounding-cells.js';
import { dyadic } from './planar-certificate.js';
const abs = (n)=>n < 0n ? -n : n;
const sign = (n)=>n < 0n ? -1 : n > 0n ? 1 : 0;
const diff = (a, b)=>[
        a[0] - b[0],
        a[1] - b[1]
    ];
const det = (a, b)=>a[0] * b[1] - a[1] * b[0];
const dot = (a, b)=>a[0] * b[0] + a[1] * b[1];
const equal = (a, b)=>a[0] === b[0] && a[1] === b[1];
const refuse = (reason)=>({
        status: 'refused',
        reason
    });
function gcd(a, b) {
    a = abs(a);
    while(b)[a, b] = [
        b,
        a % b
    ];
    return a;
}
function bound(n, d) {
    const divisor = gcd(n, d);
    return {
        n: String(n / divisor),
        d: String(d / divisor)
    };
}
function radicalSign(x, y, r) {
    if (!r || !y) return sign(x);
    if (!x || sign(x) === sign(y)) return sign(y);
    return sign(x) * sign(x * x - y * y * r);
}
function contact([a, b, c], [d, e, f]) {
    if (!b && !c) {
        if (a) return false;
        return d <= 0n || d + e + f <= 0n || e < 0n && e + 2n * f > 0n && 4n * d * f <= e * e;
    }
    if (!c) {
        if (b < 0n) {
            a = -a;
            b = -b;
        }
        return a <= 0n && -a <= b && d * b * b - e * a * b + f * a * a <= 0n;
    }
    if (c < 0n) {
        a = -a;
        b = -b;
        c = -c;
    }
    const r = b * b - 4n * a * c;
    if (r < 0n) return false;
    const m = 2n * c;
    for (const s of [
        -1n,
        1n
    ]){
        if (radicalSign(-b, s, r) < 0 || radicalSign(-b - m, s, r) > 0) continue;
        if (radicalSign(d * m * m - e * m * b + f * (b * b + r), s * (e * m - 2n * f * b), r) <= 0) return true;
    }
    return false;
}
export function checkReplayMotion(p, q, edges) {
    return motionConflict(p, q, edges) === undefined;
}
function motionConflict(p, q, edges) {
    const delta = q.map((x, i)=>diff(x, p[i]));
    function polynomial(i, j, k, product) {
        const u = diff(p[j], p[i]), v = diff(p[k], p[i]);
        const a = diff(delta[j], delta[i]), b = diff(delta[k], delta[i]);
        return [
            product(u, v),
            product(u, b) + product(a, v),
            product(a, b)
        ];
    }
    const incident = p.map(()=>[]);
    for (const { from, to } of edges){
        incident[from].push(to);
        incident[to].push(from);
    }
    for (const [i, row] of incident.entries()){
        for(let j = 0; j < i; j++)if (contact([
            0n,
            0n,
            0n
        ], polynomial(i, j, j, dot))) return [
            i,
            j
        ];
        for (const [j, u] of row.entries())for(let k = 0; k < j; k++){
            const turn = polynomial(i, u, row[k], det);
            if (turn.some(Boolean) && contact(turn, [
                0n,
                0n,
                0n
            ])) return [
                i,
                u,
                row[k]
            ];
        }
        for (const { from, to } of edges){
            if (from === i || to === i) continue;
            if (contact(polynomial(i, from, to, det), polynomial(i, from, to, dot))) return [
                i,
                from,
                to
            ];
        }
    }
}
function report(graph, p, q, scale) {
    let sum = 0n, largest = 0n, area = 0n;
    for (const [i, x] of p.entries()){
        const [u, v] = diff(x, q[i]);
        const cost = abs(u) + abs(v);
        sum += cost;
        if (cost > largest) largest = cost;
    }
    for (const { from, to } of graph.edges){
        const strip = [
            p[from],
            p[to],
            q[to],
            q[from]
        ];
        for (const [i, x] of strip.entries()){
            area += abs(det(diff(strip[(i + 1) % 4], x), diff(strip[(i + 2) % 4], x)));
        }
    }
    return {
        status: 'verified_checked',
        cumulativeDistanceUpper: bound(sum, scale),
        maxDistanceUpper: bound(largest, scale),
        symmetricDifferenceUpper: bound(area, 4n * scale * scale)
    };
}
function neighbors(x) {
    if (x === 0) return [
        -Number.MIN_VALUE,
        Number.MIN_VALUE
    ];
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, x);
    const bits = view.getBigUint64(0), step = x < 0 ? -1n : 1n;
    view.setBigUint64(0, bits - step);
    const lower = view.getFloat64(0);
    view.setBigUint64(0, bits + step);
    return [
        lower,
        view.getFloat64(0)
    ];
}
export function checkRoundingReplay(graph, contours, tolerance, budget) {
    const { points, edges, loops, exponent } = graph;
    if (points.length > 64 || edges.length > 128 || !Number.isInteger(exponent) || exponent < -1074 || exponent > 0 || !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1e-2 || budget !== 'boundary' && budget !== 'cumulative') return refuse('replay-budget');
    if (!Array.isArray(contours) || contours.length !== loops.length) return refuse('ring-count');
    let power = Math.min(exponent, dyadic(tolerance)[1]), total = 0;
    for (const ring of [
        ...graph.sources,
        ...contours
    ]){
        if (ring?.closed !== true || !Array.isArray(ring.vertices) || ring.vertices.length < 3 || (total += ring.vertices.length) > 192) return refuse('ring-shape');
        for (const v of ring.vertices){
            if (!Array.isArray(v?.point) || v.point.length !== 3 || v.point[2] !== 0 || v.bulge !== undefined && v.bulge !== 0) return refuse('straight-xy');
            for (const x of v.point){
                if (!Number.isFinite(x) || Math.abs(x) > 1e9) return refuse('coordinate');
                power = Math.min(power, dyadic(x)[1]);
            }
        }
    }
    let denominator = 1n;
    for (const p of points){
        const w = BigInt(p.w);
        if (BigInt(p.u) || BigInt(p.v) || w <= 0n) return refuse('rational-points-required');
        for (const x of [
            p.x,
            p.y
        ]){
            const divisor = w / gcd(BigInt(x), w);
            denominator *= divisor / gcd(denominator, divisor);
            if (denominator.toString(2).length > 4096) return refuse('denominator-budget');
        }
    }
    const scale = denominator << BigInt(-power);
    const lift = (x)=>{
        const [m, e] = dyadic(x);
        return m * denominator << BigInt(e - power);
    };
    const unit = denominator << BigInt(exponent - power);
    const p = points.map(({ x, y, w })=>[
            BigInt(x) * unit / BigInt(w),
            BigInt(y) * unit / BigInt(w)
        ]);
    if (!checkLinearCells(graph, p, lift)) return refuse('source-cells');
    const within = (x)=>{
        const [lower, upper] = neighbors(x);
        const lo = dyadic(lower), hi = dyadic(upper);
        const k = Math.min(power, lo[1], hi[1]);
        const left = lo[0] * denominator << BigInt(lo[1] - k);
        const right = hi[0] * denominator << BigInt(hi[1] - k);
        return (value)=>{
            const n = value << BigInt(power - k);
            return left < n && n < right;
        };
    };
    const actual = contours.map((ring)=>ring.vertices.map(({ point: [x, y] })=>{
            const horizontal = within(x), vertical = within(y);
            return {
                xy: [
                    lift(x),
                    lift(y)
                ],
                fits: (a)=>horizontal(a[0]) && vertical(a[1])
            };
        }));
    const rows = loops.map((loop, index)=>{
        const ids = loop.map((id)=>edges[id].from);
        const options = [];
        for (const [ring, vertices] of actual.entries()){
            const input = contours[ring];
            if (vertices.length !== ids.length || 'hole' in input && input.hole !== graph.holes[index]) continue;
            for(let start = 0; start < ids.length; start++){
                const at = (i)=>vertices[(i + start) % ids.length];
                if (ids.every((id, i)=>at(i).fits(p[id]))) options.push({
                    ring,
                    target: ids.map((_, i)=>at(i).xy)
                });
            }
        }
        return {
            ids,
            options
        };
    }).sort((a, b)=>a.options.length - b.options.length);
    if (rows.some((row)=>!row.options.length)) return refuse('no-oriented-bracket-match');
    const limit = lift(tolerance);
    const charged = new Map();
    const priced = rows.map(({ ids, options }, row)=>{
        const local = options.length > 1 && new Set(ids).size === ids.length ? {
            source: ids.map((id)=>p[id]),
            edges: ids.map((_, from)=>({
                    from,
                    to: (from + 1) % ids.length
                }))
        } : undefined;
        const first = ids.map((id, offset)=>{
            if (charged.has(id)) return false;
            charged.set(id, {
                row,
                offset
            });
            return true;
        });
        const choices = options.flatMap(({ ring, target })=>{
            let cost = 0n;
            for (const [j, id] of ids.entries()){
                if (!first[j]) continue;
                const [dx, dy] = diff(target[j], p[id]);
                const distance = abs(dx) + abs(dy);
                if (distance > limit) return [];
                cost += distance;
            }
            if (local && !checkReplayMotion(local.source, target, local.edges)) return [];
            return [
                {
                    ring,
                    target,
                    cost
                }
            ];
        });
        choices.sort((a, b)=>a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0);
        return {
            ids,
            choices
        };
    });
    if (priced.some((row)=>!row.choices.length)) return refuse('unverified-replay');
    let minimum = 0n;
    const column = new Map();
    for (const { choices } of priced){
        const floor = choices[0].cost;
        minimum += floor;
        for (const { ring, cost } of choices){
            const prior = column.get(ring);
            if (prior === undefined || cost - floor < prior) column.set(ring, cost - floor);
        }
    }
    if (column.size !== priced.length) return refuse('unverified-replay');
    for (const cost of column.values())minimum += cost;
    function residual(row, choice) {
        return choice.cost - row.choices[0].cost - column.get(choice.ring);
    }
    const used = new Set();
    let result;
    let steps = 8192, checks = 128, ambiguous = false;
    function witness(id, xy) {
        const { row, offset } = charged.get(id);
        const source = priced[row];
        let alternate;
        for (const choice of source.choices){
            if (equal(choice.target[offset], xy)) continue;
            const price = residual(source, choice);
            if (alternate === undefined || price < alternate) alternate = price;
        }
        return {
            id,
            xy,
            alternate,
            mask: 1n << BigInt(row)
        };
    }
    const blocked = [];
    function conflicts(assigned, spent) {
        let reserved = 0n, floor = spent;
        return blocked.some((contact)=>{
            let least, rows = 0n;
            for (const { id, xy, alternate, mask } of contact){
                const actual = assigned.get(id);
                if (actual) {
                    if (!equal(actual, xy)) return false;
                } else if (alternate !== undefined) {
                    rows |= mask;
                    if (least === undefined || alternate < least) least = alternate;
                }
            }
            if (least === undefined) return true;
            if (budget !== 'cumulative' || !least) return false;
            if (reserved & rows) return spent + least > limit;
            reserved |= rows;
            floor += least;
            return floor > limit;
        });
    }
    function visit(i, assigned, spent) {
        if (ambiguous || --steps < 0 || checks < 0) return;
        if (blocked.length && conflicts(assigned, spent)) return;
        const row = priced[i];
        if (row) {
            for (const choice of row.choices){
                const { ring, target } = choice;
                if (used.has(ring)) continue;
                const bound = spent + residual(row, choice);
                if (budget === 'cumulative' && bound > limit) continue;
                const next = new Map(assigned);
                let consistent = true;
                for (const [j, id] of row.ids.entries()){
                    const prev = next.get(id);
                    if (prev && !equal(prev, target[j])) {
                        consistent = false;
                        break;
                    }
                    next.set(id, target[j]);
                }
                if (!consistent) continue;
                used.add(ring);
                visit(i + 1, next, bound);
                used.delete(ring);
                if (ambiguous || steps < 0 || checks < 0) return;
            }
            return;
        }
        if (--checks < 0) return;
        const q = p.map((_, j)=>assigned.get(j));
        let sum = 0n;
        for (const [j, x] of q.entries()){
            const [dx, dy] = diff(x, p[j]);
            const cost = abs(dx) + abs(dy);
            sum += cost;
            if (cost > limit || budget === 'cumulative' && sum > limit) return;
        }
        const failure = motionConflict(p, q, edges);
        if (failure) {
            blocked.push(failure.map((id)=>witness(id, q[id])));
            return;
        }
        if (result) ambiguous = true;
        else result = report(graph, p, q, scale);
    }
    visit(0, new Map(), minimum);
    if (steps < 0 || checks < 0) return refuse('replay-budget');
    if (ambiguous) return refuse('ambiguous-replay');
    return result ?? refuse('unverified-replay');
}
