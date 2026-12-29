// Generated from network-sweep.ts by scripts/build-typescript.mjs. Do not edit directly.
import { branchContact } from './network-contact.js';
import { between, compare, covers, radical, sign } from './network-order.js';
import './arc-certificate.js';
import { KJValidationError } from '../errors.js';
const X = (p)=>({
        a: p.x,
        b: p.u,
        r: p.r,
        w: p.w
    });
const Y = (p)=>({
        a: p.y,
        b: p.v,
        r: p.r,
        w: p.w
    });
function fail(reason) {
    throw new KJValidationError('Network sweep audit: ' + reason, {
        status: 'refused',
        code: 'validation_failed',
        reason
    });
}
function implicit(s, p) {
    const c = s.circle;
    if (!c) return radical(s.dx * (p.y - p.w * s.a.y) - s.dy * (p.x - p.w * s.a.x), s.dx * p.v - s.dy * p.u, p.r);
    const x = c.w * p.x - c.x * p.w, y = c.w * p.y - c.y * p.w;
    return radical(x * x + y * y + c.w * c.w * (p.u * p.u + p.v * p.v) * p.r - c.rr * p.w * p.w, 2n * c.w * (x * p.u + y * p.v), p.r);
}
export function onSweepSource(s, p) {
    return !implicit(s, p) && covers(s, p);
}
function relative(p, b) {
    const c = b.s.circle;
    if (!c) return sign(b.s.dx) * implicit(b.s, p);
    const h = radical(c.w * p.y - c.y * p.w, c.w * p.v, p.r);
    const k = sign(b.side);
    return h === k ? k * implicit(b.s, p) : -k;
}
const depth = (n)=>n?.depth ?? 0;
function update(n) {
    n.depth = 1 + Math.max(depth(n.left), depth(n.right));
    return n;
}
function rotate(n, right) {
    const side = right ? 'left' : 'right', other = right ? 'right' : 'left';
    const m = n[side];
    n[side] = m[other];
    m[other] = update(n);
    return update(m);
}
function balance(n) {
    const d = depth(n.left) - depth(n.right);
    if (Math.abs(d) < 2) return update(n);
    const left = d > 0, side = left ? 'left' : 'right', child = n[side];
    if (left ? depth(child.left) < depth(child.right) : depth(child.right) < depth(child.left)) n[side] = rotate(child, !left);
    return rotate(n, left);
}
function event(point) {
    return {
        point,
        starts: [],
        ends: []
    };
}
function prepare(points, atoms, param) {
    const events = points.map((p)=>event(p));
    let branches = 0, verticals = 0;
    function add(a, b, s, id) {
        const diff = compare(X(a.point), X(b.point));
        if (!diff) {
            if (s.circle) fail('non-monotone circular branch');
            if (compare(Y(a.point), Y(b.point)) > 0) [a, b] = [
                b,
                a
            ];
            if (a.vertical || a === b) fail('duplicate vertical interval');
            a.vertical = b;
            verticals++;
            return;
        }
        const side = BigInt(diff * sign(s.m));
        const [lo, hi] = diff < 0 ? [
            a,
            b
        ] : [
            b,
            a
        ];
        const branch = {
            s,
            below: 2 * id + Number(diff < 0),
            side,
            left: X(lo.point),
            right: X(hi.point)
        };
        lo.starts.push(branch);
        hi.ends.push(branch);
        branches++;
    }
    for (const [id, { a, b, source: s }] of atoms.entries()){
        let start = events[a];
        const end = events[b], c = s.circle;
        if (c) {
            const l = param(s, start.point), r = param(s, end.point);
            const cuts = [];
            for (const u of [
                -1n,
                1n
            ]){
                const p = {
                    x: c.x,
                    y: c.y,
                    u,
                    v: 0n,
                    w: c.w,
                    r: c.rr
                };
                if (!covers(s, p)) continue;
                const t = param(s, p);
                if (compare(l, t) < 0 && compare(t, r) < 0) cuts.push({
                    t,
                    v: event(p)
                });
            }
            for (const { v } of cuts.sort((a, b)=>compare(a.t, b.t))){
                events.push(v);
                add(start, v, s, id);
                start = v;
            }
        }
        add(start, end, s, id);
    }
    events.sort((a, b)=>compare(X(a.point), X(b.point)) || compare(Y(a.point), Y(b.point)));
    return {
        events,
        branches,
        verticals
    };
}
function projection(a, b, s) {
    const c = s.circle;
    if (!c) return -sign(s.dx);
    const d = sign(s.m);
    function half(p, depart) {
        const y = radical(c.w * p.y - c.y * p.w, c.w * p.v, p.r);
        if (y) return d * y;
        const x = radical(c.w * p.x - c.x * p.w, c.w * p.u, p.r);
        return depart ? x : -x;
    }
    const first = half(a, true), last = half(b, false);
    if (first !== last) return 2 * first;
    const order = compare(X(a), X(b));
    if (!order) fail('coincident arc endpoints');
    return order === first ? first : 3 * first;
}
function checkEvents(points, atoms, events, branches, verticals) {
    const byPoint = new Map(), vertical = new Set();
    let previous;
    for (const e of events){
        const p = e.point;
        if (previous) {
            const k = compare(X(previous), X(p)) || compare(Y(previous), Y(p));
            if (!k) fail('unrepresented extremum contact');
            if (k > 0) fail('unordered sweep events');
        }
        previous = p;
        byPoint.set(p, e);
        if (e.vertical) vertical.add(e);
    }
    for (const p of points)if (!byPoint.has(p)) fail('missing vertex event');
    if (vertical.size !== verticals) fail('incorrect vertical count');
    const pattern = new Int8Array(atoms.length), remaining = new Uint8Array(atoms.length);
    let expected = 0, turns = 0;
    for (const [id, atom] of atoms.entries()){
        const a = points[atom.a], b = points[atom.b], code = projection(a, b, atom.source);
        if (!code) {
            const k = compare(Y(a), Y(b)), lo = byPoint.get(k < 0 ? a : b), hi = byPoint.get(k < 0 ? b : a);
            if (!k || compare(X(a), X(b)) || !vertical.delete(lo) || lo.vertical !== hi) fail('incorrect vertical events');
            continue;
        }
        const n = Math.abs(code);
        pattern[id] = code;
        remaining[id] = (1 << n) - 1;
        expected += n;
        turns += n - 1;
    }
    if (vertical.size || expected !== branches || events.length !== points.length + turns) fail('incomplete event inventory');
    for (const p of points)if (!byPoint.delete(p)) fail('repeated vertex event');
    function column(v, p) {
        return v.a === p.x && v.b === p.u && v.r === p.r && v.w === p.w;
    }
    function pole(p, s, side) {
        const c = s.circle;
        return c && p.x === c.x && p.y === c.y && p.w === c.w && p.r === c.rr && p.u === BigInt(side) && p.v === 0n;
    }
    const active = new Map();
    for (const { point: p, starts, ends } of events){
        for (const b of ends){
            const lo = active.get(b);
            if (!lo || !column(b.right, p) || compare(X(lo), X(p)) >= 0) fail('unpaired sweep end');
            active.delete(b);
            const id = b.below >> 1, atom = atoms[id];
            if (!atom || !Number.isInteger(b.below) || b.below < 0 || b.below >= 2 * atoms.length || atom.source !== b.s || !pattern[id]) fail('incorrect event source');
            const right = !!(b.below & 1), a = right ? lo : p, z = right ? p : lo;
            const code = pattern[id], last = Math.abs(code) - 1;
            const i = a === points[atom.a] ? 0 : z === points[atom.b] ? last : 1;
            const dir = right ? -1 : 1;
            if (!(remaining[id] & 1 << i) || dir !== (i === 1 ? -1 : 1) * Math.sign(code) || b.side !== BigInt(dir * sign(b.s.m)) || (i === 0 ? a !== points[atom.a] : !pole(a, b.s, dir)) || (i === last ? z !== points[atom.b] : !pole(z, b.s, -dir))) fail('incorrect directed sweep leg');
            if (i !== last && !byPoint.delete(z)) fail('reused turning event');
            remaining[id] = remaining[id] ^ 1 << i;
            b.lo = lo;
            b.hi = p;
        }
        for (const b of starts){
            if (active.has(b) || !column(b.left, p) || b.column !== undefined || b.height !== undefined) fail('invalid sweep start');
            active.set(b, p);
        }
    }
    if (byPoint.size) fail('unused turning event');
    if (active.size || remaining.some(Boolean)) fail('missing sweep leg');
}
function branchHeight(b, q, column) {
    if (b.column === column) return b.height;
    const { s, side } = b, c = s.circle, { x, d } = q;
    if (c) {
        const r = c.rr * d * d - (c.w * x - c.x * d) ** 2n;
        if (r <= 0n) fail('section outside circular branch');
        b.height = {
            a: c.y * d,
            b: side,
            r,
            w: c.w * d
        };
    } else {
        const k = s.dx > 0n ? 1n : -1n;
        b.height = {
            a: k * (s.a.y * d * s.dx + (x - s.a.x * d) * s.dy),
            b: 0n,
            r: 0n,
            w: k * d * s.dx
        };
    }
    b.column = column;
    return b.height;
}
function normalX(b, p) {
    const s = b.s, c = s.circle;
    if (c) return {
        a: b.side * (c.w * p.x - c.x * p.w),
        u: b.side * c.w * p.u,
        d: c.rr
    };
    return {
        a: (s.dx > 0n ? -s.dy : s.dy) * p.w,
        u: 0n,
        d: s.dx * s.dx + s.dy * s.dy
    };
}
function derivative(a, b, p) {
    const l = normalX(a, p), h = normalX(b, p), r = p.r;
    const i = radical(l.a, l.u, r), j = radical(h.a, h.u, r);
    if (i !== j) return i - j;
    if (!i) return 0;
    return i * radical((l.a * l.a + l.u * l.u * r) * h.d - (h.a * h.a + h.u * h.u * r) * l.d, 2n * (l.a * l.u * h.d - h.a * h.u * l.d), r);
}
function positiveMinimum(a, b) {
    const c = a.s.circle, h = b.s.circle;
    if (c && h) {
        const x = h.x * c.w - c.x * h.w, y = h.y * c.w - c.y * h.w;
        const k = c.rr * h.w * h.w, l = h.rr * c.w * c.w;
        const s = sign(a.side) * (a.side !== b.side ? 1 : sign(k - l));
        if (sign(y) !== s) return sign(y) > s;
        return s * radical(x * x + y * y - k - l, 2n * a.side * b.side, k * l) > 0;
    }
    const line = c ? b.s : a.s, circle = c ?? h;
    const x = circle.x - line.a.x * circle.w, y = circle.y - line.a.y * circle.w;
    const d = (line.dx * y - line.dy * x) * (line.dx > 0n ? 1n : -1n) * (c ? -1n : 1n);
    return d > 0n && d * d > circle.rr * (line.dx * line.dx + line.dy * line.dy);
}
function checkGap(a, b) {
    const l = compare(a.left, b.left), r = compare(a.right, b.right);
    const lo = l > 0 ? a.lo : b.lo, hi = r < 0 ? a.hi : b.hi;
    const start = l ? l > 0 ? -relative(lo, b) : relative(lo, a) : compare(Y(b.lo), Y(a.lo));
    const end = r ? r < 0 ? -relative(hi, b) : relative(hi, a) : compare(Y(b.hi), Y(a.hi));
    if (start < 0 || end < 0) fail('inverted branch clearance');
    if (a.side <= 0n && b.side >= 0n) {
        if (!a.side && !b.side && !start && !end) fail('zero branch clearance');
        return;
    }
    const left = derivative(a, b, lo), right = derivative(a, b, hi);
    if (!left && !right && !start) fail('zero branch clearance');
    if (left < 0 && right > 0 && !positiveMinimum(a, b)) fail('nonpositive interior clearance');
}
export function checkSweep(points, atoms, param, witness) {
    const { events, branches, verticals } = prepare(points, atoms, param);
    checkEvents(points, atoms, events, branches, verticals);
    let root, probe, columns = 0, slab = 0, branchPairs = 0;
    function order(a, b) {
        if (a === b) return 0;
        const k = compare(branchHeight(a, probe, slab), branchHeight(b, probe, slab));
        if (!k) fail('unresolved contact in open slab');
        return k;
    }
    function interior(b, p) {
        if (compare(b.left, X(p)) >= 0 || compare(X(p), b.right) >= 0) return false;
        const c = b.s.circle;
        return !c || radical(c.w * p.y - c.y * p.w, c.w * p.v, p.r) === sign(b.side);
    }
    function adjacent(a, b) {
        if (!a || !b) return;
        branchPairs++;
        const roots = branchContact(a.s, b.s);
        if (!roots) {
            if (a.side === b.side) fail('overlapping atomic branches');
        } else {
            for (const p of roots)if (interior(a, p) && interior(b, p)) fail('unsplit interior contact');
        }
        checkGap(a, b);
    }
    function witnessLinks() {
        const next = new Map(), prev = new Map();
        let inserted = 0, removed = 0;
        function link(a, b) {
            next.set(a, b);
            prev.set(b, a);
        }
        link(undefined, undefined);
        function requireGap(a, b) {
            if (!next.has(a) || !prev.has(b) || next.get(a) !== b || prev.get(b) !== a) fail('broken active gap');
        }
        function add(b, lo, hi) {
            requireGap(lo, hi);
            if (prev.has(b) || next.has(b) || lo && order(lo, b) >= 0 || hi && order(b, hi) >= 0) fail('invalid gap insertion');
            inserted++;
            link(lo, b);
            link(b, hi);
        }
        function drop(b, lo, hi) {
            requireGap(lo, b);
            requireGap(b, hi);
            removed++;
            prev.delete(b);
            next.delete(b);
            link(lo, hi);
        }
        function check(b, lower, side) {
            requireGap(lower, b);
            if (side !== (lower ? lower.below ^ 1 : undefined)) fail('incorrect gap side');
        }
        function finish() {
            requireGap(undefined, undefined);
            if (inserted !== branches || removed !== branches || prev.size !== 1 || next.size !== 1) fail('unfinished active gaps');
        }
        return {
            add,
            drop,
            check,
            finish
        };
    }
    const links = witness ? witnessLinks() : undefined;
    function insert(n, b, lo, hi) {
        if (!n) {
            links?.add(b, lo, hi);
            adjacent(lo, b);
            adjacent(b, hi);
            return {
                b,
                depth: 1
            };
        }
        if (order(b, n.b) < 0) n.left = insert(n.left, b, lo, n.b);
        else n.right = insert(n.right, b, n.b, hi);
        return balance(n);
    }
    function removeFirst(n) {
        if (!n.left) return n.right;
        n.left = removeFirst(n.left);
        return balance(n);
    }
    function erase(n, b, lo, hi) {
        if (!n) fail('missing sweep branch');
        const k = order(b, n.b);
        if (k < 0) n.left = erase(n.left, b, lo, n.b);
        else if (k > 0) n.right = erase(n.right, b, n.b, hi);
        else {
            let left = n.left, right = n.right;
            while(left?.right)left = left.right;
            while(right?.left)right = right.left;
            links?.drop(b, left?.b ?? lo, right?.b ?? hi);
            adjacent(left?.b ?? lo, right?.b ?? hi);
            if (!left) return n.right;
            if (!right) return n.left;
            n.b = right.b;
            n.right = removeFirst(n.right);
        }
        return balance(n);
    }
    function inspect(v, next) {
        if (v.vertical && next !== v.vertical) fail('unsplit vertical interval');
        let n = root, above;
        while(n){
            const d = relative(v.point, n.b);
            if (!d) fail('unsplit endpoint contact');
            if (d < 0) {
                above = n.b;
                n = n.left;
            } else n = n.right;
        }
        if (v.vertical && above && relative(v.vertical.point, above) >= 0) fail('unsplit vertical crossing');
    }
    function predecessor(b) {
        let n = root, lo;
        while(n){
            const k = order(b, n.b);
            if (k < 0) n = n.left;
            else if (k > 0) {
                lo = n.b;
                n = n.right;
            } else {
                if (n.left) {
                    n = n.left;
                    while(n.right)n = n.right;
                    return n.b;
                }
                return lo;
            }
        }
        fail('missing witness branch');
    }
    const first = new Map();
    for(let i = 0; i < events.length;){
        const x = X(events[i].point);
        let j = i + 1;
        while(j < events.length && !compare(x, X(events[j].point))){
            if (!compare(Y(events[j - 1].point), Y(events[j].point))) fail('unrepresented extremum contact');
            j++;
        }
        for(let k = i; k < j; k++)for (const b of events[k].ends)root = erase(root, b);
        for(let k = i; k < j; k++)inspect(events[k], events[k + 1]);
        columns++;
        let fresh = false;
        for(let k = i; k < j; k++)for (const b of events[k].starts){
            if (!fresh) {
                fresh = true;
                slab++;
                if (j === events.length) fail('missing right slab');
                probe = between(x, X(events[j].point));
                if (!probe) fail('empty right slab');
            }
            root = insert(root, b);
            if (witness) {
                const id = witness.component[atoms[b.below >> 1].a];
                const prior = first.get(id);
                if (witness.missing.has(id) && (!prior || order(b, prior) < 0)) first.set(id, b);
            }
        }
        if (witness) {
            for (const [id, b] of first){
                const prev = predecessor(b);
                const side = prev ? prev.below ^ 1 : undefined;
                links.check(b, prev, side);
                witness.accept(id, b.below, side);
                witness.missing.delete(id);
            }
            first.clear();
        }
        i = j;
    }
    links?.finish();
    if (root || branchPairs > 3 * branches) fail('incomplete sweep');
    return {
        branchPairs,
        branches,
        verticals,
        columns
    };
}
