// Generated from network-slab-tips.ts by scripts/build-typescript.mjs. Do not edit directly.
import { binaryFraction } from './network-source.js';
import { auditTangent } from './network-tangent.js';
import { KJValidationError } from '../errors.js';
function invalid(reason) {
    throw new KJValidationError(reason, {
        status: 'refused',
        code: 'validation_failed',
        reason
    });
}
function units(value) {
    const [a, e] = binaryFraction(value);
    return a << BigInt(e + 1075);
}
export function slabTipOrder(curves, axis, cuts, midpoints) {
    if (!curves.some((c)=>'startAngle' in c)) return;
    const raw = cuts.slice();
    const count = midpoints ? 2 * raw.length - 1 : raw.length;
    function level(i) {
        if (!midpoints) return units(raw[i]);
        const j = Math.floor(i / 2), left = units(raw[j]);
        return i % 2 ? (left + units(raw[j + 1])) / 2n : left;
    }
    const dim = axis === 'x' ? 0 : 1;
    return (g)=>{
        const shift = BigInt(g.exponent + 1075);
        function inspect(id, radians, degrees, exact, center, radius) {
            const turn = units(degrees === undefined ? 2 * Math.PI : 360);
            const phase = 4n * ((units(degrees ?? radians) % turn + turn) % turn);
            const q = Number(phase / turn), rem = phase % turn;
            const special = rem === 0n || 2n * rem === turn || 3n * rem === turn || 3n * rem === 2n * turn;
            if (special !== exact) invalid('changed seam endpoint kind');
            if (exact) return;
            const p = g.points[id];
            if (!p || p.u !== '0' || p.v !== '0') invalid('missing rational seam endpoint');
            const value = BigInt(p[axis]) << shift, w = BigInt(p.w);
            if (w <= 0n) invalid('invalid seam endpoint weight');
            let a = 0, b = count;
            while(a < b){
                const mid = Math.floor((a + b) / 2);
                if (w * level(mid) < value) a = mid + 1;
                else b = mid;
            }
            const left = a ? level(a - 1) : undefined, right = a < count ? level(a) : undefined;
            if (right !== undefined && right * w === value) invalid('nonexact endpoint on mandatory cut');
            const rot = (q + 4 - dim) % 4;
            const sign = rot === 1 || rot === 2 ? -1n : 1n;
            const side = (n, d)=>{
                const den = d * d + n * n, u = rot % 2 ? 2n * n * d : d * d - n * n;
                const h = center * den + sign * radius * u;
                return left !== undefined && h <= left * den ? -1 : right !== undefined && h >= right * den ? 1 : 0;
            };
            for(let bits = 128;; bits = Math.min(397312, 2 * bits)){
                const work = bits > 393216 ? 397312 : bits;
                const { lo, hi } = auditTangent(rem, turn, work), d = 1n << BigInt(work);
                const l = side(lo, d), h = side(hi, d);
                if (!l && !h) return;
                if (l === h) invalid('angular endpoint crossed mandatory cut');
                if (work === 397312) {
                    const reason = 'mandatory cut comparison budget';
                    throw new KJValidationError(reason, {
                        status: 'refused',
                        code: 'precision_exhausted',
                        reason
                    });
                }
            }
        }
        let index = 0;
        for (const [i, c] of curves.entries())if ('startAngle' in c) {
            const row = g.angleBounds?.[index++];
            if (!row || row.source !== i) invalid('missing seam endpoint record');
            const center = units(c.center[dim]), radius = units(c.radius);
            inspect(row.start, c.startAngle, c.startAngleDegrees, row.startExact, center, radius);
            inspect(row.end, c.endAngle, c.endAngleDegrees, row.endExact, center, radius);
        }
        if (index !== g.angleBounds?.length) invalid('surplus seam endpoint record');
    };
}
