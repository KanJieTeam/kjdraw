// Generated from arc-certificate.ts by scripts/build-typescript.mjs. Do not edit directly.
import { deepFreeze } from '../utils.js';
const sign = (n)=>n < 0n ? -1 : n > 0n ? 1 : 0;
function radical(a, b, r) {
    if (!b || !r) return sign(a);
    if (!a || sign(a) === sign(b)) return sign(b);
    return sign(a) * sign(a * a - b * b * r);
}
function compare(l, h) {
    const a = l.a * h.w - h.a * l.w, b = l.b * h.w, c = -h.b * l.w;
    const t = radical(a, b, l.r);
    if (!c || !h.r) return t;
    if (!t || t === sign(c)) return sign(c);
    return t * radical(a * a + b * b * l.r - c * c * h.r, 2n * a * b, l.r);
}
function floorRoot(n) {
    if (!n) return 0n;
    let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
    for(;;){
        const y = x + n / x >> 1n;
        if (y >= x) return x;
        x = y;
    }
}
function between(l, h) {
    for(let bits = 0n; bits <= 16384n; bits = bits ? bits * 2n : 16n){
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
    }
}
function piece(a, b, ring, m, n) {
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
const at = (a)=>({
        ...a,
        u: 0n,
        v: 0n,
        r: 0n,
        w: 1n
    });
function endpoint(e, p) {
    return [
        e.a,
        e.b
    ].some((a)=>!radical(p.x - a.x * p.w, p.u, p.r) && !radical(p.y - a.y * p.w, p.v, p.r));
}
function covers(e, p) {
    const x = p.x - e.a.x * p.w, y = p.y - e.a.y * p.w;
    if (e.circle) return sign(e.m) * radical(e.dx * y - e.dy * x, e.dx * p.v - e.dy * p.u, p.r) <= 0;
    const a = e.dx * x + e.dy * y, b = e.dx * p.u + e.dy * p.v;
    return radical(a, b, p.r) >= 0 && radical(a - (e.dx * e.dx + e.dy * e.dy) * p.w, b, p.r) <= 0;
}
function overlaps(e, f) {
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
function intersections(e, f) {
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
function slice(e, x, d, hits) {
    const a = e.circle, ring = e.ring;
    if (!a) {
        const t = x - e.a.x * d;
        if (sign(t) === sign(x - e.b.x * d)) return;
        const s = e.dx < 0n ? -1n : 1n;
        hits.push({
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
            a: p.y,
            b: v,
            r,
            w: p.w,
            ring,
            delta: -sign(v) * sign(e.m)
        });
    }
}
export function checkCurvedCells(op, rings, lift, dyadic) {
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
            if (winding !== Number(filled)) return decline('cell-disagreement');
        }
        if (a || b || winding) return decline('open-boundary');
        slabs++;
    }
    if (seen.size !== rings.length) return decline('degenerate-ring');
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
