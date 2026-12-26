// Generated from arc-certificate.ts by scripts/build-typescript.mjs. Do not edit directly.
import { deepFreeze } from '../utils.js';
export const sign = (n)=>n < 0n ? -1 : n > 0n ? 1 : 0;
export function radical(a, b, r) {
    if (!b || !r) return sign(a);
    if (!a || sign(a) === sign(b)) return sign(b);
    return sign(a) * sign(a * a - b * b * r);
}
export function compare(l, h) {
    const a = l.a * h.w - h.a * l.w, b = l.b * h.w, c = -h.b * l.w;
    const t = radical(a, b, l.r);
    if (!c || !h.r) return t;
    if (!t || t === sign(c)) return sign(c);
    return t * radical(a * a + b * b * l.r - c * c * h.r, 2n * a * b, l.r);
}
export function floorRoot(n) {
    if (!n) return 0n;
    let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
    for(;;){
        const y = x + n / x >> 1n;
        if (y >= x) return x;
        x = y;
    }
}
function separationBits(l, h) {
    const length = (n)=>n.toString(2).length;
    const term = (b, r)=>b && r ? length(b) + Math.ceil(length(r) / 2) : 0;
    const e = 2 + Math.max(length(l.a * h.w - h.a * l.w), term(l.b * h.w, l.r), term(h.b * l.w, h.r));
    return 4n * BigInt(e);
}
export function between(l, h) {
    let bits = 0n, limit;
    for(;;){
        const bound = (p, upper)=>{
            if (!p.b || !p.r) return p.a << bits;
            const n = floorRoot(p.r << 2n * bits);
            return (p.a << bits) + p.b * (n + (p.b > 0n === upper ? 1n : 0n));
        };
        const a = bound(l, true), b = bound(h, false);
        if (a * h.w < b * l.w) return {
            x: a + b,
            d: l.w + h.w << bits
        };
        if (!bits && compare(l, h) >= 0) return undefined;
        if (bits === 256n) limit = separationBits(l, h);
        if (limit !== undefined && bits >= limit) return undefined;
        bits = bits ? bits * 2n : 16n;
        if (limit !== undefined && bits > limit) bits = limit;
    }
}
export function piece(a, b, ring, m, n) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const e = {
        a,
        b,
        dx,
        dy,
        ring,
        m,
        n
    };
    if (m) {
        const s = m < 0n ? -1n : 1n, w = s * 4n * m * n, k = s * (n * n - m * m);
        const x = (a.x + b.x) * w / 2n - k * dy, y = (a.y + b.y) * w / 2n + k * dx;
        const c = 2n * (x * a.x + y * a.y) - w * (a.x * a.x + a.y * a.y);
        e.circle = {
            x,
            y,
            w,
            c,
            rr: x * x + y * y - w * c
        };
    }
    return e;
}
export const at = (a)=>({
        ...a,
        u: 0n,
        v: 0n,
        r: 0n,
        w: 1n
    });
export function endpoint(e, p) {
    return [
        e.a,
        e.b
    ].some((a)=>!radical(p.x - a.x * p.w, p.u, p.r) && !radical(p.y - a.y * p.w, p.v, p.r));
}
export function covers(e, p) {
    const x = p.x - e.a.x * p.w, y = p.y - e.a.y * p.w;
    if (e.circle) return sign(e.m) * radical(e.dx * y - e.dy * x, e.dx * p.v - e.dy * p.u, p.r) <= 0;
    const a = e.dx * x + e.dy * y, b = e.dx * p.u + e.dy * p.v;
    return radical(a, b, p.r) >= 0 && radical(a - (e.dx * e.dx + e.dy * e.dy) * p.w, b, p.r) <= 0;
}
export function overlaps(e, f) {
    const interior = (a, b)=>[
            a.a,
            a.b
        ].some((v)=>covers(b, at(v)) && !endpoint(b, at(v)));
    if (interior(e, f) || interior(f, e)) return true;
    if (!endpoint(f, at(e.a)) || !endpoint(f, at(e.b))) return false;
    return covers(f, {
        x: (e.a.x + e.b.x) * e.n + e.m * e.dy,
        y: (e.a.y + e.b.y) * e.n - e.m * e.dx,
        w: 2n * e.n,
        u: 0n,
        v: 0n,
        r: 0n
    });
}
export function intersections(e, f) {
    if (!e.circle && f.circle) return intersections(f, e);
    let l = -f.dy, h = f.dx, m = -l * f.a.x - h * f.a.y;
    const a = e.circle, b = f.circle;
    if (!a) {
        const den = l * e.dx + h * e.dy, t = -(l * e.a.x + h * e.a.y + m);
        if (!den) return t ? [] : undefined;
        const s = den < 0n ? -1n : 1n;
        return [
            {
                x: s * (e.a.x * den + t * e.dx),
                y: s * (e.a.y * den + t * e.dy),
                w: s * den,
                u: 0n,
                v: 0n,
                r: 0n
            }
        ];
    }
    if (b) {
        l = 2n * (a.x * b.w - b.x * a.w);
        h = 2n * (a.y * b.w - b.y * a.w);
        m = b.c * a.w - a.c * b.w;
        if (!l && !h) return m ? [] : undefined;
    }
    const z = l * l + h * h, t = l * a.x + h * a.y + m * a.w, r = a.rr * z - t * t;
    if (r < 0n) return [];
    return (r ? [
        -1n,
        1n
    ] : [
        0n
    ]).map((s)=>({
            x: a.x * z - l * t,
            y: a.y * z - h * t,
            u: -h * s,
            v: l * s,
            r,
            w: a.w * z
        }));
}
export function slice(e, x, d, hits) {
    const a = e.circle, ring = e.ring;
    if (!a) {
        const t = x - e.a.x * d;
        if (sign(t) === sign(x - e.b.x * d)) return;
        const s = e.dx < 0n ? -1n : 1n;
        hits.push({
            edge: e,
            a: s * (e.a.y * e.dx * d + t * e.dy),
            w: s * e.dx * d,
            b: 0n,
            r: 0n,
            ring,
            delta: sign(e.dx)
        });
        return;
    }
    const r = a.rr * d * d - (a.w * x - a.x * d) ** 2n;
    if (r <= 0n) return;
    for (const v of [
        -1n,
        1n
    ]){
        const p = {
            x: x * a.w,
            y: a.y * d,
            u: 0n,
            v,
            r,
            w: a.w * d
        };
        if (covers(e, p)) hits.push({
            edge: e,
            a: p.y,
            b: v,
            r,
            w: p.w,
            ring,
            delta: -sign(v) * sign(e.m)
        });
    }
}
const bits = 192n;
const scale = 1n << bits;
const min = (a, b)=>a < b ? a : b;
const max = (a, b)=>a > b ? a : b;
const down = (n, d)=>n / d - (n % d < 0n ? 1n : 0n);
const up = (n, d)=>-down(-n, d);
function enclose({ a, b, r, w }) {
    const n = b * b * r * scale * scale;
    const t = floorRoot(n), u = t * t === n ? t : t + 1n;
    return {
        lo: down(a * scale + (b < 0n ? -u : t), w),
        hi: up(a * scale + (b < 0n ? -t : u), w)
    };
}
function stationary(p, q) {
    const c = p.edge.circle, d = q.edge.circle;
    if (!c) return d ? stationary(q, p) : undefined;
    if (!d) {
        const { dx, dy } = q.edge, length = dx * dx + dy * dy;
        return {
            a: c.x * length,
            b: -p.b * BigInt(sign(dx)) * dy,
            r: c.rr * length,
            w: c.w * length
        };
    }
    const s = p.b * q.b;
    const w = c.w * c.w * d.rr - d.w * d.w * c.rr;
    if (!w) {
        if (s > 0n) return;
        return {
            a: c.x * d.w + d.x * c.w,
            b: 0n,
            r: 0n,
            w: 2n * c.w * d.w
        };
    }
    const t = w < 0n ? -1n : 1n;
    return {
        a: t * (c.x * c.w * d.rr - d.x * d.w * c.rr),
        b: t * s * (c.x * d.w - d.x * c.w),
        r: c.rr * d.rr,
        w: t * w
    };
}
function ordinate(hit, x) {
    const { circle: c, dx, dy, a } = hit.edge;
    if (!c) {
        const dir = BigInt(sign(dx)), w = dir * dx;
        const y = (v)=>a.y * scale * w + (v - a.x * scale) * dy * dir;
        const l = y(x.lo), r = y(x.hi);
        return {
            lo: down(min(l, r), w),
            hi: up(max(l, r), w)
        };
    }
    const u = c.w * x.lo - c.x * scale, v = c.w * x.hi - c.x * scale;
    const rr = c.rr * scale * scale;
    const lo = floorRoot(max(0n, rr - max(u * u, v * v)));
    const n = rr - (u <= 0n && v >= 0n ? 0n : min(u * u, v * v));
    const t = floorRoot(max(0n, n)), hi = t * t === n ? t : t + 1n;
    return {
        lo: down(c.y * scale + (hit.b < 0n ? -hi : lo), c.w),
        hi: up(c.y * scale + (hit.b < 0n ? -lo : hi), c.w)
    };
}
function separation(bottom, top, l, r) {
    const at = (x)=>{
        const bound = enclose(x);
        return ordinate(top, bound).hi - ordinate(bottom, bound).lo;
    };
    const d = max(at(l), at(r)), t = stationary(bottom, top);
    return t && compare(l, t) < 0 && compare(t, r) < 0 ? max(d, at(t)) : d;
}
function rectangleDistanceSquared(e, x, y) {
    const { dx, dy, a } = e;
    const length = dx * dx + dy * dy;
    let bound = 0n;
    for (const u of [
        x.lo,
        x.hi
    ])for (const v of [
        y.lo,
        y.hi
    ]){
        const X = u - a.x * scale, Y = v - a.y * scale;
        const dot = X * dx + Y * dy;
        let d;
        if (e.circle || dot <= 0n) d = X * X + Y * Y;
        else if (dot >= length * scale) d = (X - dx * scale) ** 2n + (Y - dy * scale) ** 2n;
        else d = up((X * dy - Y * dx) ** 2n, length);
        bound = max(bound, d);
    }
    return bound;
}
function cellBand(hits, k, edges, l, r) {
    const bottom = hits[k - 1], top = hits[k];
    const height = separation(bottom, top, l, r);
    const side = bottom.ring >= 2;
    if (side !== top.ring >= 2) return {
        source: height,
        output: height
    };
    let other;
    for(let j = k - 1; j >= 0; j--)if (hits[j].ring >= 2 !== side) {
        other = separation(hits[j], top, l, r);
        break;
    }
    for(let j = k; j < hits.length; j++)if (hits[j].ring >= 2 !== side) {
        const d = separation(bottom, hits[j], l, r);
        other = other === undefined ? d : min(d, other);
        break;
    }
    const x = {
        lo: enclose(l).lo,
        hi: enclose(r).hi
    };
    const y = {
        lo: ordinate(bottom, x).lo,
        hi: ordinate(top, x).hi
    };
    let square = other === undefined ? undefined : other * other;
    for (const edge of edges)if (edge.ring >= 2 !== side) {
        const d = rectangleDistanceSquared(edge, x, y);
        square = square === undefined ? d : min(square, d);
    }
    if (square === undefined) return;
    const q = floorRoot(square);
    const upper = q * q === square ? q : q + 1n;
    return side ? {
        source: upper,
        output: height
    } : {
        source: height,
        output: upper
    };
}
function cellArea(bottom, top, l, r) {
    const extent = (x)=>{
        const a = ordinate(bottom, x), b = ordinate(top, x);
        return {
            x,
            lo: max(0n, b.lo - a.hi),
            hi: max(0n, b.hi - a.lo)
        };
    };
    let lo = 0n, hi = 0n, remaining = 48;
    const add = (a, b, depth)=>{
        const low = min(a.lo, b.lo), high = max(a.hi, b.hi);
        if (remaining && b.x.lo - a.x.hi > 1n && (depth < 2 || high > 3n * min(a.hi, b.hi))) {
            const mid = a.x.hi + b.x.lo >> 1n;
            const m = extent({
                lo: mid,
                hi: mid
            });
            if (depth < 2 || high > 2n * m.hi) {
                remaining--;
                add(a, m, depth + 1);
                add(m, b, depth + 1);
                return;
            }
        }
        lo += low * max(0n, b.x.lo - a.x.hi);
        hi += high * (b.x.hi - a.x.lo);
    };
    const a = extent(enclose(l)), b = extent(enclose(r));
    const x = stationary(bottom, top);
    if (x && compare(l, x) < 0 && compare(x, r) < 0) {
        const m = extent(enclose(x));
        add(a, m, 0);
        add(m, b, 0);
    } else add(a, b, 0);
    return {
        lo,
        hi
    };
}
export function checkCurvedCells(op, rings, lift, dyadic, exponent) {
    let slabs = 0;
    const decline = (reason)=>({
            status: 'unverified',
            reason,
            slabs,
            checksPassed: [],
            omitted: [
                'exact-set-equivalence'
            ]
        });
    const edges = [], xs = [];
    for (const [ring, r] of rings.entries()){
        const points = r.vertices.map(({ point: [x, y] })=>({
                x: lift(x),
                y: lift(y)
            }));
        if (new Set(points.map((p)=>p.x + ',' + p.y)).size !== points.length) return decline('repeated-vertex');
        for (const [i, a] of points.entries()){
            const [k, t] = dyadic(r.vertices[i].bulge ?? 0);
            const e = piece(a, points[(i + 1) % points.length], ring, k << BigInt(Math.max(t, 0)), 1n << BigInt(Math.max(-t, 0)));
            edges.push(e);
            xs.push({
                a: a.x,
                b: 0n,
                r: 0n,
                w: 1n
            });
            const c = e.circle;
            if (c) for (const b of [
                -1n,
                1n
            ])xs.push({
                a: c.x,
                b,
                r: c.rr,
                w: c.w
            });
        }
    }
    for (const [i, e] of edges.entries()){
        for(let j = 0; j < i; j++){
            const f = edges[j], same = f.ring === e.ring, outputs = f.ring >= 2 && e.ring >= 2;
            const roots = intersections(e, f);
            if (!roots) {
                if ((same || outputs) && overlaps(e, f)) return decline('coincident-boundary');
                continue;
            }
            for (const p of roots){
                if (!covers(e, p) || !covers(f, p)) continue;
                if (same && !(endpoint(e, p) && endpoint(f, p))) return decline('self-intersection');
                if (outputs && (!e.circle && !f.circle || roots.length === 2) && !endpoint(e, p) && !endpoint(f, p)) return decline('crossed-output');
                xs.push({
                    a: p.x,
                    b: p.u,
                    r: p.r,
                    w: p.w
                });
            }
        }
    }
    xs.sort(compare);
    const seen = new Set();
    let cells = 0, lower = 0n, upper = 0n;
    let sourceBand = 0n, outputBand = 0n, witnesses = 0, bandBudget = 131072;
    for(let i = 1; i < xs.length; i++){
        const l = xs[i - 1], r = xs[i];
        if (!compare(l, r)) continue;
        const probe = between(l, r);
        if (!probe) return decline('isolation-budget');
        const hits = [];
        for (const e of edges)slice(e, probe.x, probe.d, hits);
        hits.sort(compare);
        let a = false, b = false, winding = 0;
        for(let k = 0; k < hits.length;){
            const current = hits[k];
            do {
                const h = hits[k++];
                if (!seen.has(h.ring)) {
                    const ring = rings[h.ring];
                    if (h.ring >= 2 && 'hole' in ring && ring.hole !== h.delta < 0) return decline('inconsistent-hole');
                    seen.add(h.ring);
                }
                if (!h.ring) a = !a;
                else if (h.ring === 1) b = !b;
                else winding += h.delta;
            }while (k < hits.length && !compare(current, hits[k]))
            const filled = op === 'union' ? a || b : op === 'intersection' ? a && b : a && !b;
            if (winding !== Number(filled)) {
                if (winding !== 0 && winding !== 1) return decline('invalid-winding');
                if (k === hits.length) return decline('open-boundary');
                if (++cells > 4096) return decline('difference-budget');
                const area = cellArea(current, hits[k], l, r);
                if (area.hi <= 0n || area.hi < area.lo) return decline('invalid-enclosure');
                if (rings.length > 2 && witnesses === cells - 1 && edges.length + hits.length <= bandBudget) {
                    bandBudget -= edges.length + hits.length;
                    const band = cellBand(hits, k, edges, l, r);
                    if (band) {
                        sourceBand = max(sourceBand, band.source);
                        outputBand = max(outputBand, band.output);
                        witnesses++;
                    }
                }
                lower += area.lo;
                upper += area.hi;
            }
        }
        if (a || b || winding) return decline('open-boundary');
        slabs++;
    }
    if (seen.size !== rings.length) return decline('degenerate-ring');
    if (cells) {
        let power = 2 * (exponent - Number(bits));
        while(!((upper | lower) & 1n)){
            lower >>= 1n;
            upper >>= 1n;
            power++;
        }
        const differenceBand = witnesses === cells ? {
            sourceCoefficient: sourceBand.toString(),
            outputCoefficient: outputBand.toString(),
            exponent: exponent - Number(bits)
        } : undefined;
        return deepFreeze({
            status: 'unverified',
            reason: 'cell-disagreement',
            slabs,
            checksPassed: [
                'simple-line-arc-rings',
                'exact-quadratic-order',
                'symmetric-difference-area-enclosure',
                ...differenceBand ? [
                    'difference-cell-boundary-bands'
                ] : []
            ],
            omitted: [
                'exact-set-equivalence',
                'topology-equivalence',
                'boundary-distance',
                'dxf-readback',
                'formal-proof'
            ],
            ...differenceBand ? {
                differenceBand
            } : {},
            differenceArea: {
                lowerCoefficient: lower.toString(),
                upperCoefficient: upper.toString(),
                exponent: power,
                cells
            }
        });
    }
    return deepFreeze({
        status: 'verified_exact',
        slabs,
        checksPassed: [
            'simple-line-arc-rings',
            'exact-quadratic-order',
            'exact-open-cells',
            'regularized-set-equivalence'
        ],
        omitted: [
            'symbolic-area',
            'reported-floating-area',
            'pre-binary64-source',
            'dxf-readback',
            'formal-proof'
        ],
        symmetricDifferenceAreaBound: 0
    });
}
