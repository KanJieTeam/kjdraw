// Generated from network-order.ts by scripts/build-typescript.mjs. Do not edit directly.
import { between as propose } from './arc-certificate.js';
import { KJValidationError } from '../errors.js';
function fail(reason) {
    throw new KJValidationError('Network order refused: ' + reason, {
        status: 'refused',
        code: 'validation_failed',
        reason
    });
}
export function sign(x) {
    return Number(x > 0n) - Number(x < 0n);
}
export function radical(a, b, r) {
    if (r < 0n) fail('negative radicand');
    if (!b || !r) return sign(a);
    if (b > 0n) return a >= 0n ? 1 : sign(b * b * r - a * a);
    return a <= 0n ? -1 : sign(a * a - b * b * r);
}
export function compare(l, h) {
    if (l.w <= 0n || h.w <= 0n || l.r < 0n || h.r < 0n) fail('invalid order operand');
    const a = l.a * h.w - h.a * l.w;
    if (!l.b || !l.r) return radical(a, -h.b * l.w, h.r);
    if (!h.b || !h.r) return radical(a, l.b * h.w, l.r);
    const b = l.b * h.w, c = -h.b * l.w;
    if (l.r === h.r) return radical(a, b + c, l.r);
    const x = b * b * l.r, y = c * c * h.r;
    const u = sign(b) === sign(c) ? sign(b) : sign(b) * sign(x - y);
    if (!u) return sign(a);
    if (!a || sign(a) === u) return u;
    return u * radical(x + y - a * a, sign(b) === sign(c) ? 2n : -2n, x * y);
}
export function between(l, h) {
    const q = propose(l, h);
    if (!q) return undefined;
    const p = {
        a: q.x,
        b: 0n,
        r: 0n,
        w: q.d
    };
    if (compare(l, p) >= 0 || compare(p, h) >= 0) fail('probe outside open slab');
    return q;
}
export function position(s, p) {
    const c = s.circle;
    if (!c) {
        const k = (s.dx || s.dy) > 0n ? 1n : -1n;
        return {
            a: k * (s.dx ? p.x : p.y),
            b: k * (s.dx ? p.u : p.v),
            r: p.r,
            w: p.w
        };
    }
    const ax = c.w * s.a.x - c.x, ay = c.w * s.a.y - c.y;
    const side = radical(c.w * p.x - c.x * p.w, c.w * p.u, p.r);
    const y = c.w * p.y - c.y * p.w, v = c.w * p.v;
    const second = side ? side < 0 === s.m > 0n : radical(y, v, p.r) > 0;
    const startSecond = ax ? ax < 0n === s.m > 0n : ay > 0n;
    const before = startSecond !== second ? startSecond : (second ? -1 : 1) * radical(y - ay * p.w, v, p.r) < 0;
    const gap = 2n * ((ax < 0n ? -ax : ax) + (ay < 0n ? -ay : ay)) + 1n;
    const band = (before ? 2n : 0n) + (second ? 1n : 0n);
    return {
        a: band * gap * p.w + (second ? -y : y),
        b: second ? -v : v,
        r: p.r,
        w: p.w
    };
}
export function covers(s, p) {
    const k = position(s, p);
    const endpoint = (a)=>position(s, {
            ...a,
            u: 0n,
            v: 0n,
            r: 0n,
            w: 1n
        });
    return (s.circle !== undefined || compare(k, endpoint(s.a)) >= 0) && compare(k, endpoint(s.b)) <= 0;
}
