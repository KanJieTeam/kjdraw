// Generated from network-slab-cover.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
import { binaryFraction } from './network-source.js';
function requireCover(ok) {
    if (ok) return;
    const reason = 'incomplete slab source coverage';
    throw new KJValidationError(reason, {
        status: 'refused',
        code: 'validation_failed',
        reason
    });
}
export function beyond(c, axis, cut, side) {
    if ('center' in c) {
        const [x, e] = binaryFraction(c.center[axis]), [r, f] = binaryFraction(c.radius), [h, g] = binaryFraction(cut);
        const k = Math.min(e, f, g);
        return BigInt(side) * ((x << BigInt(e - k)) - (h << BigInt(g - k))) > r << BigInt(f - k);
    }
    if (!c.bulge) return side * c.start[axis] > side * cut && side * c.end[axis] > side * cut;
    const [x, y] = c.start, [u, v] = c.end;
    const base = Math.min(...[
        x,
        y,
        u,
        v,
        cut
    ].map((z)=>binaryFraction(z)[1]));
    const lift = (z)=>{
        const [a, e] = binaryFraction(z);
        return a << BigInt(e - base);
    };
    const s = BigInt(side), h = lift(cut);
    const a = s * (lift(c.start[axis]) - h), b = s * (lift(c.end[axis]) - h);
    if (a <= 0n || b <= 0n) return false;
    const [p, e] = binaryFraction(c.bulge), m = p << BigInt(Math.max(e, 0)), n = 1n << BigInt(Math.max(-e, 0));
    const normal = s * (axis === 0 ? lift(v) - lift(y) : lift(x) - lift(u));
    const K = (n * n - m * m) * (a + b) + 2n * m * n * normal, W = n * n + m * m;
    return K >= 0n || K * K < 4n * a * b * W * W;
}
function equal(a, b) {
    return a[0] === b[0] && a[1] === b[1];
}
function linePart(c, row, axis, lo, hi, overlay) {
    const a = c.start, b = c.end;
    const ascending = a[axis] <= b[axis];
    const left = ascending ? a : b, right = ascending ? b : a;
    const u = ascending ? row.start : row.end, v = ascending ? row.end : row.start;
    function onLine(p) {
        const coords = [
            a[0],
            a[1],
            b[0],
            b[1],
            p[0],
            p[1]
        ].map(binaryFraction);
        const base = Math.min(...coords.map((z)=>z[1]));
        const lift = (i)=>{
            const [m, e] = coords[i];
            return m << BigInt(e - base);
        };
        return (lift(2) - lift(0)) * (lift(5) - lift(1)) === (lift(3) - lift(1)) * (lift(4) - lift(0));
    }
    requireCover((lo === undefined || right[axis] >= lo) && (hi === undefined || left[axis] <= hi));
    if (lo !== undefined && left[axis] < lo) requireCover((overlay ? left[axis] <= u[axis] && u[axis] < lo : u[axis] === lo) && onLine(u));
    else requireCover(equal(left, u));
    if (hi !== undefined && right[axis] > hi) requireCover((overlay ? hi < v[axis] && v[axis] <= right[axis] : v[axis] === hi) && onLine(v));
    else requireCover(equal(right, v));
}
export function slabCover(curves, axis, cuts, overlay) {
    const seen = new Int32Array(curves.length).fill(-1);
    const other = axis === 0 ? 1 : 0;
    let previous = -1, span = 0;
    function visit(k, rows, ids, fences, halves, lower, upper) {
        requireCover(k > previous && k <= cuts.length && (!overlay || k === previous + 1));
        previous = k;
        const lo = cuts[k - 1], hi = cuts[k];
        let count = ids.length;
        if (overlay) {
            let i = 0;
            for (const low of [
                true,
                false
            ]){
                const cut = low ? lo : hi;
                if (cut === undefined) continue;
                const f = fences[i], wire = rows[count + i];
                requireCover(f && f.source === count + i && f.low === low && f.cut === cut && wire && 'start' in wire && !wire.bulge && wire.start[axis] === cut && wire.end[axis] === cut);
                if (!span) span = wire.end[other];
                requireCover(span > 0 && wire.start[other] === -span && wire.end[other] === span);
                i++;
            }
            requireCover(i === fences.length && rows.length === count + i);
        } else {
            requireCover(rows.length === count);
            while(count && ids[count - 1] === -1)count--;
            let j = count;
            for (const seam of [
                lower,
                upper
            ]){
                if (!seam) continue;
                const cut = seam === lower ? lo : hi;
                for (const [i, p] of seam.ports.entries()){
                    requireCover(p.at[axis] === cut);
                    if (!i) continue;
                    const wire = rows[j++], a = seam.ports[i - 1].at;
                    requireCover(wire && 'start' in wire && !wire.bulge && a[other] < p.at[other] && equal(a, wire.start) && equal(p.at, wire.end));
                }
            }
            requireCover(j === rows.length);
        }
        let restricted = 0;
        for(let i = 0; i < count; i++){
            const id = ids[i], c = curves[id], row = rows[i];
            requireCover(c && row && (!i || ids[i - 1] < id));
            if (seen[id] === -1) {
                requireCover(lo === undefined || beyond(c, axis, lo, 1));
                if (overlay) requireCover(beyond(c, other, -span, 1) && beyond(c, other, span, -1));
            } else requireCover(seen[id] === k - 1);
            seen[id] = k;
            if ('start' in c) {
                requireCover('start' in row && row.bulge === c.bulge);
                if (!c.bulge) linePart(c, row, axis, lo, hi, overlay);
                else requireCover(equal(c.start, row.start) && equal(c.end, row.end));
                continue;
            }
            requireCover('center' in row && equal(c.center, row.center) && row.radius === c.radius && row.clockwise === c.clockwise);
            if ('startAngle' in c) {
                requireCover('startAngle' in row && c.startAngle === row.startAngle && c.endAngle === row.endAngle && c.startAngleDegrees === row.startAngleDegrees && c.endAngleDegrees === row.endAngleDegrees);
            } else if (overlay && axis === 1 && (lo === c.center[1] || hi === c.center[1])) {
                const above = lo === c.center[1], fromRight = above !== c.clockwise;
                requireCover(halves?.get(i) === above && 'startAngle' in row && row.startAngle === (fromRight ? 0 : Math.PI) && row.endAngle === (fromRight ? Math.PI : 0) && row.startAngleDegrees === undefined && row.endAngleDegrees === undefined);
                restricted++;
            } else requireCover(!('startAngle' in row));
        }
        requireCover(restricted === (halves?.size ?? 0));
    }
    function finish() {
        if (overlay) requireCover(previous === cuts.length);
        for (const [id, c] of curves.entries()){
            const last = seen[id];
            requireCover(last >= 0 && (last === cuts.length || beyond(c, axis, cuts[last], -1)));
        }
    }
    return {
        visit,
        finish
    };
}
