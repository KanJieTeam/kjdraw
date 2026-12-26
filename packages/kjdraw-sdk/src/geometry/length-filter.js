// Generated from length-filter.ts by scripts/build-typescript.mjs. Do not edit directly.
import { areaAnchor } from './bulged-area.js';
function addError(a, b, sum) {
    const v = sum - a;
    return a - (sum - v) + (b - v);
}
function mulError(a, b, product) {
    const x = 134217729 * a, y = 134217729 * b;
    const ah = x - (x - a), bh = y - (y - b);
    const al = a - ah, bl = b - bh;
    return ah * bh - product + ah * bl + al * bh + al * bl;
}
const centers = [];
function coefficients(k) {
    const cached = centers[k];
    if (cached) return cached;
    const a = areaAnchor(k), pairs = new Float64Array(28);
    for(let i = 0; i < a.length; i++){
        const h = Number(a[i]);
        pairs[2 * i] = h * 2 ** -84;
        pairs[2 * i + 1] = Number(a[i] - BigInt(h)) * 2 ** -84;
    }
    centers[k] = pairs;
    return pairs;
}
function factor(b, out) {
    const square = b * b, squareLow = mulError(b, b, square);
    const den = 1 + square, denLow = addError(1, square, den) + squareLow;
    const num = b > 1 ? 1 : square, numLow = b > 1 ? 0 : squareLow;
    const t = num / den, product = t * den;
    const low = (num - product + (numLow - mulError(t, den, product) - t * denLow)) / den;
    const k = Math.round(64 * t), z = t - k / 64;
    const a = coefficients(k);
    let high = a[26], err = a[27];
    for(let i = 24; i >= 0; i -= 2){
        const p = high * z, next = a[i] + p;
        err = a[i + 1] + addError(a[i], p, next) + mulError(high, z, p) + high * low + err * z;
        high = next;
    }
    const g = 8 * high - 2, p = t * g;
    const ratio = 1 + p;
    const remainder = addError(1, p, ratio) + mulError(t, g, p) + t * (8 * err) + low * g;
    if (b <= 1) {
        out.high = ratio;
        out.low = remainder;
        return;
    }
    const inverse = 1 / b, r = inverse * b;
    const inverseLow = (1 - r - mulError(inverse, b, r)) / b;
    const sum = b + inverse, sumLow = addError(b, inverse, sum) + inverseLow;
    const pi2 = Math.PI / 2, circle = pi2 * sum;
    const tail = mulError(pi2, sum, circle) + 6.123233995736766e-17 * sum + pi2 * sumLow;
    out.high = circle - ratio;
    out.low = addError(circle, -ratio, out.high) + tail - remainder;
}
export function filteredLength(points, bulges, closed) {
    const count = closed ? points.length : points.length - 1;
    if (count > 2 ** 20) return undefined;
    const ratio = {
        high: 1,
        low: 0
    };
    let previous = 0, total = 0, error = 0;
    let x = points[0][0], y = points[0][1];
    if (Math.abs(x) > 2 ** 90 || Math.abs(y) > 2 ** 90) return undefined;
    for(let i = 0; i < count; i++){
        const end = points[(i + 1) % points.length];
        const u = end[0], v = end[1], b = bulges ? Math.abs(bulges[i]) : 0;
        if (Math.abs(u) > 2 ** 90 || Math.abs(v) > 2 ** 90 || !(b === 0 || b >= 2 ** -48 && b <= 4096)) return undefined;
        const dx = x - u, dy = y - v;
        const ex = addError(x, -u, dx), ey = addError(y, -v, dy);
        x = u;
        y = v;
        if (!dx && !dy) continue;
        const xx = dx * dx, yy = dy * dy, s = xx + yy;
        if (s < 2 ** -180) return undefined;
        const se = addError(xx, yy, s) + mulError(dx, dx, xx) + mulError(dy, dy, yy) + 2 * (dx * ex + dy * ey);
        const root = Math.sqrt(s), square = root * root;
        if (!(Math.abs(s - square) <= 2 ** -48 * s)) return undefined;
        const rootLow = (s - square + (se - mulError(root, root, square))) / (2 * root);
        if (b && b !== previous) {
            factor(b, ratio);
            previous = b;
        }
        const value = b ? root * ratio.high : root;
        const tail = b ? mulError(root, ratio.high, value) + rootLow * ratio.high + root * ratio.low : rootLow;
        const next = total + value;
        const residue = addError(total, value, next) + tail + error;
        total = next + residue;
        error = residue - (total - next);
    }
    const margin = total * 2 ** -65;
    const lo = total + (error - margin), hi = total + (error + margin);
    return lo === hi ? lo : undefined;
}
