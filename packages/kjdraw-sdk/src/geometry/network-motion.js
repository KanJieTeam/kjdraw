// Generated from network-motion.ts by scripts/build-typescript.mjs. Do not edit directly.
import { witnessHalfAngleInterval, contactHalfAngleInterval } from './angular-interval.js';
import { auditTangent } from './network-tangent.js';
import { binaryFraction } from './network-source.js';
import { KJValidationError } from '../errors.js';
function fail(reason) {
    throw new KJValidationError('Network motion refused: ' + reason, {
        status: 'refused',
        code: 'validation_failed',
        reason
    });
}
const quarter = 884279719003555n * 18n << 1074n;
const lowerPi4 = 0xc90fdaa22168c234c4c6628b80dc1cd129024e088a67cc74020bbea63b139b22n;
function independentTip(cache, rem, q, x, r, scaled, den, bound, gridMode = false) {
    const { bits, axisWindow } = bound;
    const D = 1n << BigInt(bits);
    let work = Math.min(393216, Math.max(bits, axisWindow?.work ?? 0) + 32);
    for(;;){
        const key = work + ':' + rem.toString(16);
        let interval = cache.get(key);
        if (!interval) {
            interval = auditTangent(rem, quarter, work);
            if (work <= 4096 && cache.size < 256) cache.set(key, interval);
        }
        const { lo, hi } = interval, S = 1n << BigInt(work);
        const lower = (scaled - 4n * den) * S, upper = (scaled + 4n * den) * S;
        const a = lo * den * D, b = hi * den * D;
        let within = a >= lower && b <= upper;
        if (gridMode) {
            const test = (n)=>(scaled * S - D * n * den) ** 2n - 16n * (S * S + n * n) * (den * den + (scaled / D) ** 2n);
            const l = test(lo), h = test(hi);
            if (l > 0n && h > 0n && (scaled * S < a || scaled * S > b)) fail('independent angular displacement');
            within = l < 0n && h < 0n;
        } else if (b < lower || a > upper) fail('independent angular displacement');
        function side(t, { low, high }) {
            const w = S * S + t * t;
            const z = q % 2 ? 2n * t * S : S * S - t * t;
            const u = x * w + (q === 1 || q === 2 ? -r : r) * z;
            return u * low.w < low.a * w ? -1 : u * high.w > high.a * w ? 1 : 0;
        }
        const fits = (box)=>{
            const a = side(lo, box), b = side(hi, box);
            if (a && a === b) fail('independent angular enclosure');
            return !a && !b;
        };
        if (fits(bound) && (!axisWindow || fits(axisWindow)) && within) return;
        if (work === 397312) {
            const reason = 'independent angular isolation budget';
            throw new KJValidationError(reason, {
                status: 'refused',
                code: 'precision_exhausted',
                reason
            });
        }
        work = work === 393216 ? 397312 : Math.min(393216, 2 * work);
    }
}
function verify(cache, owner, p, phase, x, y, r) {
    const bound = owner.motionBounds(p), q = Number(phase / quarter), rem = phase % quarter;
    if (!rem || rem * 2n === quarter || rem * 3n === quarter || rem * 3n === 2n * quarter) {
        if (bound) fail('unexpected motion for exact endpoint');
        return;
    }
    if (!bound || bound.phase !== phase) fail('missing or displaced angular enclosure');
    const { bits, low, high, axis } = bound;
    const rational = (v)=>v.w > 0n && !v.b && !v.r;
    if (![
        96,
        192,
        384,
        768,
        1536,
        3072,
        6144,
        12288,
        24576
    ].includes(bits) || !rational(low) || !rational(high) || p.w <= 0n || p.u || p.v || p.r || low.a * high.w >= high.a * low.w) fail('malformed motion interval');
    const window = bound.axisWindow;
    if (axis === undefined !== (window === undefined) || window && (!rational(window.low) || !rational(window.high) || window.low.a * window.high.w >= window.high.a * window.low.w)) fail('malformed axis window');
    const inside = (a, b)=>low.a * b <= a * low.w && a * high.w <= high.a * b;
    if (!inside(p.x, p.w)) fail('proxy outside motion interval');
    const limit = 1n << BigInt(bits);
    if (p.w > 2n * limit * limit) fail('angular witness denominator');
    let X = p.x - x * p.w, Y = p.y - y * p.w;
    for(let i = 0; i < q; i++)[X, Y] = [
        Y,
        -X
    ];
    const den = r * p.w + X;
    if (X <= 0n || Y <= 0n || Y >= den) fail('invalid witness quadrant');
    let a = den, b = Y;
    while(b)[a, b] = [
        b,
        a % b
    ];
    if (den > a * limit) fail('angular witness denominator');
    const contains = (n, d)=>{
        const den = d * d + n * n;
        const num = q % 2 ? 2n * n * d : (d - n) * (d + n);
        return inside(x * den + (q === 0 || q === 3 ? r : -r) * num, den);
    };
    let { lo, hi } = witnessHalfAngleInterval(rem, quarter, bits);
    if (Y * Y !== (r * p.w - X) * den) fail('off-circle motion proxy');
    const scaled = Y * limit;
    if (!owner.compact && scaled % den !== 0n) fail('non-dyadic recovery site');
    if (!owner.grid && (scaled < (hi - 4n) * den || scaled > (lo + 4n) * den)) fail('motion displacement exceeds search radius');
    let scale = limit;
    if ((!lo || hi === scale) && axis === undefined) {
        const f = witnessHalfAngleInterval(rem, quarter, 2 * bits);
        if (f.lo < scale || scale * scale - f.hi < scale) fail('motion axis');
    } else if (!lo || hi === scale) {
        const start = !lo;
        if (axis !== 2 * q + Number(!start)) fail('motion axis');
        const m = lowerPi4 * (start ? rem : quarter - rem), d = quarter << 256n;
        const depth = quarter.toString(2).length - (start ? rem : quarter - rem).toString(2).length;
        let work = Math.min(Math.max(4 * bits, depth + 384), 49152);
        const target = bound.axisWindow?.work;
        if (target === undefined || !Number.isInteger(target) || target < work || target > 393216) fail('invalid axis comparison precision');
        let { lo: left, hi: right } = witnessHalfAngleInterval(rem, quarter, work);
        while(work < target){
            const bitsNext = Math.min(393216, work * 2);
            if (bitsNext > target) fail('invalid axis comparison precision');
            const next = bitsNext > 49152 ? contactHalfAngleInterval(rem, quarter, bitsNext) : witnessHalfAngleInterval(rem, quarter, bitsNext);
            const factor = 1n << BigInt(bitsNext - work);
            left *= factor;
            right *= factor;
            if (next.lo > left) left = next.lo;
            if (next.hi < right) right = next.hi;
            work = bitsNext;
        }
        if (left > right) fail('inconsistent axis intervals');
        const grid = 1n << BigInt(work);
        if (!(start ? contains(m, d) : contains(lo, scale)) && !contains(left, grid)) fail('short axis motion interval');
        if (!(start ? contains(hi, scale) : contains(d - m, d + m)) && !contains(right, grid)) fail('short axis motion interval');
        independentTip(cache, rem, q, x, r, scaled, den, bound, owner.grid);
        return bound;
    }
    if (axis !== undefined) fail('unexpected motion axis');
    let work = bits;
    for(;;){
        if (lo > hi) fail('inconsistent phase intervals');
        if (contains(lo, scale) && contains(hi, scale)) {
            independentTip(cache, rem, q, x, r, scaled, den, bound, owner.grid);
            return bound;
        }
        if (work >= 393216) fail('short interior motion interval');
        const f = work < 49152 ? witnessHalfAngleInterval(rem, quarter, 2 * work) : contactHalfAngleInterval(rem, quarter, 2 * work);
        lo *= scale;
        hi *= scale;
        if (lo < f.lo) lo = f.lo;
        if (hi > f.hi) hi = f.hi;
        scale *= scale;
        work *= 2;
    }
}
export function checkSourceMotion(curves, exponent, all) {
    const cache = new Map();
    const seen = new Map();
    const pieces = [];
    function lift(n) {
        const [k, e] = binaryFraction(n);
        return k << BigInt(e - exponent);
    }
    for(let row = 0; row < all.length; row++){
        const { ring, trim } = all[row];
        if (!trim) continue;
        const src = curves[ring];
        if (!('startAngle' in src)) fail('unexpected trim');
        const { owner } = trim;
        const inspect = (p, phase)=>{
            const previous = seen.get(p);
            if (previous) {
                if (previous.phase !== phase || previous.owner !== owner) fail('shared motion phase');
                return;
            }
            const b = verify(cache, owner, p, phase, lift(src.center[0]), lift(src.center[1]), lift(src.radius));
            const w = b?.axisWindow;
            const bound = b && {
                ...b,
                low: {
                    ...b.low
                },
                high: {
                    ...b.high
                },
                ...w ? {
                    axisWindow: {
                        work: w.work,
                        low: {
                            ...w.low
                        },
                        high: {
                            ...w.high
                        }
                    }
                } : {}
            };
            seen.set(p, {
                phase,
                owner,
                point: {
                    ...p
                },
                bound
            });
        };
        inspect(trim.start, trim.fromPhase);
        inspect(trim.end, trim.toPhase);
        pieces.push({
            ...trim,
            row,
            ring,
            bits: owner.bits
        });
    }
    function equal(a, b) {
        return a.a === b.a && a.b === b.b && a.r === b.r && a.w === b.w;
    }
    return (bounds)=>{
        for (const [p, { point: q, owner, bound: b }] of seen){
            if (p.x !== q.x || p.y !== q.y || p.u !== q.u || p.v !== q.v || p.r !== q.r || p.w !== q.w) fail('changed angular witness');
            const now = owner.motionBounds(p);
            if (!b || !now) {
                if (b !== now) fail('changed angular enclosure');
                continue;
            }
            const a = now.axisWindow, w = b.axisWindow;
            if (now.phase !== b.phase || now.bits !== b.bits || now.axis !== b.axis || now.joint !== b.joint || !equal(now.low, b.low) || !equal(now.high, b.high) || (a && w ? a.work !== w.work || !equal(a.low, w.low) || !equal(a.high, w.high) : a !== w)) fail('changed angular enclosure');
        }
        let index = 0;
        for(let i = 0; i < pieces.length;){
            const first = pieces[i], { ring, bits } = first;
            let last;
            do {
                last = pieces[i++];
                const row = all[last.row], t = row?.trim;
                if (!t || row.ring !== ring || t.start !== last.start || t.end !== last.end || t.owner !== last.owner || t.index !== last.index || t.fromPhase !== last.fromPhase || t.toPhase !== last.toPhase) fail('changed angular piece');
            }while (pieces[i]?.ring === ring)
            const a = seen.get(first.start).bound, b = seen.get(last.end).bound;
            const common = a && b ? Math.min(a.bits, b.bits) : a?.bits ?? b?.bits ?? bits;
            const different = a && b && a.bits !== b.bits;
            const row = bounds?.[index++];
            if (!row || row.source !== ring || row.startExact !== !a || row.endExact !== !b || row.bits !== common || row.startBits !== (different ? a.bits : undefined) || row.endBits !== (different ? b.bits : undefined)) fail('changed angular evidence');
        }
        if (index !== (bounds?.length ?? 0)) fail('surplus angular evidence');
    };
}
