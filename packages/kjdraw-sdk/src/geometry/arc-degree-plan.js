// Generated from arc-degree-plan.ts by scripts/build-typescript.mjs. Do not edit directly.
import { arcDegrees, exactDegrees, resolveArcDegrees } from './arc-angle-units.js';
import { KJValidationError } from '../errors.js';
import { arcExportIndex, mayMeetTip } from './arc-export-index.js';
import { arcContactOrder, unitSweep } from './arc-writeback-contacts.js';
function centered(x, turn) {
    const r = x % turn;
    return r >= turn / 2 ? r - turn : r < -turn / 2 ? r + turn : r;
}
const bits = new DataView(new ArrayBuffer(8));
function units(x) {
    bits.setFloat64(0, x);
    const hi = bits.getUint32(0) & 0x7fffffff;
    const e = hi >>> 20;
    const m = ((hi & 0xfffff) + (e ? 0x100000 : 0)) * 2 ** 32 + bits.getUint32(4);
    return BigInt(x < 0 ? -m : m) << BigInt(e ? e - 1 : 0);
}
const degreeKey = (x)=>units(x) * 176855943800711n;
const radianKey = (x)=>units(x) * 36n << 48n;
const step = (x, up)=>{
    if (x === 0) return up ? Number.MIN_VALUE : -Number.MIN_VALUE;
    bits.setFloat64(0, x);
    bits.setBigUint64(0, bits.getBigUint64(0) + (up === x > 0 ? 1n : -1n));
    return bits.getFloat64(0);
};
const cuts = [
    -180,
    -150,
    -135,
    -120,
    -90,
    -60,
    -45,
    -30,
    0,
    30,
    45,
    60,
    90,
    120,
    135,
    150,
    180
];
const anchors = cuts.map((value)=>({
        value,
        key: degreeKey(value)
    }));
function adjust(slot, up) {
    const { cell, value } = slot;
    if (!cell) return value;
    const wrong = (x)=>up ? cell(x) < 0 : cell(x) > 0;
    if (!wrong(value)) return value;
    const radians = centered(slot.ends[0].radians, 2 * Math.PI);
    let far = radians * 180 / Math.PI;
    while(up ? degreeKey(far) < slot.key : degreeKey(far) > slot.key)far = step(far, up);
    const sign = radians < 0 ? -1 : 1;
    bits.setFloat64(0, Math.abs(value));
    let bad = bits.getBigUint64(0);
    bits.setFloat64(0, Math.abs(far));
    let good = bits.getBigUint64(0);
    while(bad > good + 1n || good > bad + 1n){
        const mid = bad + good >> 1n;
        bits.setBigUint64(0, mid);
        if (wrong(sign * bits.getFloat64(0))) bad = mid;
        else good = mid;
    }
    bits.setBigUint64(0, good);
    return sign * bits.getFloat64(0);
}
function nearest(slot, lo, hi) {
    const radians = centered(slot.ends[0].radians, 2 * Math.PI);
    let best = Math.min(hi, Math.max(lo, radians * 180 / Math.PI));
    for(;;){
        const key = degreeKey(best);
        const neighbor = step(best, key < slot.key);
        if (neighbor < lo || neighbor > hi) return best;
        const sum = key + degreeKey(neighbor);
        if (key < slot.key ? sum >= 2n * slot.key : sum <= 2n * slot.key) return best;
        best = neighbor;
    }
}
function assign(slots) {
    let previous = -180;
    for(let i = 1; i < slots.length;){
        let j = i;
        while(j < slots.length && slots[j].ends)++j;
        const next = slots[j].value;
        let ceiling = next;
        for(let k = j - 1; k >= i; --k){
            ceiling = step(ceiling, false);
            slots[k].value = ceiling;
        }
        if (ceiling <= previous) return false;
        let left = previous;
        for(let k = i; k < j; ++k){
            const slot = slots[k], lo = step(left, true), hi = slot.value;
            if (lo > hi) return false;
            slot.value = nearest(slot, lo, hi);
            slot.value = adjust(slot, true);
            if (slot.value > hi) return false;
            left = slot.value;
        }
        let right = next;
        for(let k = j - 1; k >= i; --k){
            const slot = slots[k];
            slot.value = Math.min(slot.value, step(right, false));
            if (slot.value <= previous) return false;
            const best = adjust(slot, false);
            if (best <= previous || best >= right || slot.cell?.(best)) return false;
            for (const end of slot.ends){
                const preferred = arcDegrees(end.radians);
                end.pair[end.index] = centered(preferred, 360) === best ? preferred : best;
            }
            right = best;
        }
        previous = next;
        i = j + 1;
    }
    return true;
}
function fit(ends, contactOrder) {
    const fixed = new Map();
    const mobile = new Map();
    for (const end of ends){
        if (end.fixed !== undefined) {
            const value = centered(end.fixed, 360), key = degreeKey(value);
            fixed.set(value, {
                value,
                key
            });
        } else {
            const radians = centered(end.radians, 2 * Math.PI);
            const existing = mobile.get(radians);
            if (existing) existing.ends.push(end);
            else mobile.set(radians, {
                key: radianKey(radians),
                value: 0,
                ends: [
                    end
                ],
                cell: contactOrder?.(radians)
            });
        }
    }
    const attempt = (all)=>{
        const table = new Map(fixed);
        for (const cut of anchors)if (all || cut.value % 180 === 0) table.set(cut.value, cut);
        return assign([
            ...table.values(),
            ...mobile.values()
        ].sort((a, b)=>a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    };
    if (attempt(true)) return true;
    return attempt(false);
}
function separated(ends, target, candidates) {
    if (candidates.length < 16 || ends.length > 16 || !fit(ends)) return false;
    for (const e of ends){
        if (e.fixed !== undefined) continue;
        const box = unitSweep(centered(e.radians, 2 * Math.PI), centered(e.pair[e.index], 360));
        if (candidates.some((p)=>mayMeetTip(p, target, box))) return false;
    }
    return true;
}
function direction(normal) {
    if (!normal) return 1;
    const [x = 0, y = 0, z = 0] = normal;
    if (x === 0 && y === 0) return Math.sign(z);
    const vector = [
        units(x),
        units(y),
        units(z)
    ];
    let divisor = 0n;
    for (const component of vector){
        let rest = component < 0n ? -component : component;
        while(rest)[divisor, rest] = [
            rest,
            divisor % rest
        ];
    }
    return vector.map((value)=>String(value / divisor));
}
export function planArcExports(entities) {
    const output = new Map();
    const groups = new Map();
    for (const entity of entities){
        const owner = entity.ownerId;
        if (entity.type !== 'ARC') continue;
        const p = entity.payload;
        const start = Number(p.startAngle), end = Number(p.endAngle);
        if (!Number.isFinite(start) || !Number.isFinite(end)) throw new KJValidationError('Invalid DXF ARC angle');
        const source = resolveArcDegrees(entity.source, p, start, end);
        const a = source.startAngleDegrees ?? exactDegrees(start);
        const b = source.endAngleDegrees ?? exactDegrees(end);
        const pair = [
            a ?? 0,
            b ?? 0
        ];
        const key = JSON.stringify([
            owner,
            p.center?.[0],
            p.center?.[1],
            p.center?.[2] ?? 0,
            p.radius,
            direction(p.normal)
        ]);
        let group = groups.get(key);
        if (!group) groups.set(key, group = {
            target: entity,
            ends: [],
            handles: []
        });
        group.handles.push(entity.handle);
        group.ends.push({
            pair,
            index: 0,
            radians: start,
            fixed: a
        }, {
            pair,
            index: 1,
            radians: end,
            fixed: b
        });
    }
    let query;
    const save = (g)=>{
        for (const [i, h] of g.handles.entries())output.set(h, g.ends[i * 2].pair);
    };
    let pending = [];
    for (const key of [
        ...groups.keys()
    ].sort()){
        const group = groups.get(key);
        const { target, ends } = group;
        if (ends.some((e)=>e.fixed === undefined)) {
            query ??= arcExportIndex(entities);
            const candidates = query(target);
            if (!separated(ends, target, candidates) && !fit(ends, arcContactOrder(target, candidates))) {
                if (!candidates.some((c)=>'center' in c && c.arc)) unavailable(target);
                pending.push(group);
                continue;
            }
        }
        save(group);
    }
    const promoted = new Set();
    while(pending.length){
        const blocked = [], accepted = [];
        for (const group of pending){
            const { target, ends } = group;
            if (fit(ends, arcContactOrder(target, query(target), output))) {
                save(group);
                accepted.push(group);
            } else blocked.push(group);
        }
        if (!blocked.length) break;
        for (const group of accepted)for (const h of group.handles)output.delete(h);
        const promote = blocked.filter((g)=>!promoted.has(g));
        if (!accepted.length || !promote.length) unavailable(blocked[0].target);
        const first = new Set(promote);
        for (const group of promote)promoted.add(group);
        pending = [
            ...promote,
            ...pending.filter((g)=>!first.has(g))
        ];
    }
    return output;
}
function unavailable(target) {
    throw new KJValidationError('DXF ARC has no available binary64 degree between protected endpoints', {
        status: 'refused',
        code: 'precision_exhausted',
        handle: target.handle
    });
}
