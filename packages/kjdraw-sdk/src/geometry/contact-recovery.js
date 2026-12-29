// Generated from contact-recovery.ts by scripts/build-typescript.mjs. Do not edit directly.
import { at, compare, covers, floorRoot, intersections, radical } from './arc-certificate.js';
import { solveContactRanks } from './contact-ranks.js';
const X = (p)=>({
        a: p.x,
        b: p.u,
        r: p.r,
        w: p.w
    });
function meets(a, b) {
    return a.left <= b.right && a.right >= b.left && a.low <= b.high && a.high >= b.low;
}
function joined(a, b) {
    return {
        left: a.left < b.left ? a.left : b.left,
        right: a.right > b.right ? a.right : b.right,
        low: a.low < b.low ? a.low : b.low,
        high: a.high > b.high ? a.high : b.high
    };
}
function fixedIndex(fixed, region) {
    const seen = new Set(), pieces = [];
    for (const s of fixed){
        if (!meets(s.box, region)) continue;
        const { a, b, m, n } = s;
        const back = a.x > b.x || a.x === b.x && a.y > b.y;
        const key = (back ? [
            b.x,
            b.y,
            a.x,
            a.y,
            -m,
            n
        ] : [
            a.x,
            a.y,
            b.x,
            b.y,
            m,
            n
        ]).map((v)=>v.toString(16)).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        pieces.push(s);
    }
    const size = pieces.length;
    const horizontal = region.right - region.left >= region.high - region.low;
    const center = ({ box: b })=>horizontal ? b.left + b.right : b.low + b.high;
    pieces.sort((a, b)=>{
        const x = center(a), y = center(b);
        return x < y ? -1 : x > y ? 1 : 0;
    });
    const boxes = new Array(2 * size);
    for(let i = 0; i < size; i++)boxes[size + i] = pieces[i].box;
    for(let i = size - 1; i > 0; i--)boxes[i] = joined(boxes[2 * i], boxes[2 * i + 1]);
    let visits = 2097152;
    return (box, accept)=>{
        function visit(i) {
            if (--visits < 0) return false;
            if (!meets(box, boxes[i])) return true;
            if (i >= size) return accept(pieces[i - size]);
            return visit(2 * i) && visit(2 * i + 1);
        }
        return !size || visit(1);
    };
}
function tighten(cuts, c, x) {
    for (const term of c.clear){
        if (!term) return false;
        const le = term[1] === 'le', key = 2 * term[0] + Number(le);
        const prev = cuts.get(key);
        if (!prev || (le ? compare(x, prev.x) > 0 : compare(x, prev.x) < 0)) cuts.set(key, {
            x,
            term
        });
    }
    return true;
}
function mayIntersect(a, b) {
    const gap = (l, h)=>l > 0n ? l : h < 0n ? -h : 0n;
    const far = (l, h)=>-l > h ? -l : h;
    const x = a.x0 - b.x1, X = a.x1 - b.x0, y = a.y0 - b.y1, Y = a.y1 - b.y0;
    const dx = gap(x, X), dy = gap(y, Y), sum = a.r1 + b.r1;
    if (dx * dx + dy * dy > sum * sum) return false;
    const dr = gap(a.r0 - b.r1, a.r1 - b.r0);
    if (!dr) return true;
    const ux = far(x, X), uy = far(y, Y);
    return ux * ux + uy * uy >= dr * dr;
}
function contactIslands(halves, emit) {
    const ids = new Map();
    const leaves = [];
    for (const { source: s, owner } of halves){
        if (ids.has(owner)) continue;
        const id = leaves.length, x = s.a.x + s.b.x, y = 2n * s.a.y, r = s.dx < 0n ? -s.dx : s.dx;
        ids.set(owner, id);
        leaves.push({
            x0: x,
            x1: x,
            y0: y,
            y1: y,
            r0: r,
            r1: r,
            id,
            owner
        });
    }
    if (leaves.length < 2) return emit ? true : [
        halves
    ];
    const parent = leaves.map((v)=>v.id), weight = leaves.map(()=>1);
    function root(i) {
        while(parent[i] !== i){
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        return i;
    }
    function build(list) {
        if (list.length === 1) return list[0];
        const first = list[0];
        let { x0, x1, y0, y1, r0, r1 } = first;
        for (const v of list){
            if (v.x0 < x0) x0 = v.x0;
            if (v.x1 > x1) x1 = v.x1;
            if (v.y0 < y0) y0 = v.y0;
            if (v.y1 > y1) y1 = v.y1;
            if (v.r0 < r0) r0 = v.r0;
            if (v.r1 > r1) r1 = v.r1;
        }
        const axis = x1 - x0 >= y1 - y0 ? 'x0' : 'y0';
        const key = r1 - r0 > x1 - x0 && r1 - r0 > y1 - y0 ? 'r0' : axis;
        list.sort((a, b)=>a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
        const mid = list.length >> 1;
        return {
            x0,
            x1,
            y0,
            y1,
            r0,
            r1,
            children: [
                build(list.slice(0, mid)),
                build(list.slice(mid))
            ]
        };
    }
    let visits = 4194304;
    function cross(a, b) {
        if (--visits < 0) return false;
        if (!mayIntersect(a, b)) return true;
        if ('children' in a) return cross(b, a.children[0]) && cross(b, a.children[1]);
        if ('children' in b) return cross(a, b.children[0]) && cross(a, b.children[1]);
        if (emit) return emit(a.owner, b.owner);
        let i = root(a.id), j = root(b.id);
        if (i !== j) {
            if (weight[i] < weight[j]) [i, j] = [
                j,
                i
            ];
            parent[j] = i;
            weight[i] = weight[i] + weight[j];
        }
        return true;
    }
    function within(node) {
        if ('id' in node) return true;
        const [left, right] = node.children;
        return within(left) && within(right) && cross(left, right);
    }
    const complete = within(build(leaves));
    if (emit) return complete;
    if (!complete) return [
        halves
    ];
    const parts = new Map();
    for (const h of halves){
        const k = root(ids.get(h.owner));
        const part = parts.get(k);
        if (part) part.push(h);
        else parts.set(k, [
            h
        ]);
    }
    return [
        ...parts.values()
    ];
}
export function recoverContacts(all, bits) {
    const halves = [], fixed = [], index = new Map();
    for (const source of all){
        const t = source.trim;
        if (!t) {
            fixed.push(source);
            continue;
        }
        const id = 2 * t.owner.group + Number(source.m < 0n === source.dx < 0n);
        let h = index.get(id);
        if (!h) {
            h = {
                source,
                owner: t.owner,
                ranges: [],
                tips: new Set(),
                seen: new Map()
            };
            index.set(id, h);
            halves.push(h);
        }
        const a = t.index ? t.end : t.start, b = t.index ? t.start : t.end;
        let ends = h.seen.get(a);
        if (!ends) {
            ends = new Set();
            h.seen.set(a, ends);
        }
        if (ends.has(b)) continue;
        ends.add(b);
        h.tips.add(a);
        h.tips.add(b);
        h.ranges.push([
            a,
            b
        ]);
    }
    if (!halves.length) return false;
    const region = halves.reduce((b, h)=>joined(b, h.source.box), halves[0].source.box);
    const query = fixedIndex(fixed, region);
    let proposed = false;
    for (const part of contactIslands(halves)){
        if (!part.some((h)=>[
                ...h.tips
            ].some((p)=>h.owner.motionBounds(p)))) continue;
        if (part.every((h)=>h.owner === part[0].owner) && query(part[0].source.box, ()=>false)) continue;
        if (!recoverIsland(part, query, bits, fixed.length)) return false;
        proposed = true;
    }
    return proposed;
}
function intervalIndex(entries) {
    entries.sort((a, b)=>compare(a.low, b.low));
    const n = entries.length;
    const max = (a, b)=>compare(a, b) > 0 ? a : b;
    const high = new Array(2 * n);
    for(let i = 0; i < n; i++)high[n + i] = entries[i].high;
    for(let i = n - 1; i > 0; i--)high[i] = max(high[2 * i], high[2 * i + 1]);
    const prefix = [];
    for (const e of entries)prefix.push(prefix.length ? max(prefix[prefix.length - 1], e.high) : e.high);
    function end(x) {
        let i = 0, j = n;
        while(i < j){
            const k = i + j >>> 1;
            if (compare(entries[k].low, x) <= 0) i = k + 1;
            else j = k;
        }
        return i;
    }
    function contains(x) {
        const i = end(x);
        return i > 0 && compare(prefix[i - 1], x) >= 0;
    }
    function hits(x) {
        const result = [];
        function collect(i) {
            if (compare(high[i], x) < 0) return;
            if (i >= n) result.push(entries[i - n]);
            else {
                collect(2 * i);
                collect(2 * i + 1);
            }
        }
        let l = n, r = n + end(x);
        while(l < r){
            if (l & 1) collect(l++);
            if (r & 1) collect(--r);
            l >>= 1;
            r >>= 1;
        }
        return result;
    }
    return {
        contains,
        hits
    };
}
function sparsePairs(halves) {
    const members = new Map();
    const pairs = halves.map(()=>[]);
    for (const [i, h] of halves.entries()){
        const row = members.get(h.owner);
        if (row) row.push(i);
        else members.set(h.owner, [
            i
        ]);
    }
    let remaining = 131072;
    const complete = contactIslands(halves, (a, b)=>{
        for (const i of members.get(a))for (const j of members.get(b)){
            if (!meets(halves[i].source.box, halves[j].source.box)) continue;
            if (--remaining < 0) return false;
            pairs[Math.max(i, j)].push(Math.min(i, j));
        }
        return true;
    });
    if (!complete) return;
    for (const row of pairs)row.sort((a, b)=>a - b);
    return pairs;
}
function scaledRange(x) {
    const a = x.a << 96n, b = x.b << 96n, square = b * b * x.r;
    const lower = floorRoot(square), upper = lower * lower === square ? lower : lower + 1n;
    const floor = (n)=>n < 0n ? (n + 1n) / x.w - 1n : n / x.w;
    return {
        left: floor(a + (b < 0n ? -upper : lower)),
        right: -floor(-a - (b < 0n ? -lower : upper))
    };
}
function trimBox(h) {
    const s = h.source;
    const x = s.a.x + s.b.x << 95n, y = s.a.y << 96n;
    const radius = (s.dx < 0n ? -s.dx : s.dx) << 95n;
    let left = x + radius, right = x - radius;
    function cover(value) {
        const r = scaledRange(value);
        if (r.left < left) left = r.left;
        if (r.right > right) right = r.right;
    }
    for (const p of h.tips){
        cover(X(p));
        const e = h.owner.motionBounds(p);
        if (!e) continue;
        cover(e.low);
        cover(e.high);
        if (e.axis !== undefined) continue;
        const site = h.owner.rankedSite(p);
        if (site) {
            cover(site.cellLow);
            cover(site.cellHigh);
        }
    }
    const min = left > x ? left - x : right < x ? x - right : 0n;
    const max = x - left > right - x ? x - left : right - x;
    const rise = (d)=>d >= radius ? 0n : radius * radius - d * d;
    const inner = floorRoot(rise(max)), outer2 = rise(min), root = floorRoot(outer2);
    const outer = root * root === outer2 ? root : root + 1n;
    return s.m < 0n !== s.dx < 0n ? {
        left,
        right,
        low: y + inner,
        high: y + outer
    } : {
        left,
        right,
        low: y - outer,
        high: y - inner
    };
}
function rootInBox(a, b, u, v, window) {
    const left = u.left > v.left ? u.left : v.left;
    const right = u.right < v.right ? u.right : v.right;
    const low = u.low > v.low ? u.low : v.low;
    const high = u.high < v.high ? u.high : v.high;
    if (left > right || low > high) return false;
    const x = a.a.x + a.b.x, y = 2n * a.a.y;
    const dx = b.a.x + b.b.x - x, dy = 2n * b.a.y - y;
    const z = dx * dx + dy * dy, rr = a.dx * a.dx, ss = b.dx * b.dx;
    if (!z) return rr === ss;
    const t = z + rr - ss, k = t << 94n;
    const l = left - (x << 95n), r = right - (x << 95n);
    const bottom = low - (y << 95n), top = high - (y << 95n);
    if (dx * (dx < 0n ? r : l) + dy * (dy < 0n ? top : bottom) > k || dx * (dx < 0n ? l : r) + dy * (dy < 0n ? bottom : top) < k) return false;
    const disc = 4n * rr * z - t * t;
    if (disc < 0n) return false;
    function inside(s) {
        const p = -dy * s, q = dx * s;
        const boxed = radical(dx * k - l * z, p, disc) >= 0 && radical(dx * k - r * z, p, disc) <= 0 && radical(dy * k - bottom * z, q, disc) >= 0 && radical(dy * k - top * z, q, disc) <= 0;
        if (!boxed || !window) return boxed;
        const point = {
            a: 2n * x * z + dx * t,
            b: s > 0n ? -dy : dy,
            r: disc,
            w: 4n * z
        };
        const { motion, site } = window;
        if (compare(motion.low, point) <= 0 && compare(point, motion.high) <= 0) return true;
        return !!site && compare(site.cellLow, point) <= 0 && compare(point, site.cellHigh) <= 0;
    }
    const scale = 1n << 94n;
    return inside(scale) || disc !== 0n && inside(-scale);
}
function axisMayReach(a, b, u, v) {
    const min = (x, y)=>x < y ? x : y;
    const max = (x, y)=>x > y ? x : y;
    function term(x, l, h, left, right) {
        const p = l - x, q = h - x;
        const lo = 2n * left - (x + h << 95n), hi = 2n * right - (x + l << 95n);
        const a = p * lo, b = p * hi, c = q * lo, d = q * hi;
        return {
            low: min(min(a, b), min(c, d)),
            high: max(max(a, b), max(c, d))
        };
    }
    const x = term(a.a.x + a.b.x, b.x0, b.x1, max(u.left, v.left), min(u.right, v.right));
    const y = term(2n * a.a.y, b.y0, b.y1, max(u.low, v.low), min(u.high, v.high));
    const rr = a.dx * a.dx;
    return x.low + y.low <= rr - b.r0 * b.r0 << 95n && x.high + y.high >= rr - b.r1 * b.r1 << 95n;
}
function carrierBounds(halves, ids) {
    const s = halves[ids[0]].source;
    let x0 = s.a.x + s.b.x, y0 = 2n * s.a.y, r0 = s.dx < 0n ? -s.dx : s.dx;
    let x1 = x0, y1 = y0, r1 = r0;
    for(let i = 1; i < ids.length; i++){
        const t = halves[ids[i]].source;
        const x = t.a.x + t.b.x, y = 2n * t.a.y, r = t.dx < 0n ? -t.dx : t.dx;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (r < r0) r0 = r;
        if (r > r1) r1 = r;
    }
    return {
        x0,
        x1,
        y0,
        y1,
        r0,
        r1
    };
}
function trimPairs(halves, boxes = halves.map(trimBox), filter) {
    const pairs = halves.map(()=>[]);
    if (halves.length < 2) return pairs;
    function build(ids) {
        const first = ids[0];
        if (ids.length === 1) return {
            box: boxes[first],
            first,
            id: first
        };
        let box = boxes[first], earliest = first;
        for(let i = 1; i < ids.length; i++){
            const id = ids[i];
            box = joined(box, boxes[id]);
            if (id < earliest) earliest = id;
        }
        const horizontal = box.right - box.left >= box.high - box.low;
        const key = (b)=>horizontal ? b.left + b.right : b.low + b.high;
        ids.sort((i, j)=>{
            const a = key(boxes[i]), b = key(boxes[j]);
            return a < b ? -1 : a > b ? 1 : 0;
        });
        const mid = ids.length >> 1;
        const carriers = filter ? carrierBounds(halves, ids) : undefined;
        return {
            box,
            first: earliest,
            carriers,
            children: [
                build(ids.slice(0, mid)),
                build(ids.slice(mid))
            ]
        };
    }
    const root = build(halves.map((_, i)=>i));
    let visits = 4194304, remaining = 131072;
    function visit(i, node) {
        if (--visits < 0) return false;
        if (node.first >= i || !meets(boxes[i], node.box)) return true;
        if ('children' in node) {
            if (node.carriers && !axisMayReach(halves[i].source, node.carriers, boxes[i], node.box)) return true;
            return visit(i, node.children[0]) && visit(i, node.children[1]);
        }
        if (halves[i].owner === halves[node.id].owner) return true;
        if (filter && !filter(halves[i].source, halves[node.id].source, boxes[i], boxes[node.id])) return true;
        if (--remaining < 0) return false;
        pairs[i].push(node.id);
        return true;
    }
    for (const [i, row] of pairs.entries()){
        if (!visit(i, root)) return;
        row.sort((a, b)=>a - b);
    }
    return pairs;
}
function joinPencils(left, right) {
    if (!left || !right) return;
    const a = left.a;
    let b = left.b;
    for (const s of [
        right.a,
        right.b
    ]){
        if (!s) continue;
        const x = s.x - a.x, y = s.y - a.y, z = s.z - a.z;
        if (!x && !y && !z) continue;
        if (!b) {
            b = s;
            continue;
        }
        const u = b.x - a.x, v = b.y - a.y, w = b.z - a.z;
        if (u * y !== v * x || u * z !== w * x || v * z !== w * y) return;
    }
    return b ? {
        a,
        b
    } : {
        a
    };
}
function pencilIndex(halves, ids) {
    const seen = new Map();
    const tree = new Array(2 * ids.length), queries = [];
    for (const [k, i] of ids.entries()){
        const { source, owner } = halves[i];
        const x = source.a.x + source.b.x, y = 2n * source.a.y;
        const z = x * x + y * y - source.dx * source.dx;
        const key = x.toString(16) + ',' + y.toString(16) + ',' + z.toString(16);
        if (seen.has(key) && seen.get(key) !== owner) return;
        seen.set(key, owner);
        const leaf = {
            a: {
                x,
                y,
                z,
                source
            }
        };
        tree[ids.length + k] = leaf;
        queries[i] = leaf;
    }
    for(let k = ids.length - 1; k > 0; k--)tree[k] = joinPencils(tree[2 * k], tree[2 * k + 1]);
    return {
        tree,
        queries
    };
}
function bandOrder(ids, boxes) {
    const byLow = ids.slice().sort((i, j)=>{
        const a = boxes[i].low, b = boxes[j].low;
        return a < b ? -1 : a > b ? 1 : 0;
    });
    const band = [];
    let high, group = -1;
    for (const i of byLow){
        const b = boxes[i];
        if (high === undefined || b.low > high) group++;
        if (high === undefined || b.high > high) high = b.high;
        band[i] = group;
    }
    for(let k = 1; k < ids.length; k++){
        if (band[ids[k - 1]] > band[ids[k]]) return ids.slice().sort((i, j)=>band[i] - band[j]);
    }
}
function motionPairs(halves, boxes, exact = false, original = false) {
    const rows = halves.map(()=>new Set());
    if (halves.length < 2) return rows.map(()=>[]);
    const horizontal = halves.map((_, i)=>i);
    const center = (b)=>b.left + b.right;
    horizontal.sort((i, j)=>{
        const a = center(boxes[i]), b = center(boxes[j]);
        return a < b ? -1 : a > b ? 1 : 0;
    });
    const reordered = exact && !original ? bandOrder(horizontal, boxes) : undefined;
    const ids = reordered ?? horizontal;
    const size = ids.length, tree = new Array(size * 2);
    for (const [k, i] of ids.entries())tree[size + k] = boxes[i];
    for(let k = size - 1; k > 0; k--)tree[k] = joined(tree[2 * k], tree[2 * k + 1]);
    const pencils = exact ? pencilIndex(halves, ids) : undefined;
    let visits = 4194304, remaining = 131072;
    function visit(i, window, k, bounds) {
        if (--visits < 0) return false;
        if (!meets(window, tree[k])) return true;
        if (k < size) {
            const group = pencils && joinPencils(pencils.tree[k], pencils.queries[i]);
            if (group && (!group.b || !rootInBox(group.a.source, group.b.source, window, tree[k], bounds))) return true;
            return visit(i, window, 2 * k, bounds) && visit(i, window, 2 * k + 1, bounds);
        }
        const j = ids[k - size], a = halves[i], b = halves[j];
        if (a.owner === b.owner) return true;
        const row = rows[Math.max(i, j)], col = Math.min(i, j);
        if (row.has(col) || !rootInBox(a.source, b.source, window, boxes[j], bounds)) return true;
        if (--remaining < 0) return false;
        row.add(col);
        return true;
    }
    for (const [i, h] of halves.entries()){
        const box = boxes[i];
        for (const p of h.tips){
            const e = h.owner.motionBounds(p);
            if (!e) continue;
            let left = scaledRange(e.low).left, right = scaledRange(e.high).right;
            const site = e.axis === undefined ? h.owner.rankedSite(p) : undefined;
            if (site) {
                const lo = scaledRange(site.cellLow).left, hi = scaledRange(site.cellHigh).right;
                if (lo < left) left = lo;
                if (hi > right) right = hi;
            }
            if (left < box.left) left = box.left;
            if (right > box.right) right = box.right;
            if (left <= right && !visit(i, {
                left,
                right,
                low: box.low,
                high: box.high
            }, 1, exact ? {
                motion: e,
                site
            } : undefined)) {
                if (visits < 0 && reordered) return motionPairs(halves, boxes, exact, true);
                return;
            }
        }
    }
    return rows.map((row)=>[
            ...row
        ].sort((a, b)=>a - b));
}
function selectTips(halves, query, pairs) {
    const chosen = new Set();
    let remaining = 262144, hits = 262144;
    const indices = halves.map((h)=>{
        const entries = [];
        for (const p of h.tips){
            const e = h.owner.motionBounds(p);
            if (e && e.axis === undefined) entries.push({
                p,
                low: e.low,
                high: e.high
            });
        }
        return intervalIndex(entries);
    });
    function mark(i, x) {
        for (const e of indices[i].hits(x)){
            if (--hits < 0) return false;
            chosen.add(e.p);
        }
        return true;
    }
    for(let i = 0; i < halves.length; i++){
        const h = halves[i];
        if (!query(h.fixedBox ?? h.source.box, (s)=>{
            if (--remaining < 0) return false;
            for (const p of intersections(h.source, s) ?? [
                at(s.a),
                at(s.b)
            ]){
                if (covers(h.source, p) && covers(s, p) && !mark(i, X(p))) return false;
            }
            return true;
        })) return;
        for (const j of pairs[i]){
            const g = halves[j];
            if (--remaining < 0) return;
            const roots = intersections(h.source, g.source);
            if (!roots) return;
            for (const p of roots){
                if (!covers(h.source, p) || !covers(g.source, p)) continue;
                if (!mark(i, X(p)) || !mark(j, X(p))) return;
            }
        }
    }
    return chosen;
}
function expandTips(owner, points, selected, prior, bits) {
    const queue = [], classes = new Map(), sites = new Map();
    for (const [i, p] of points.entries()){
        if (selected.has(p)) queue.push(i);
        const id = owner.motionBounds(p)?.joint;
        if (id === undefined) continue;
        const members = classes.get(id);
        if (members) members.push(i);
        else classes.set(id, [
            i
        ]);
    }
    function admit(i) {
        const p = points[i];
        if (!selected.has(p)) {
            selected.add(p);
            queue.push(i);
        }
    }
    for(let k = 0; k < queue.length; k++){
        const i = queue[k], p = points[i];
        if ((prior + sites.size + 1) * bits > 262144) return;
        const site = owner.rankedSite(p);
        if (!site) return;
        sites.set(p, site);
        const id = owner.motionBounds(p)?.joint;
        if (id !== undefined && classes.has(id)) {
            for (const j of classes.get(id))admit(j);
            classes.delete(id);
        }
        for (const j of [
            i - 1,
            i + 1
        ]){
            const t = points[j];
            if (!t || selected.has(t)) continue;
            const bound = owner.motionBounds(t);
            if (!bound || bound.axis !== undefined) continue;
            if (j < i ? compare(bound.low, site.cellHigh) <= 0 : compare(bound.high, site.cellLow) >= 0) admit(j);
        }
    }
    return sites;
}
function indexWindows(h, slots) {
    const bounds = (p)=>slots.get(p)?.site ?? h.owner.motionBounds(p);
    const ranges = intervalIndex(h.ranges.map(([a, b])=>({
            low: bounds(a)?.low ?? X(a),
            high: bounds(b)?.high ?? X(b)
        })));
    const labels = [];
    for (const p of h.tips){
        const site = slots.get(p)?.site;
        const e = h.owner.motionBounds(p);
        if (site) labels.push({
            p,
            low: site.cellLow,
            high: site.cellHigh
        });
        else if (e) labels.push({
            p,
            low: e.low,
            high: e.high
        });
    }
    const tips = intervalIndex(labels);
    h.occupied = ranges.contains;
    h.near = (x)=>tips.hits(x).map((t)=>t.p);
}
function replayFixed(scan) {
    const saved = new Map();
    return (box, accept)=>{
        const known = saved.get(box);
        if (known) return known.every((s)=>accept(s));
        const list = [];
        if (!scan(box, (s)=>{
            if (!accept(s)) return false;
            list.push(s);
            return true;
        })) return false;
        saved.set(box, list);
        return true;
    };
}
function unscaleBox(b) {
    return {
        left: b.left >> 96n,
        right: -(-b.right >> 96n),
        low: b.low >> 96n,
        high: -(-b.high >> 96n)
    };
}
function recoverIsland(halves, scan, bits, fixedCount) {
    const query = replayFixed(scan);
    const full = sparsePairs(halves);
    const tightenFixed = fixedCount > 0 && (!full || halves.length * fixedCount + 2 * full.reduce((n, row)=>n + row.length, 0) > 262144);
    const boxes = !full || tightenFixed ? halves.map(trimBox) : undefined;
    if (tightenFixed && boxes) for (const [i, h] of halves.entries())h.fixedBox = unscaleBox(boxes[i]);
    const pairs = full ?? trimPairs(halves, boxes, rootInBox) ?? (boxes && motionPairs(halves, boxes, true));
    if (!pairs) return false;
    const selected = selectTips(halves, query, pairs);
    if (!selected) return false;
    const slots = new Map(), rows = [], chains = [];
    const order = [];
    const clauses = [];
    const D = 1n << BigInt(bits);
    for (const { owner, tips } of halves){
        const points = [
            ...tips
        ].sort((a, b)=>compare(X(b), X(a)));
        order.push({
            owner,
            points
        });
        const sites = expandTips(owner, points, selected, slots.size, bits);
        if (!sites) return false;
        const groups = new Map();
        for (const [k, p] of points.entries()){
            const e = owner.motionBounds(p);
            if (!e || e.axis !== undefined || !selected.has(p)) continue;
            const site = sites.get(p);
            if (!site || slots.has(p)) return false;
            let group = groups.get(site.q);
            if (!group || group.lastHigh < site.lo) {
                group = {
                    ids: [],
                    joint: group?.joint ?? Symbol(),
                    lastHigh: site.hi
                };
                groups.set(site.q, group);
                chains.push(group.ids);
            } else group.lastHigh = site.hi;
            const id = rows.length;
            slots.set(p, {
                id,
                site,
                joint: group.joint
            });
            const frontier = (tip, previous)=>{
                if (!tip) return;
                const bound = owner.motionBounds(tip);
                if (!bound) return X(tip);
                if (bound.axis !== undefined || !selected.has(tip)) return previous ? bound.low : bound.high;
            };
            const before = frontier(points[k - 1], true), after = frontier(points[k + 1], false);
            if (before && compare(site.high, before) >= 0 || after && compare(site.low, after) <= 0) return false;
            rows.push({
                lo: (n, d)=>n * D >= site.lo * d && (!before || compare(site.x(n, d), before) < 0),
                hi: (n, d)=>n * D <= site.hi * d && (!after || compare(site.x(n, d), after) > 0)
            });
            group.ids.push(id);
        }
    }
    for (const h of halves)indexWindows(h, slots);
    function contact(h, x) {
        const clear = [];
        for (const p of h.near(x)){
            const m = slots.get(p);
            if (!m) {
                const e = h.owner.motionBounds(p);
                if (e && compare(e.low, x) <= 0 && compare(e.high, x) >= 0) clear.push(false);
                continue;
            }
            const { id, site } = m;
            if (compare(site.cellLow, x) > 0 || compare(site.cellHigh, x) < 0) continue;
            if (compare(site.high, x) < 0) clear.push([
                id,
                'ge',
                (n, d)=>compare(site.x(n, d), x) < 0
            ]);
            else if (compare(site.low, x) > 0) clear.push([
                id,
                'le',
                (n, d)=>compare(site.x(n, d), x) > 0
            ]);
            else clear.push(false);
        }
        const covered = h.occupied(x);
        return {
            covered,
            clear
        };
    }
    function force(c) {
        for (const term of c.clear){
            if (!term || clauses.length >= 16384) return false;
            clauses.push([
                term
            ]);
        }
        return true;
    }
    function pair(a, b) {
        if (a.covered && !force(b)) return false;
        if (b.covered && !force(a)) return false;
        if (!a.covered && !b.covered) for (const u of a.clear)for (const v of b.clear){
            if (clauses.length >= 16384) return false;
            if (u) clauses.push(v ? [
                u,
                v
            ] : [
                u
            ]);
            else if (v) clauses.push([
                v
            ]);
            else return false;
        }
        return true;
    }
    let work = 262144;
    for (const [i, h] of halves.entries()){
        const cuts = new Map();
        if (!query(h.fixedBox ?? h.source.box, (s)=>{
            work--;
            if (work < 0) return false;
            for (const p of intersections(h.source, s) ?? [
                at(s.a),
                at(s.b)
            ]){
                if (!covers(h.source, p) || !covers(s, p)) continue;
                const x = X(p);
                if (!tighten(cuts, contact(h, x), x)) return false;
            }
            return true;
        })) return false;
        if (!force({
            covered: true,
            clear: [
                ...cuts.values()
            ].map((v)=>v.term)
        })) return false;
        for (const j of pairs[i]){
            const g = halves[j];
            work -= 2;
            if (work < 0) return false;
            const roots = intersections(h.source, g.source);
            if (!roots) return false;
            for (const p of roots){
                if (covers(h.source, p) && covers(g.source, p) && !pair(contact(h, X(p)), contact(g, X(p)))) return false;
            }
        }
    }
    const chosen = solveContactRanks({
        D,
        rows,
        chains,
        clauses
    });
    if (!chosen || chosen.length !== rows.length) return false;
    for (const { id, site, joint } of slots.values()){
        const [n, d] = chosen[id];
        if (!site.place(n, d, joint)) return false;
    }
    for (const { owner, points } of order)for(let i = 1; i < points.length; i++){
        if (owner.order(points[i], points[i - 1]) >= 0) return false;
    }
    return true;
}
