// Generated from algebraic-boundary.ts by scripts/build-typescript.mjs. Do not edit directly.
import { slabLedger, slabGridEvents } from './network-slab-budget.js';
import { checkSweep, onSweepSource } from './network-sweep.js';
import { checkEmbedding } from './network-embedding.js';
import { between as auditBetween, position, covers as auditCovers, compare as auditCompare, radical as auditRadical, sign as auditSign } from './network-order.js';
import { checkDirectedCover } from './network-directed.js';
import { checkRepresentatives, checkSourceBinding } from './network-source.js';
import { bindAtoms } from './network-atoms.js';
import { recoverContacts } from './contact-recovery.js';
import { checkSourceMotion } from './network-motion.js';
import { branchContact } from './network-contact.js';
import { AngularCuts, contactCapacity, RefineAngle, RetryDyadicOrder } from './angular-cuts.js';
import { eventRunner } from './contour-wasm.js';
import { KJValidationError } from '../errors.js';
import { deepFreeze } from '../utils.js';
import { dyadic } from './planar-certificate.js';
import { at, between, compare, covers, endpoint, floorRoot, intersections, overlaps, piece, radical, sign, slice } from './arc-certificate.js';
const zero = {
    a: 0n,
    b: 0n,
    r: 0n,
    w: 1n
};
const one = {
    ...zero,
    a: 1n
};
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
const cmp = (a, b)=>{
    if (a.r === 0n && b.r === 0n && a.w === b.w && a.w > 0n) {
        if (a.x !== b.x) return a.x < b.x ? -1 : 1;
        return a.y === b.y ? 0 : a.y < b.y ? -1 : 1;
    }
    return compare(X(a), X(b)) || compare(Y(a), Y(b));
};
function reject(reason, code = 'invalid_input') {
    throw new KJValidationError('Algebraic Boolean refused: ' + reason, {
        status: 'refused',
        code,
        reason
    });
}
function parameter(e, p) {
    const x = p.x - e.a.x * p.w, y = p.y - e.a.y * p.w;
    const a = e.dx * x + e.dy * y, b = e.dx * p.u + e.dy * p.v;
    if (!e.m) return {
        a,
        b,
        r: p.r,
        w: p.w * (e.dx * e.dx + e.dy * e.dy)
    };
    if (!radical(x, p.u, p.r) && !radical(y, p.v, p.r)) return zero;
    const c = e.dx * y - e.dy * x, d = e.dx * p.v - e.dy * p.u;
    const m = e.m, n = e.n, h = n * n - m * m, k = 2n * m * n;
    const A = k * a + h * c, B = k * b + h * d, C = k * a - 2n * m * m * c, D = k * b - 2n * m * m * d;
    const r = p.r, den = C * C - D * D * r;
    if (!den) {
        const root = floorRoot(r), w = C + D * root;
        if (!w || root * root !== r) reject('singular parameter', 'validation_failed');
        return {
            ...zero,
            a: w < 0n ? -(A + B * root) : A + B * root,
            w: w < 0n ? -w : w
        };
    }
    const s = den < 0n ? -1n : 1n;
    return {
        a: s * (A * C - B * D * r),
        b: s * (B * C - A * D),
        r,
        w: s * den
    };
}
function probe(s) {
    const t = between(s.lo, s.hi);
    if (!t) reject('span isolation budget', 'precision_exhausted');
    const { m, n, dx, dy, a } = s.source;
    const u = t.x, v = t.d - u;
    const w = n * n * t.d * t.d + m * m * (u - v) * (u - v);
    const along = u * (n * n * t.d + m * m * (u - v)), normal = 2n * m * n * u * v;
    return {
        x: a.x * w + along * dx + normal * dy,
        y: a.y * w + along * dy - normal * dx,
        u: 0n,
        v: 0n,
        r: 0n,
        w
    };
}
const min = (a, b)=>a < b ? a : b;
const max = (a, b)=>a > b ? a : b;
const abs = (a)=>a < 0n ? -a : a;
function bounds(e) {
    const { a, b, dx, dy, m, n } = e;
    const pad = (abs(m) * (abs(dx) + abs(dy)) + 2n * n - 1n) / (2n * n);
    return {
        left: min(a.x, b.x) - pad,
        right: max(a.x, b.x) + pad,
        low: min(a.y, b.y) - pad,
        high: max(a.y, b.y) + pad
    };
}
const trimUnit = 1n << 64n;
const sqrt2Scaled = floorRoot(2n * trimUnit * trimUnit);
const sqrt3Scaled = floorRoot(3n * trimUnit * trimUnit);
function floorQuotient(n, d) {
    return n < 0n ? -((-n + d - 1n) / d) : n / d;
}
function tipBox(p, r, owner) {
    const bits = owner.proxyBits(p);
    const pad = bits ? -floorQuotient(-r * trimUnit, 1n << BigInt(bits - 3)) : 0n;
    const root = !p.r ? 0n : p.r === 2n ? sqrt2Scaled : p.r === 3n ? sqrt3Scaled : floorRoot(p.r * trimUnit * trimUnit);
    const x = p.x * trimUnit + p.u * root, y = p.y * trimUnit + p.v * root;
    return {
        left: floorQuotient(x + min(p.u, 0n), p.w) - pad,
        right: -floorQuotient(-x - max(p.u, 0n), p.w) + pad,
        low: floorQuotient(y + min(p.v, 0n), p.w) - pad,
        high: -floorQuotient(-y - max(p.v, 0n), p.w) + pad
    };
}
function mayReachBox(box, d) {
    const scale = trimUnit / 2n;
    const x0 = d.x0 * scale - box.right, x1 = d.x1 * scale - box.left;
    const y0 = d.y0 * scale - box.high, y1 = d.y1 * scale - box.low;
    const dx = max(0n, max(x0, -x1)), dy = max(0n, max(y0, -y1));
    const large = d.large * scale;
    if (dx * dx + dy * dy > large * large) return false;
    const ux = max(x1, -x0), uy = max(y1, -y0), small = d.small * scale;
    return ux * ux + uy * uy >= small * small;
}
function translationCluster(arcs, sorted) {
    if (arcs.length <= 16) return arcs;
    let large = 0n, small = abs(arcs[0].dx);
    for (const e of arcs){
        if (!e.trim) return arcs;
        const d = abs(e.dx);
        large = max(large, d);
        small = min(small, d);
    }
    if (2n * small >= large) return arcs;
    const order = sorted ?? arcs.slice().sort((a, b)=>sign(abs(a.dx) - abs(b.dx)));
    let cutoff = large, num = 2n, den = 1n;
    for(let i = 16; i < order.length; i++){
        const prev = abs(order[i - 1].dx), next = abs(order[i].dx);
        if (next * den > prev * num) {
            num = next;
            den = prev;
            cutoff = 2n * next;
        }
    }
    const core = arcs.filter((e)=>2n * abs(e.dx) < cutoff);
    return core.length >= 16 ? core : arcs;
}
function supportStrip(arcs) {
    if (arcs.length < 16) return;
    const sources = translationCluster(arcs);
    const { x, y } = offsetAxis(sources);
    if (!x || !y) return;
    const u = abs(y), v = y > 0n ? -x : x;
    const column = (e)=>(u * (e.a.x + e.b.x) + 2n * v * e.a.y) * (trimUnit / 2n);
    let lo = column(sources[0]), hi = lo, diameter = 0n;
    for (const e of sources){
        diameter = max(diameter, abs(e.dx));
        const q = column(e);
        lo = min(lo, q);
        hi = max(hi, q);
    }
    const rr = (diameter * (trimUnit / 2n)) ** 2n * (x * x + y * y);
    function band(box) {
        const q = trimProjection(box, u, v), gap = max(lo - q.hi, q.lo - hi);
        if (gap <= 0n) return;
        const d = floorRoot(max(0n, rr - gap * gap)) + 1n, p = trimProjection(box, x, y);
        return {
            lo: -floorQuotient(-2n * (p.lo - d), trimUnit),
            hi: floorQuotient(2n * (p.hi + d), trimUnit)
        };
    }
    return {
        x,
        y,
        band,
        diameter
    };
}
const powerUnit = 1n << 320n;
function supportFrame(a, l, u) {
    if (l.b || u.b || l.w <= 0n || u.w <= 0n) return;
    const x = a.a.x + a.b.x, y = 2n * a.a.y, d = abs(a.dx);
    const left = 2n * l.a - x * l.w, right = 2n * u.a - x * u.w;
    if (left < 0n && right > 0n) return;
    const east = left >= 0n, edge = east ? x + d : x - d;
    const lo = floorQuotient((2n * l.a - edge * l.w) * powerUnit, l.w);
    const hi = -floorQuotient((edge * u.w - 2n * u.a) * powerUnit, u.w);
    const z0 = east ? -hi : lo, z1 = east ? -lo : hi, r = d * powerUnit;
    if (z0 < 0n || z1 > r || z0 > z1) return;
    const lower = floorRoot(z0 * (2n * r - z0)), upper = floorRoot(z1 * (2n * r - z1)) + 1n;
    const south = sign(a.m) === sign(a.dx);
    const dy = south ? {
        lo: -upper,
        hi: -lower
    } : {
        lo: lower,
        hi: upper
    };
    if (4n * z0 >= r) {
        const shift = (edge - x) * powerUnit, vertical = south ? -d : d;
        return {
            x,
            y,
            edge: x,
            base: y + vertical,
            dx: {
                lo: lo + shift,
                hi: hi + shift
            },
            dy: {
                lo: dy.lo - vertical * powerUnit,
                hi: dy.hi - vertical * powerUnit
            }
        };
    }
    return {
        x,
        y,
        edge,
        base: y,
        dx: {
            lo,
            hi
        },
        dy
    };
}
function powerBounds(node, cache) {
    const known = cache.get(node);
    if (known) return known;
    let bounds;
    if ('leaf' in node) {
        const { x0: x, y0: y, large: r } = node.disks;
        const fixed = (v)=>({
                lo: v,
                hi: v
            });
        bounds = {
            left: fixed(x - r),
            right: fixed(x + r),
            low: fixed(y - r),
            high: fixed(y + r)
        };
    } else {
        const a = powerBounds(node.children[0], cache), b = powerBounds(node.children[1], cache);
        const hull = (s, t)=>({
                lo: min(s.lo, t.lo),
                hi: max(s.hi, t.hi)
            });
        bounds = {
            left: hull(a.left, b.left),
            right: hull(a.right, b.right),
            low: hull(a.low, b.low),
            high: hull(a.high, b.high)
        };
    }
    cache.set(node, bounds);
    return bounds;
}
function powerProduct(a, b, c, d) {
    const ac = a * c, ad = a * d, bc = b * c, bd = b * d;
    return {
        lo: min(min(ac, ad), min(bc, bd)),
        hi: max(max(ac, ad), max(bc, bd))
    };
}
function powerSquare(a, b) {
    const l = a * a, h = b * b;
    return {
        lo: a <= 0n && b >= 0n ? 0n : min(l, h),
        hi: max(l, h)
    };
}
function mayMeetPower(q, d, e) {
    const { edge: x, base: y, dx, dy } = q;
    const h = powerProduct(x - e.left.hi, x - e.left.lo, x - e.right.hi, x - e.right.lo);
    const v = powerProduct(y - e.low.hi, y - e.low.lo, y - e.high.hi, y - e.high.lo);
    const sx = powerSquare(x - d.x1, x - d.x0), sy = powerSquare(y - d.y1, y - d.y0);
    const lo = max(h.lo + sy.lo, v.lo + sx.lo), hi = min(h.hi + sy.hi, v.hi + sx.hi);
    const tx = powerProduct(q.x - d.x1, q.x - d.x0, dx.lo, dx.hi);
    const ty = powerProduct(q.y - d.y1, q.y - d.y0, dy.lo, dy.hi);
    return lo * powerUnit + 2n * (tx.lo + ty.lo) <= 0n && hi * powerUnit + 2n * (tx.hi + ty.hi) >= 0n;
}
function mergePowerSegments(a, b) {
    const before = (p, q)=>p.x < q.x || p.x === q.x && (p.y < q.y || p.y === q.y && p.k < q.k);
    const lo = before(a[0], b[0]) ? a[0] : b[0], hi = before(a[1], b[1]) ? b[1] : a[1];
    const x = hi.x - lo.x, y = hi.y - lo.y, k = hi.k - lo.k;
    for (const p of [
        a[0],
        a[1],
        b[0],
        b[1]
    ]){
        if (p === lo || p === hi) continue;
        const u = p.x - lo.x, v = p.y - lo.y, w = p.k - lo.k;
        if (x * v !== y * u || x * w !== k * u || y * w !== k * v) return;
    }
    return [
        lo,
        hi
    ];
}
function powerSegment(node, cache) {
    const known = cache.get(node);
    if (known !== undefined) return known;
    let result = null;
    if ('leaf' in node) {
        const { x0: x, y0: y, large: r } = node.disks;
        const p = {
            x,
            y,
            k: x * x + y * y - r * r
        };
        result = [
            p,
            p
        ];
    } else {
        const a = powerSegment(node.children[0], cache);
        const b = a && powerSegment(node.children[1], cache);
        if (a && b) result = mergePowerSegments(a, b) ?? null;
    }
    cache.set(node, result);
    return result;
}
function powerSign(q, b) {
    const { edge: x, base: y, dx, dy } = q;
    const base = (x * x + y * y + b.k - 2n * (x * b.x + y * b.y)) * powerUnit;
    const tx = 2n * (q.x - b.x), ty = 2n * (q.y - b.y);
    const l = tx * dx.lo, r = tx * dx.hi, d = ty * dy.lo, u = ty * dy.hi;
    if (base + min(l, r) + min(d, u) > 0n) return 1;
    if (base + max(l, r) + max(d, u) < 0n) return -1;
    return 0;
}
function mayMeetSegment(q, s) {
    if (!s) return true;
    const first = powerSign(q, s[0]);
    return first === 0 || first !== powerSign(q, s[1]);
}
class CoupledRefinement extends RefineAngle {
    alternate;
    constructor(primary, alternate){
        super(primary.group, primary.bits, primary.phase, primary.obstacle);
        this.alternate = alternate;
    }
}
function exhaustedContact(error) {
    return error instanceof KJValidationError && error.details?.code === 'precision_exhausted';
}
function supportReplayIndex(sources) {
    const root = tree(sources);
    const parents = new Map(), leaves = new Map();
    function index(node) {
        if ('leaf' in node) {
            const owner = node.leaf.trim.owner;
            const list = leaves.get(owner);
            if (list) list.push(node);
            else leaves.set(owner, [
                node
            ]);
            return;
        }
        for (const child of node.children){
            parents.set(child, node);
            index(child);
        }
    }
    index(root);
    function paths(owners) {
        const allowed = new Set();
        for (const owner of owners){
            const list = leaves.get(owner);
            if (!list) reject('missing contact owner', 'validation_failed');
            for (const leaf of list){
                let node = leaf;
                while(node && !allowed.has(node)){
                    allowed.add(node);
                    node = parents.get(node);
                }
            }
        }
        return allowed;
    }
    return {
        root,
        paths
    };
}
function clearedClusters(sources, test) {
    const cleared = new Set();
    if (sources.length < 33) return cleared;
    function split(group, vertical) {
        const items = group.map((s)=>{
            const r = abs(s.dx) / 2n, m = vertical ? s.a.y : (s.a.x + s.b.x) / 2n;
            return {
                s,
                lo: m - r,
                hi: m + r
            };
        });
        items.sort((a, b)=>sign(a.lo - b.lo));
        for(let i = 0; i < items.length;){
            const start = i;
            let top = items[i++].hi;
            while(i < items.length && items[i].lo <= top)top = max(top, items[i++].hi);
            if (i - start < 32) continue;
            const chunk = items.slice(start, i).map((v)=>v.s);
            if (!vertical) {
                split(chunk, true);
                continue;
            }
            if (chunk.length === sources.length) continue;
            const family = circlePencil(chunk, true);
            if (!family || family.members.size !== chunk.length) continue;
            for (const q of chunk){
                try {
                    for (const { p } of family.contacts)if (covers(q, p)) test(q, p);
                    cleared.add(q);
                } catch (error) {
                    if (!(error instanceof RefineAngle)) throw error;
                }
            }
        }
    }
    split(sources, false);
    return cleared;
}
function checkTrimSupports(edges, retry, representatives = edges, pending, plan = retry?.plan) {
    const halves = new Map();
    const occupied = edges.some((e)=>e.trim?.owner.occupied);
    for (const s of edges){
        const trim = s.trim;
        if (!trim) continue;
        const id = 2 * trim.owner.group + Number(sign(s.m) === sign(s.dx));
        let h = halves.get(id);
        if (!h) {
            h = {
                source: s,
                tips: [],
                ranges: []
            };
            halves.set(id, h);
        }
        if (occupied) {
            const a = trim.index ? trim.end : trim.start, b = trim.index ? trim.start : trim.end;
            h.ranges.push({
                a,
                b,
                lo: trim.owner.motionBounds(a)?.low ?? X(a),
                hi: trim.owner.motionBounds(b)?.high ?? X(b)
            });
        }
        if (trim.owner.proxyBits(trim.start)) h.tips.push(trim.start);
        if (trim.owner.proxyBits(trim.end)) h.tips.push(trim.end);
    }
    const rows = [
        ...halves.values()
    ];
    if (rows.length < 2 && !retry && !occupied) return;
    if (!rows.some((h)=>h.tips.length)) return;
    const decision = plan && !plan.batch && !plan.repair;
    if (decision) rows.sort(({ source: a }, { source: b })=>sign(a.a.x + a.b.x - b.a.x - b.b.x) || sign(a.a.y - b.a.y) || sign(abs(a.dx) - abs(b.dx)) || Number(sign(a.m) === sign(a.dx)) - Number(sign(b.m) === sign(b.dx)));
    const lookup = new Map();
    for (const h of rows){
        if (h.tips.length > 1) h.tips = [
            ...new Set(h.tips)
        ].sort(cmp);
        if (h.ranges.length > 1) {
            h.ranges.sort((a, b)=>compare(a.lo, b.lo));
            for(let i = 1; i < h.ranges.length; i++){
                const prev = h.ranges[i - 1], current = h.ranges[i];
                if (compare(prev.hi, current.hi) > 0) current.hi = prev.hi;
            }
        }
        lookup.set(h.source, h);
    }
    function probe(h, p) {
        const owner = h.source.trim.owner;
        let lo = 0, hi = h.tips.length;
        while(lo < hi){
            const k = lo + hi >>> 1;
            if (owner.order(h.tips[k], p) < 0) lo = k + 1;
            else hi = k;
        }
    }
    function permanentRanges(h) {
        const owner = h.source.trim.owner;
        const sorted = h.ranges.slice().sort((i, j)=>compare(X(i.a), X(j.a)));
        const ranges = [];
        function edge(tip, left) {
            const bounds = owner.motionBounds(tip);
            if (!bounds) return X(tip);
            const window = bounds.axisWindow;
            if (left) return window && compare(window.high, bounds.high) < 0 ? window.high : bounds.high;
            return window && compare(window.low, bounds.low) > 0 ? window.low : bounds.low;
        }
        for(let i = 0; i < sorted.length;){
            const a = sorted[i].a;
            let b = sorted[i++].b;
            while(i < sorted.length && compare(X(sorted[i].a), X(b)) <= 0){
                const end = sorted[i++].b;
                if (compare(X(end), X(b)) > 0) b = end;
            }
            const lo = edge(a, true), hi = edge(b, false);
            if (compare(lo, hi) <= 0) ranges.push({
                lo,
                hi
            });
        }
        return ranges;
    }
    function permanent(h, p) {
        return containsX(h.required ??= permanentRanges(h), X(p));
    }
    function check(h, p, opponent) {
        try {
            probe(h, p);
        } catch (error) {
            if (!(error instanceof RefineAngle)) throw error;
            let request = error;
            if (occupied && opponent) {
                for (const id of [
                    2 * opponent.group,
                    2 * opponent.group + 1
                ]){
                    const other = halves.get(id);
                    if (!other || !possible(other, p)) continue;
                    try {
                        probe(other, p);
                    } catch (alternate) {
                        if (!(alternate instanceof RefineAngle)) throw alternate;
                        if (permanent(other, p)) break;
                        if (permanent(h, p)) {
                            request = alternate;
                            break;
                        }
                        if (foreign(h, p)) break;
                        if (!retry) throw new CoupledRefinement(error, alternate);
                        if (retry.plan) {
                            const plan = retry.plan;
                            plan.coupled = true;
                            if (plan.repair) {
                                plan.participants.add(error.group);
                                const first = plan.released.get(error.group), second = plan.released.get(alternate.group);
                                if (first !== undefined) {
                                    if (second !== undefined) pending?.defer(error, alternate);
                                    return;
                                }
                            } else if (!plan.batch) return;
                        }
                        break;
                    }
                }
            }
            if (!retry) throw request;
            if (requestPrecision(retry, request, true)) pending?.changed.add(request.group);
        }
    }
    function possible(h, p) {
        return covers(h.source, p) && containsX(h.ranges, X(p));
    }
    function containsX(ranges, x) {
        let first = 0, last = ranges.length;
        while(first < last){
            const mid = first + last >>> 1;
            if (compare(ranges[mid].lo, x) <= 0) first = mid + 1;
            else last = mid;
        }
        return first > 0 && compare(x, ranges[first - 1].hi) <= 0;
    }
    function reaches(owner, p) {
        const a = halves.get(2 * owner.group), b = halves.get(2 * owner.group + 1);
        return a && possible(a, p) || b && possible(b, p);
    }
    if (retry || occupied) {
        const ordinary = (occupied ? edges : representatives).filter((e)=>!e.trim);
        if (ordinary.length) {
            if (occupied) boundTrims(ordinary);
            if (decision) ordinary.sort((a, b)=>sign(a.a.x - b.a.x) || sign(a.a.y - b.a.y) || sign(a.b.x - b.b.x) || sign(a.b.y - b.b.y) || sign(a.m * b.n - b.m * a.n));
            const index = tree(ordinary);
            for (const h of rows){
                const a = h.source, r = abs(a.dx) / 2n;
                const complete = new Set();
                for (const tip of h.tips){
                    const box = tipBox(tip, r, a.trim.owner);
                    function scan(node) {
                        if (node.right < box.left || node.left > box.right || node.high < box.low || node.low > box.high) return;
                        if (complete.has(node)) return;
                        if ('leaf' in node) {
                            const b = node.leaf;
                            complete.add(node);
                            for (const p of intersections(a, b) ?? [
                                at(b.a),
                                at(b.b)
                            ])if (covers(a, p) && covers(b, p)) check(h, p);
                        } else {
                            for (const child of node.children)scan(child);
                            if (node.children.every((child)=>complete.has(child))) complete.add(node);
                        }
                    }
                    scan(index);
                }
            }
        }
        if (rows.length < 2) return;
    }
    const sources = rows.map((h)=>h.source), pencil = circlePencil(sources, true);
    const shared = new Map();
    function findWitness(p) {
        const owners = new Set();
        for (const h of rows){
            const e = h.source, owner = e.trim.owner;
            if (owners.has(owner)) continue;
            const x = 2n * p.x - (e.a.x + e.b.x) * p.w, y = 2n * (p.y - e.a.y * p.w);
            const r = e.dx * p.w;
            if (radical(x * x + y * y + 4n * (p.u * p.u + p.v * p.v) * p.r - r * r, 4n * (x * p.u + y * p.v), p.r)) continue;
            if (covers(e, p) && permanent(h, p)) owners.add(owner);
            if (owners.size === 2) break;
        }
        return owners;
    }
    let lastHalf;
    const blockers = [];
    function foreign(h, p) {
        if (rows.length < 3) return false;
        if (pencil) {
            for (const contact of pencil.contacts)if (!cmp(contact.p, p)) {
                let owners = shared.get(contact.p);
                if (!owners) shared.set(contact.p, owners = findWitness(contact.p));
                return owners.size > Number(owners.has(h.source.trim.owner));
            }
        }
        if (lastHalf !== h) {
            blockers.length = 0;
            scanHalf(h, blockers);
            blockers.sort(cmp);
            lastHalf = h;
        }
        let lo = 0, hi = blockers.length;
        while(lo < hi){
            const mid = lo + hi >>> 1;
            if (cmp(blockers[mid], p) < 0) lo = mid + 1;
            else hi = mid;
        }
        return lo < blockers.length && !cmp(blockers[lo], p);
    }
    if (pencil) for (const { p, incident } of pencil.contacts){
        const owners = occupied ? new Set(incident.filter((e)=>possible(lookup.get(e), p)).map((e)=>e.trim.owner)) : undefined;
        for (const e of incident){
            if (owners && owners.size <= Number(owners.has(e.trim.owner))) continue;
            let opponent;
            if (owners) for (const candidate of owners){
                if (candidate !== e.trim.owner) {
                    opponent = candidate;
                    break;
                }
            }
            check(lookup.get(e), p, opponent);
        }
    }
    if (pencil && !pencil.other) return;
    const spatial = sources.slice().sort((a, b)=>sign(a.a.y - b.a.y));
    const index = radialSupportIndex(spatial);
    let fullReplay;
    let otherReplay;
    const strip = supportStrip(sources);
    let west = sources[0].a.x, east = west;
    for (const s of sources){
        west = min(west, min(s.a.x, s.b.x));
        east = max(east, max(s.a.x, s.b.x));
    }
    function nearEnd(box, d, l, u) {
        if (l.b || u.b || l.w <= 0n || u.w <= 0n) return true;
        const unit = trimUnit / 2n;
        const dy = max(0n, max(d.y0 * unit - box.high, box.low - d.y1 * unit));
        if (!dy) return true;
        const left = max(2n * west, d.x0 - d.large), right = min(2n * east, d.x1 + d.large);
        const height = 2n * dy * dy, scale = d.large * trimUnit * trimUnit;
        return height * l.w <= scale * (right * l.w - 2n * l.a) && height * u.w <= scale * (2n * u.a - left * u.w);
    }
    const powers = new Map();
    const segments = new Map();
    function visit(node, h, box, visited, band, l, u, complete, collect, frame, pass) {
        const a = h.source;
        if (node.family === a.trim.owner) return;
        if (strip && band && node.disks.large <= strip.diameter) {
            const { x, y } = strip, { x0, x1, y0, y1 } = node.disks;
            if (x * x0 + min(y * y0, y * y1) > band.hi || x * x1 + max(y * y0, y * y1) < band.lo) return;
        }
        if (!mayReachBox(box, node.disks)) return;
        if (pass?.allowed && !pass.allowed.has(node)) return;
        if (complete.has(node) || !nearEnd(box, node.disks, l, u)) return;
        if (frame && !mayMeetPower(frame, node.disks, powerBounds(node, powers))) return;
        if (!pass?.allowed) {
            if (frame && 'children' in node && !mayMeetSegment(frame, powerSegment(node, segments))) return;
        }
        if ('leaf' in node) {
            complete.add(node);
            const b = node.leaf, owner = b.trim.owner;
            if (visited.has(owner)) return;
            visited.add(owner);
            for (const p of intersections(a, b) ?? [])if (covers(a, p) && (!occupied || reaches(owner, p))) {
                if (pass?.conflicts) {
                    try {
                        probe(h, p);
                    } catch (error) {
                        if (!(error instanceof RefineAngle)) throw error;
                        pass.conflicts.add(owner);
                        break;
                    }
                } else if (!collect) check(h, p, owner);
                else for (const id of [
                    2 * owner.group,
                    2 * owner.group + 1
                ]){
                    const other = halves.get(id);
                    if (other && covers(other.source, p) && permanent(other, p)) {
                        collect.push(p);
                        break;
                    }
                }
            }
        } else {
            for (const child of node.children)visit(child, h, box, visited, band, l, u, complete, collect, frame, pass);
            if (node.children.every((child)=>complete.has(child) || pass?.allowed && !pass.allowed.has(child))) complete.add(node);
        }
    }
    function scanHalf(h, collect) {
        const a = h.source, search = pencil?.members.has(a) ? pencil.other : index;
        if (!search || !h.tips.length) return;
        const owner = a.trim.owner, r = abs(a.dx) / 2n;
        function scan(root, pass) {
            const visited = new Set(), complete = new Set();
            for (const tip of h.tips){
                const box = tipBox(tip, r, owner);
                const bounds = owner.motionBounds(tip);
                const frame = rows.length >= 8 ? supportFrame(a, bounds.low, bounds.high) : undefined;
                visit(root, h, box, visited, strip?.band(box), bounds.low, bounds.high, complete, collect, frame, pass);
                if (pass?.allowed && visited.size === pass.targets) break;
            }
            return visited;
        }
        if (collect || rows.length < 8) {
            scan(search);
            return;
        }
        const conflicts = new Set();
        scan(search, {
            conflicts
        });
        if (!conflicts.size) return;
        const replay = search === index ? fullReplay ??= supportReplayIndex(spatial) : otherReplay ??= supportReplayIndex(sources.filter((s)=>!pencil.members.has(s)));
        const seen = scan(replay.root, {
            allowed: replay.paths(conflicts),
            targets: conflicts.size
        });
        for (const candidate of conflicts)if (!seen.has(candidate)) reject('lost contact owner during replay', 'validation_failed');
    }
    const cleared = clearedClusters(sources, (s, p)=>probe(lookup.get(s), p));
    for (const h of rows)if (!cleared.has(h.source)) scanHalf(h);
}
function boundTrims(edges) {
    for (const e of edges){
        const t = e.trim;
        if (!t) {
            const b = bounds(e);
            e.box = {
                left: b.left * trimUnit,
                right: b.right * trimUnit,
                low: b.low * trimUnit,
                high: b.high * trimUnit
            };
            continue;
        }
        const r = abs(e.dx) / 2n, owner = t.owner;
        const cx = e.a.x + e.dx / 2n;
        const a = tipBox(t.start, r, owner), b = tipBox(t.end, r, owner);
        const left = min(a.left, b.left), right = max(a.right, b.right);
        let low = min(a.low, b.low), high = max(a.high, b.high);
        if (left <= cx * trimUnit && cx * trimUnit <= right) {
            if (sign(e.m) === sign(e.dx)) low = (e.a.y - r) * trimUnit;
            else high = (e.a.y + r) * trimUnit;
        }
        if (sign(e.m) === sign(e.dx)) high = min(high, e.a.y * trimUnit);
        else low = max(low, e.a.y * trimUnit);
        e.box = {
            left,
            right,
            low,
            high
        };
    }
}
function radialSupportIndex(sources) {
    if (sources.length < 32) return tree(sources);
    const disks = sources.map((source)=>{
        const x = source.a.x + source.b.x, y = 2n * source.a.y, r = source.dx;
        return {
            source,
            x,
            y,
            k: x * x + y * y - r * r
        };
    });
    const a = disks[0], b = disks.find((p)=>p.x !== a.x || p.y !== a.y);
    if (!b) return tree(sources);
    const u = b.x - a.x, v = b.y - a.y, h = b.k - a.k;
    const c = disks.find((p)=>u * (p.y - a.y) !== v * (p.x - a.x));
    if (!c) return tree(sources);
    const w = c.x - a.x, z = c.y - a.y, j = c.k - a.k;
    const W = 2n * (u * z - v * w), X = h * z - v * j, Y = u * j - h * w;
    const level = a.k * W - 2n * (a.x * X + a.y * Y);
    if (disks.some((p)=>p.k * W - 2n * (p.x * X + p.y * Y) !== level)) return tree(sources);
    const rays = disks.map(({ source, x, y })=>{
        const dx = x * W - X, dy = y * W - Y;
        const flip = dy < 0n || !dy && dx < 0n;
        return {
            source,
            x: flip ? -dx : dx,
            y: flip ? -dy : dy,
            flip
        };
    });
    rays.sort((p, q)=>{
        const a = !p.x && !p.y, b = !q.x && !q.y;
        if (a || b) return Number(b) - Number(a);
        return sign(p.y * q.x - p.x * q.y) || Number(p.flip) - Number(q.flip) || sign(p.y - q.y) || sign(p.x - q.x);
    });
    return tree(rays.map((p)=>p.source), true);
}
function tree(ring, ordered = false) {
    if (ring.length === 1) {
        const leaf = ring[0];
        const node = {
            ...leaf.box,
            leaf,
            family: leaf.trim?.owner
        };
        if (leaf.disk) {
            const x = leaf.a.x + leaf.b.x, y = 2n * leaf.a.y, d = abs(leaf.dx);
            node.disks = {
                x0: x,
                x1: x,
                y0: y,
                y1: y,
                small: d,
                large: d
            };
        }
        return node;
    }
    const box = ring.reduce(({ left, right, low, high }, { box: b })=>({
            left: min(left, b.left),
            right: max(right, b.right),
            low: min(low, b.low),
            high: max(high, b.high)
        }), ring[0].box);
    const horizontal = box.right - box.left >= box.high - box.low;
    const center = ({ box: b })=>horizontal ? b.left + b.right : b.low + b.high;
    const disksOnly = ring.every((s)=>s.disk);
    const sorted = ordered ? ring : ring.slice().sort((a, b)=>sign(center(a) - center(b)) || (disksOnly ? sign(abs(a.dx) - abs(b.dx)) : 0));
    const mid = sorted.length >> 1;
    const a = tree(sorted.slice(0, mid), ordered), b = tree(sorted.slice(mid), ordered);
    const l = a.disks, r = b.disks;
    const disks = l && r ? {
        x0: min(l.x0, r.x0),
        x1: max(l.x1, r.x1),
        y0: min(l.y0, r.y0),
        y1: max(l.y1, r.y1),
        small: min(l.small, r.small),
        large: max(l.large, r.large)
    } : undefined;
    return {
        ...box,
        children: [
            a,
            b
        ],
        family: a.family === b.family ? a.family : undefined,
        disks
    };
}
function strictlyNested(e, d) {
    const diameter = abs(e.dx);
    const gap = max(d.small - diameter, diameter - d.large);
    if (gap <= 0n) return false;
    const x = e.a.x + e.b.x, y = 2n * e.a.y;
    const dx = max(x - d.x0, d.x1 - x), dy = max(y - d.y0, d.y1 - y);
    return dx * dx + dy * dy < gap * gap;
}
function boxesMeet(a, b) {
    return a.right >= b.left && a.left <= b.right && a.high >= b.low && a.low <= b.high;
}
function candidates(index, e, result) {
    const family = e.trim?.owner;
    if (family && index.family === family) return;
    if (!boxesMeet(index, e.box)) return;
    if ('leaf' in index) result.push(index.leaf);
    else {
        if (e.disk && index.disks && strictlyNested(e, index.disks)) return;
        for (const child of index.children)candidates(child, e, result);
    }
}
function ray(index, p, result, vertical) {
    if (p.x > index.right * p.w || p.y > index.high * p.w || (vertical ? p.x < index.left * p.w : p.y < index.low * p.w)) return;
    if ('leaf' in index) result.push(index.leaf);
    else for (const child of index.children)ray(child, p, result, vertical);
}
function sides(atom, index, program) {
    const p = probe(atom), e = atom.source, c = e.circle;
    const dx = c ? BigInt(sign(e.m)) * (c.y * p.w - c.w * p.y) : e.dx;
    const dy = c ? BigInt(sign(e.m)) * (c.w * p.x - c.x * p.w) : e.dy;
    const nx = dx ? 0n : BigInt(-sign(dy)), ny = BigInt(sign(dx));
    if (!nx && !ny) reject('undefined tangent', 'validation_failed');
    const vertical = index.high - index.low < index.right - index.left;
    const near = [];
    ray(index, p, near, vertical);
    const sy = vertical ? -nx || ny : ny || nx;
    const left = Array(program.count).fill(0), right = Array(program.count).fill(0);
    for (const f of near){
        const i = program.owners[f.ring];
        const x = p.x - p.w * f.a.x, y = p.y - p.w * f.a.y;
        const cross = f.dx * y - f.dy * x;
        const delta = f.dx * ny - f.dy * nx || f.dx * nx + f.dy * ny;
        const l = cross ? cross > 0n : delta > 0n;
        const r = cross ? cross > 0n : delta < 0n;
        const h = vertical ? -x : y, d = vertical ? -f.dx : f.dy;
        if (d) {
            const end = h - d * p.w;
            if ((h || sy) < 0n !== (end || sy) < 0n && l === d > 0n) left[i] += sign(d);
            if ((h || -sy) < 0n !== (end || -sy) < 0n && r === d > 0n) right[i] += sign(d);
        }
        const circle = f.circle;
        if (!circle) continue;
        const power = circle.w * (p.x * p.x + p.y * p.y) - 2n * p.w * (circle.x * p.x + circle.y * p.y) + circle.c * p.w * p.w;
        const grad = power || (circle.w * p.x - circle.x * p.w) * nx + (circle.w * p.y - circle.y * p.w) * ny;
        if (!grad && covers(f, p)) reject('unresolved transverse probe', 'validation_failed');
        if (grad < 0n && l === f.m < 0n) left[i] += sign(f.m);
        if ((power || -grad) < 0n && r === f.m < 0n) right[i] += sign(f.m);
    }
    return {
        left,
        right
    };
}
function clockwise(spans, points) {
    const xs = points.map(X);
    for (const { source, lo, hi } of spans){
        const c = source.circle;
        if (!c) continue;
        for (const b of [
            -1n,
            1n
        ]){
            const p = {
                x: c.x,
                y: c.y,
                u: b,
                v: 0n,
                r: c.rr,
                w: c.w
            };
            if (!covers(source, p)) continue;
            const t = parameter(source, p);
            if (compare(t, lo) > 0 && compare(t, hi) < 0) xs.push(X(p));
        }
    }
    xs.sort(compare);
    for(let i = 1; i < xs.length; i++){
        const l = xs[i - 1], r = xs[i];
        if (!compare(l, r)) continue;
        const q = between(l, r);
        if (!q) reject('orientation isolation budget', 'precision_exhausted');
        let lowest, winding = 0, total = 0;
        for (const s of spans){
            const hits = [];
            slice(s.source, q.x, q.d, hits);
            for (const h of hits){
                const t = parameter(s.source, {
                    x: q.x * (h.w / q.d),
                    y: h.a,
                    u: 0n,
                    v: h.b,
                    w: h.w,
                    r: h.r
                });
                if (compare(s.lo, t) >= 0 || compare(s.hi, t) <= 0) continue;
                const delta = s.reverse ? -h.delta : h.delta;
                total += delta;
                if (!lowest || compare(h, lowest) < 0) {
                    lowest = h;
                    winding = delta;
                }
            }
        }
        if (total) reject('unbalanced loop', 'validation_failed');
        if (lowest) return winding < 0;
    }
    return reject('empty interior');
}
function sources(rings, simple, open = false) {
    let exponent = 0;
    const include = (v)=>{
        exponent = Math.min(exponent, dyadic(v)[1]);
    };
    for (const r of rings){
        if ('center' in r) {
            include(r.center[0]);
            include(r.center[1]);
            include(r.radius);
        } else for (const { point } of r.vertices){
            include(point[0]);
            include(point[1]);
        }
    }
    const lift = (value)=>{
        const [m, e] = dyadic(value);
        return m << BigInt(e - exponent);
    };
    const inputs = rings.map((ring, id)=>{
        if ('center' in ring) {
            const [cx, cy] = ring.center;
            const x = lift(cx), y = lift(cy), r = lift(ring.radius);
            const turn = ring.clockwise ? -1 : 1;
            const ends = [
                {
                    x: x - r,
                    y
                },
                {
                    x: x + r,
                    y
                }
            ];
            return ends.map((a, index)=>{
                const b = ends[1 - index];
                const e = piece(a, b, id, BigInt(turn), 1n);
                const raw = [
                    cx,
                    cy,
                    ring.radius,
                    turn,
                    index
                ];
                return {
                    ...e,
                    raw,
                    disk: true,
                    box: bounds(e),
                    index,
                    cuts: [
                        at(a),
                        at(b)
                    ]
                };
            });
        }
        const vs = ring.vertices;
        const points = vs.map(({ point: [x, y] })=>({
                x: lift(x),
                y: lift(y)
            }));
        if (simple && new Set(points.map((p)=>p.x + ',' + p.y)).size !== points.length) reject('repeated vertex');
        return points.flatMap((a, index)=>{
            if (open && index === points.length - 1) return [];
            const b = points[(index + 1) % points.length];
            const [k, t] = dyadic(vs[index].bulge ?? 0);
            if (a.x === b.x && a.y === b.y) {
                if (k) reject('zero-length circular chord');
                return [];
            }
            const e = piece(a, b, id, k << BigInt(Math.max(t, 0)), 1n << BigInt(Math.max(-t, 0)));
            const p = vs[index], q = vs[(index + 1) % vs.length];
            const raw = [
                p.point[0],
                p.point[1],
                p.bulge ?? 0,
                q.point[0],
                q.point[1]
            ];
            return [
                {
                    ...e,
                    raw,
                    box: bounds(e),
                    index,
                    cuts: [
                        at(a),
                        at(b)
                    ]
                }
            ];
        });
    });
    return {
        inputs,
        exponent
    };
}
function nativePoint(row, exponent) {
    if (!Array.isArray(row) || row.length !== 6) return reject('native root', 'validation_failed');
    function read(v) {
        if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== 'string' || v[0].length > 16384 || !/^-?[0-9a-f]+$/.test(v[0]) || !Number.isInteger(v[1]) || Math.abs(v[1]) > 32768) return reject('native dyadic', 'validation_failed');
        const h = v[0];
        if (h === '0') return [
            0n,
            v[1]
        ];
        return [
            h.startsWith('-') ? -BigInt('0x' + h.slice(1)) : BigInt('0x' + h),
            v[1]
        ];
    }
    const x = read(row[0]), y = read(row[1]), u = read(row[2]), v = read(row[3]);
    const [delta, t] = read(row[4]), w = read(row[5]);
    if (delta < 0n || w[0] <= 0n) return reject('native radical', 'validation_failed');
    const power = Math.floor(t / 2);
    const base = Math.min(w[1], x[1] - exponent, y[1] - exponent, u[1] + power - exponent, v[1] + power - exponent);
    const lift = ([k, e], shift = 0)=>k << BigInt(e + shift - exponent - base);
    return {
        x: lift(x),
        y: lift(y),
        u: lift(u, power),
        v: lift(v, power),
        r: delta << BigInt(t - 2 * power),
        w: lift(w, exponent)
    };
}
function decodeEvents(e, f, row, exponent) {
    const reference = intersections(e, f)?.filter((p)=>covers(e, p) && covers(f, p));
    if (row === null && !reference) return undefined;
    if (!reference || !Array.isArray(row) || row.length !== reference.length) return reject('native contact count', 'validation_failed');
    const roots = row.map((r)=>nativePoint(r, exponent)).sort(cmp);
    reference.sort(cmp);
    if (roots.some((p, i)=>cmp(p, reference[i]))) reject('native contact disagreement', 'validation_failed');
    return roots;
}
export const arrangementSpanLimit = 131072;
const networkSubdivisionCeiling = 1048576;
function lineEvents(e, f, last) {
    const d = e.dx * f.dy - e.dy * f.dx;
    if (d && sharedTip(e, f)) return false;
    const x = f.a.x - e.a.x, y = f.a.y - e.a.y;
    const a = x * f.dy - y * f.dx, b = x * e.dy - y * e.dx;
    if (!d) return !b;
    const lo = min(0n, d), hi = max(0n, d);
    if (a < lo || a > hi || b < lo || b > hi) return false;
    if (!last || !a || a === d || !b || b === d) return true;
    const seen = (edge, n)=>{
        const prev = last.get(edge);
        if (prev && prev.n * d === n * prev.d) return true;
        last.set(edge, {
            n,
            d
        });
        return false;
    };
    const first = seen(e, a), second = seen(f, b);
    return !first || !second;
}
function diskEvents(e, f, last) {
    const x = f.a.x + f.b.x - (e.a.x + e.b.x), y = 2n * (f.a.y - e.a.y);
    const r = abs(e.dx), s = abs(f.dx);
    if (!x && !y) return r === s;
    const d = x * x + y * y, inner = (r - s) * (r - s), outer = (r + s) * (r + s);
    if (d < inner || d > outer) return false;
    if (d !== inner && d !== outer || e.trim || f.trim) return true;
    if (!y) return false;
    const a = d === inner ? r - s : r + s, b = d === inner ? a : -a;
    if (sign(e.m) * sign(e.dx) * sign(y) * sign(a) > 0 || sign(f.m) * sign(f.dx) * sign(y) * sign(b) > 0) return false;
    const seen = (edge, w)=>{
        const prev = last.get(edge);
        if (prev && x * prev.w === prev.x * w && y * prev.w === prev.y * w) return true;
        last.set(edge, {
            x,
            y,
            w
        });
        return false;
    };
    const first = seen(e, a), second = seen(f, b);
    return !first || !second;
}
function lineArcEvents(line, arc) {
    const c = arc.circle;
    const x = c.w * line.a.x - c.x, y = c.w * line.a.y - c.y;
    const h = x * line.dx + y * line.dy, length = line.dx * line.dx + line.dy * line.dy;
    const a = x * x + y * y - c.rr, b = a + c.w * (2n * h + c.w * length);
    if (a < 0n && b < 0n) return false;
    if (a > 0n && b > 0n) return h < 0n && -h < c.w * length && a * length <= h * h;
    if (!arc.trim && sharedTip(line, arc)) {
        if (!a && !b) return true;
        return !a ? b > 0n && h < 0n : a > 0n && h + c.w * length > 0n;
    }
    return true;
}
function needsEvents(e, f, last, lines) {
    if (e.circle && f.circle && !e.trim && !f.trim) {
        if (e.a.x === f.a.x && e.a.y === f.a.y && e.b.x === f.b.x && e.b.y === f.b.y && e.m * f.n !== f.m * e.n) return false;
        if (e.a.x === f.b.x && e.a.y === f.b.y && e.b.x === f.a.x && e.b.y === f.a.y && e.m * f.n !== -f.m * e.n) return false;
    }
    if (e.disk && f.disk) return diskEvents(e, f, last);
    const c = e.circle, d = f.circle;
    if (c && d) {
        const x = c.x * d.w - d.x * c.w, y = c.y * d.w - d.y * c.w;
        const a = c.rr * d.w * d.w, b = d.rr * c.w * c.w;
        if (!x && !y) return a === b;
        const delta = x * x + y * y - a - b;
        const disc = 4n * a * b - delta * delta;
        if (disc < 0n) return false;
        if (disc || e.trim || f.trim) return true;
        return !sharedTip(e, f);
    }
    if (c) return lineArcEvents(f, e);
    if (d) return lineArcEvents(e, f);
    return lineEvents(e, f, lines);
}
function sharedTip(e, f) {
    return e.a.x === f.a.x && e.a.y === f.a.y || e.a.x === f.b.x && e.a.y === f.b.y || e.b.x === f.a.x && e.b.y === f.a.y || e.b.x === f.b.x && e.b.y === f.b.y;
}
function cutPlanner(edges, spans, simple, ends, active, spanLimit = arrangementSpanLimit) {
    const size = 512;
    const planned = new Map();
    for (const e of edges){
        const sorted = e.cuts.slice().sort(cmp);
        if (sorted.length <= size) planned.set(e, [
            sorted
        ]);
        else {
            const blocks = [];
            for(let i = 0; i < sorted.length; i += size)blocks.push(sorted.slice(i, i + size));
            planned.set(e, blocks);
        }
    }
    function reserve(e, p) {
        const blocks = planned.get(e);
        let lo = 0, hi = blocks.length - 1;
        while(lo < hi){
            const i = lo + hi >>> 1;
            if (cmp(blocks[i].at(-1), p) < 0) lo = i + 1;
            else hi = i;
        }
        const points = blocks[lo];
        let l = 0, r = points.length;
        while(l < r){
            const i = l + r >>> 1;
            const order = cmp(points[i], p);
            if (!order) return false;
            if (order < 0) l = i + 1;
            else r = i;
        }
        if (++spans > spanLimit) reject('subdivision budget', 'unsupported_geometry');
        points.splice(l, 0, p);
        if (points.length > size) blocks.splice(lo + 1, 0, points.splice(size / 2));
        return true;
    }
    const complete = new Map();
    function matches(e, a) {
        const b = complete.get(e);
        if (!b || a.x * b.y !== b.x * a.y) return false;
        return a.x ? a.x * b.c === b.x * a.c : a.y * b.c === b.y * a.c;
    }
    const needsCut = (e, f)=>{
        const same = simple && e.ring === f.ring;
        let axis;
        const a = e.circle, b = f.circle;
        if (a && b && !same) {
            const x = a.x * b.w - b.x * a.w, y = a.y * b.w - b.y * a.w;
            if (x || y) {
                axis = {
                    x,
                    y,
                    c: b.c * a.w - a.c * b.w
                };
                if (matches(e, axis) && matches(f, axis)) return false;
            }
        }
        const roots = intersections(e, f);
        if (same && !roots && overlaps(e, f)) reject('overlapping edges');
        let readyE = true, readyF = true, fresh = false;
        for (const p of roots ?? [
            ...ends(e),
            ...ends(f)
        ]){
            if (roots && (e.trim || f.trim) && (!covers(e, p) || !covers(f, p))) {
                readyE = readyF = false;
                continue;
            }
            const left = active(e, p), right = active(f, p);
            if (left && right) {
                if (same) {
                    if (!endpoint(e, p) || !endpoint(f, p)) reject('self-intersection');
                } else {
                    const newE = reserve(e, p), newF = reserve(f, p);
                    if (newE || newF) fresh = true;
                }
            } else if (left) readyE = false;
            else if (right) readyF = false;
        }
        if (axis && readyE) complete.set(e, axis);
        if (axis && readyF) complete.set(f, axis);
        return fresh;
    };
    function verify() {
        for (const [e, blocks] of planned){
            const actual = e.cuts.length === 2 ? e.cuts.slice().sort(cmp) : e.cuts;
            let i = 0;
            for (const block of blocks)for (const p of block){
                if (i >= actual.length || cmp(actual[i++], p)) return planned;
            }
            if (i !== actual.length) return planned;
        }
    }
    return {
        needsCut,
        verify
    };
}
function lineJunction(edges, open) {
    const minimum = open ? bundleSize : 512;
    if (edges.length < minimum) return;
    const lines = edges.filter((e)=>!e.circle);
    if (lines.length < minimum) return;
    const hub = concurrentLines(lines, false, open);
    if (!hub) return;
    const { members, cuts, required, siblings } = hub;
    const other = edges.filter((e)=>!members.has(e));
    return {
        members,
        cuts,
        required,
        siblings,
        other: other.length ? tree(other) : undefined
    };
}
function lineThrough(e, p) {
    const x = p.x - e.a.x * p.w, y = p.y - e.a.y * p.w;
    return e.dx * y === e.dy * x;
}
function directionDivisor(dx, dy) {
    let u = abs(dx), v = abs(dy);
    while(v)[u, v] = [
        v,
        u % v
    ];
    return (dx || dy) < 0n ? -u : u;
}
function directionKey(e) {
    const d = directionDivisor(e.dx, e.dy);
    return e.dx / d + ',' + e.dy / d;
}
function concurrentLines(lines, mixed = false, retainOverlaps = mixed) {
    const on = (e, p)=>lineThrough(e, p) && covers(e, p);
    let extended = false;
    function* proposals() {
        const sample = Array.from({
            length: 16
        }, (_, i)=>lines[Math.floor(i * lines.length / 16)]);
        for (const [i, a] of sample.entries()){
            const b = sample[(i + 1) % sample.length];
            const p = intersections(a, b)?.[0];
            if (p && on(a, p) && on(b, p) && sample.filter((e)=>on(e, p)).length >= 8) {
                yield p;
                break;
            }
        }
        let candidate, votes = 0;
        for(let i = 1; i < lines.length; i += 2){
            const a = lines[i - 1], b = lines[i], p = intersections(a, b)?.[0];
            if (!p || !on(a, p) || !on(b, p)) continue;
            if (!votes) candidate = p;
            votes += cmp(candidate, p) ? -1 : 1;
        }
        if (candidate && votes) yield candidate;
        if (retainOverlaps && !votes) {
            const a = lines[0], b = lines.find((e)=>e.dx * a.dy !== e.dy * a.dx);
            if (b) yield intersections(a, b)[0];
        }
        if (!mixed) return;
        extended = true;
        const probes = Array.from({
            length: 32
        }, (_, i)=>lines[Math.floor(i * lines.length / 32)]);
        const hits = [];
        for (const [i, a] of probes.entries())for(let j = 0; j < i; j++){
            const b = probes[j], p = intersections(a, b)?.[0];
            if (p && covers(a, p) && covers(b, p)) hits.push(p);
        }
        hits.sort(cmp);
        let best = 1, point;
        for(let i = 0; i < hits.length;){
            let j = i + 1;
            while(j < hits.length && !cmp(hits[i], hits[j]))j++;
            if (j - i > best) {
                best = j - i;
                point = hits[i];
            }
            i = j;
        }
        if (point) yield point;
    }
    for (const p of proposals()){
        const members = new Set(), directions = new Map();
        const siblings = new Map(), extras = [];
        const cuts = [];
        for (const e of lines){
            if (!on(e, p)) continue;
            const key = directionKey(e);
            const first = directions.get(key);
            if (first) {
                if (retainOverlaps) {
                    const row = siblings.get(first) ?? [
                        first
                    ];
                    row.push(e);
                    siblings.set(first, row);
                    siblings.set(e, row);
                    extras.push(e);
                }
                continue;
            }
            directions.set(key, e);
            members.add(e);
            if (!endpoint(e, p)) cuts.push(e);
        }
        if (directions.size < 2 || members.size + extras.length < (mixed ? Math.max(16, lines.length / 16) : lines.length / 4)) continue;
        let required = cuts.length;
        if (required && (extended || members.size < lines.length / 4)) {
            const [first, second] = members;
            if (cuts[0] === first && endpoint(second, p)) cuts.unshift(second);
        }
        if (cuts.length % 2) {
            for (const e of members)if (e !== cuts.at(-1)) {
                cuts.push(e);
                break;
            }
        }
        const [first, second] = members;
        for (const e of extras){
            members.add(e);
            if (endpoint(e, p)) continue;
            cuts.push(e, siblings.get(e) === siblings.get(first) ? second : first);
            required++;
        }
        return {
            members,
            cuts,
            required,
            p,
            directions,
            siblings
        };
    }
}
function supportGroups(edges, mixed = false) {
    function related(a, b) {
        const c = a.circle, d = b.circle;
        if (!c || !d) return !c && !d && a.dx * b.dy === a.dy * b.dx;
        return c.x * d.w === d.x * c.w && c.y * d.w === d.y * c.w;
    }
    let anchor = edges[0], votes = 0;
    for (const e of edges){
        if (!votes) anchor = e;
        votes += related(anchor, e) ? 1 : -1;
    }
    if (!votes) return;
    const c = anchor.circle;
    const groups = new Map();
    for (const e of edges){
        if (!related(anchor, e)) continue;
        const key = c ? (e.a.x * c.w - c.x) ** 2n + (e.a.y * c.w - c.y) ** 2n : anchor.dx * e.a.y - anchor.dy * e.a.x;
        const id = key.toString();
        const group = groups.get(id) ?? [];
        group.push(e);
        groups.set(id, group);
    }
    const index = supportIndex([
        ...groups.values()
    ], mixed);
    if (index.members.size < edges.length / 4) return;
    return {
        anchor,
        ...index
    };
}
function supportIndex(groups, mixed) {
    const index = new Map();
    for (const group of groups){
        const owner = group[0].trim?.owner;
        const shared = owner && group.every((e)=>e.trim?.owner === owner);
        if (!mixed && !shared && (groups.length < 16 || group.length > 8)) continue;
        const same = shared ? [] : group.length > 8 ? tree(group) : group;
        for (const e of group)index.set(e, same);
    }
    const siblings = {
        get (e) {
            const group = index.get(e);
            if (Array.isArray(group)) return group;
            const near = [];
            candidates(group, e, near);
            return near;
        }
    };
    return {
        members: new Set(index.keys()),
        siblings
    };
}
function separatedSupports(edges) {
    if (edges.length < bundleSize) return;
    const group = supportGroups(edges);
    if (!group) return;
    const { members, siblings } = group;
    const rest = edges.filter((e)=>!members.has(e));
    return {
        members,
        siblings,
        cuts: [],
        required: 0,
        other: rest.length ? tree(rest) : undefined
    };
}
const backRoot = 1, frontRoot = 2;
function arcOffsets(e, axis, norm) {
    const { dx, dy } = axis, c = e.circle, t = e.trim;
    let back, front;
    const extend = (a, b)=>a ? {
            lo: min(a.lo, b.lo),
            hi: max(a.hi, b.hi)
        } : b;
    function tip({ left, right, low, high }, unit) {
        const lo = min(dx * low, dx * high) - max(dy * left, dy * right);
        const hi = max(dx * low, dx * high) - min(dy * left, dy * right);
        const range = {
            lo: -floorQuotient(-lo, unit),
            hi: floorQuotient(hi, unit)
        };
        const center = (dx * c.x + dy * c.y) * unit;
        if ((min(dx * left, dx * right) + min(dy * low, dy * high)) * c.w <= center) back = extend(back, range);
        if ((max(dx * left, dx * right) + max(dy * low, dy * high)) * c.w >= center) front = extend(front, range);
    }
    if (t) {
        for (const p of [
            t.start,
            t.end
        ])tip(tipBox(p, abs(e.dx) / 2n, t.owner), trimUnit);
    } else {
        for (const p of [
            e.a,
            e.b
        ])tip({
            left: p.x,
            right: p.x,
            low: p.y,
            high: p.y
        }, 1n);
    }
    const x = c.x * norm, y = c.y * norm, w = c.w * norm, r = c.rr * norm;
    function reaches(side) {
        const u = -side * dy, v = side * dx;
        if (!covers(e, {
            x,
            y,
            w,
            r,
            u,
            v
        })) return false;
        return !t || radical(x * trimUnit - e.box.left * w, u * trimUnit, r) >= 0 && radical(x * trimUnit - e.box.right * w, u * trimUnit, r) <= 0;
    }
    const center = dx * c.y - dy * c.x, radius = floorRoot(r);
    function extremum(k) {
        back = extend(back, {
            lo: k,
            hi: k
        });
        front = extend(front, {
            lo: k,
            hi: k
        });
    }
    if (reaches(-1n)) extremum(-floorQuotient(radius - center, c.w));
    if (reaches(1n)) extremum(floorQuotient(center + radius, c.w));
    const a = dx * e.a.y - dy * e.a.x, b = dx * e.b.y - dy * e.b.x;
    const inside = sign(e.m) * sign(a - b) > 0 ? backRoot : frontRoot;
    return {
        back,
        front,
        inside,
        gapLo: min(a, b),
        gapHi: max(a, b)
    };
}
function segmentRadii(e, axis, c, norm) {
    const { dx, dy } = axis;
    const x = e.a.x * c.w - c.x, y = e.a.y * c.w - c.y, u = e.b.x * c.w - c.x, v = e.b.y * c.w - c.y;
    const a = (x * x + y * y) * norm, b = (u * u + v * v) * norm;
    const s = sign(dx * x + dy * y), t = sign(dx * u + dy * v);
    const lo = s * t < 0 ? (dx * y - dy * x) ** 2n : min(a, b);
    const back = s < 0 ? t < 0 ? max(a, b) : a : t < 0 ? b : undefined;
    const front = s > 0 ? t > 0 ? max(a, b) : a : t > 0 ? b : undefined;
    return {
        e,
        k: dx * e.a.y - dy * e.a.x,
        lo,
        back,
        front
    };
}
function radiusOrder(e, f) {
    const a = e.circle, b = f.circle;
    return sign(a.rr * b.w * b.w - b.rr * a.w * a.w);
}
function supportOrder(e, f) {
    const a = e.circle, b = f.circle;
    return radiusOrder(e, f) || sign(a.x * b.w - b.x * a.w) || sign(a.y * b.w - b.y * a.w);
}
function diskPosition(e, f) {
    const a = e.circle, b = f.circle;
    const d = (a.x * b.w - b.x * a.w) ** 2n + (a.y * b.w - b.y * a.w) ** 2n;
    const r = a.rr * b.w * b.w, s = b.rr * a.w * a.w;
    const gap = d - r - s, disc = gap * gap - 4n * r * s;
    if (gap < 0n && s >= r && disc >= 0n) return disc ? 1 : 0;
    return disc > 0n ? -2 : -1;
}
function splitDiskChains(sorted) {
    const left = [], right = [], pending = [];
    for (const e of sorted){
        if (pending.length && diskPosition(pending.at(-1), e) >= 0) {
            pending.push(e);
            continue;
        }
        const a = !left.length || diskPosition(left.at(-1), e) >= 0;
        const b = !right.length || diskPosition(right.at(-1), e) >= 0;
        if (!a && !b) return;
        if (a && b && !pending.length) {
            pending.push(e);
            continue;
        }
        const other = a ? right : left;
        for (const f of pending)other.push(f);
        pending.length = 0;
        if (a) left.push(e);
        else right.push(e);
    }
    if (right.length) return [
        left.concat(pending),
        right
    ];
}
function greedyDiskChains(sorted, blockSize) {
    const parts = [];
    const extra = Math.min(sorted.length / 8, 2 * arrangementSpanLimit / blockSize);
    const limit = Math.max(8, Math.ceil(Math.log2(sorted.length)), Math.floor(extra));
    for (const e of sorted){
        const part = parts.find((p)=>diskPosition(p.at(-1), e) >= 0);
        if (part) part.push(e);
        else if (parts.length < limit) parts.push([
            e
        ]);
        else return;
    }
    return parts;
}
function betweenChains(left, right, add) {
    let budget = arrangementSpanLimit;
    for (const e of left){
        let lo = 0, hi = right.length;
        while(lo < hi){
            const mid = lo + hi >>> 1;
            if (diskPosition(e, right[mid]) === -2) lo = mid + 1;
            else hi = mid;
        }
        for(let i = lo; i < right.length; i++){
            const f = right[i];
            if (diskPosition(e, f) === 1) break;
            if (--budget < 0 || !add(e, f)) return false;
        }
    }
    return true;
}
function nestedSupports(sorted) {
    const levels = [];
    for(let i = 0; i < sorted.length;){
        const e = sorted[i];
        let j = i + 1;
        while(j < sorted.length && !supportOrder(e, sorted[j]))j++;
        let weight = j - i, touch;
        while(weight && levels.length){
            const top = levels.at(-1), f = top.group[0];
            const position = diskPosition(f, e);
            if (position >= 0) {
                if (!position) touch = intersections(f, e)[0];
                break;
            }
            const cost = Math.min(weight, top.weight);
            weight -= cost;
            top.weight -= cost;
            if (!top.weight) levels.pop();
        }
        if (weight) levels.push({
            group: sorted.slice(i, j),
            weight,
            touch
        });
        i = j;
    }
    const groups = levels.map((l)=>l.group), order = groups.flat();
    if (8 * (sorted.length - order.length) > sorted.length) return;
    const contacts = [];
    for (const [i, { touch: p }] of levels.entries()){
        if (!p) continue;
        const prev = contacts.at(-1);
        if (prev && prev.last === i - 1 && !cmp(prev.p, p)) prev.last++;
        else contacts.push({
            p,
            first: i - 1,
            last: i
        });
    }
    return {
        order,
        groups,
        contacts,
        ...supportIndex(groups, true)
    };
}
function commonTangency(chain) {
    const contact = chain.contacts[0];
    if (contact?.first === 0 && contact.last === chain.groups.length - 1) return contact.p;
}
function onlyCommonPoint(e, other, p) {
    if (!covers(e, p)) return false;
    try {
        const contains = e.trim && active(e, p) ? active : covers;
        const misses = (f)=>intersections(e, f)?.every((q)=>!cmp(q, p) || !contains(e, q));
        return misses(other.order[0]) && misses(other.order.at(-1));
    } catch (error) {
        if (!(error instanceof RefineAngle)) throw error;
        return false;
    }
}
function chainPairs(left, right, budget, add) {
    const [a, b] = left.order.length <= right.order.length ? [
        left,
        right
    ] : [
        right,
        left
    ];
    const p = commonTangency(a), q = commonTangency(b);
    if (a.order.length * b.order.length <= budget || !p || !q || cmp(p, q)) return betweenChains(a.order, b.order, add);
    const excluded = new Set();
    const retain = (chain, other)=>chain.order.filter((e)=>{
            if (!onlyCommonPoint(e, other, p)) return true;
            excluded.add(e);
            return false;
        });
    const first = retain(a, b), second = retain(b, a);
    if (excluded.size) {
        const live = (chain)=>chain.order.filter((e)=>active(e, p)).sort((e, f)=>e.ring - f.ring || e.index - f.index);
        const x = live(a), y = live(b);
        if (x.length && y.length) {
            const witness = (e, f)=>!excluded.has(e) && !excluded.has(f) || add(e, f, p);
            for (const e of x)if (!witness(e, y[0])) return false;
            for(let i = 1; i < y.length; i++)if (!witness(x[0], y[i])) return false;
        }
    }
    return betweenChains(first, second, add);
}
function nestedRange(e, axis, order, norm) {
    function first(start, test) {
        let end = order.length;
        while(start < end){
            const mid = start + end >>> 1, c = order[mid].circle;
            if (test(segmentRadii(e, axis, c, norm), c.rr * norm)) end = mid;
            else start = mid + 1;
        }
        return start;
    }
    const i = first(0, (row, r)=>row.lo <= r);
    function last(side) {
        const end = first(i, (row, r)=>row[side] === undefined || row[side] < r);
        return end === i ? undefined : BigInt(end - 1);
    }
    return {
        e,
        k: axis.dx * e.a.y - axis.dy * e.a.x,
        lo: BigInt(i),
        back: last('back'),
        front: last('front')
    };
}
function sweepPairs(rows, queries, bounds, add) {
    rows.sort((a, b)=>sign(a.k - b.k));
    const starts = rows.map((_, i)=>i).sort((a, b)=>sign(rows[a].lo - rows[b].lo));
    const ends = [];
    for (const [i, { back, front }] of rows.entries()){
        if (back !== undefined) ends.push({
            i,
            hi: back,
            side: backRoot
        });
        if (front !== undefined) ends.push({
            i,
            hi: front,
            side: frontRoot
        });
    }
    ends.sort((a, b)=>sign(a.hi - b.hi));
    const base = 2 ** Math.ceil(Math.log2(rows.length));
    const active = new Uint8Array(2 * base);
    function update(i, mask) {
        active[base + i] = mask;
        for(let j = base + i >> 1; j; j >>= 1)active[j] = active[2 * j] | active[2 * j + 1];
    }
    let start = 0, end = 0;
    for (const { source, key } of queries){
        while(start < rows.length && rows[starts[start]].lo <= key){
            const i = starts[start++], { back, front } = rows[i];
            update(i, (back === undefined ? 0 : backRoot) | (front === undefined ? 0 : frontRoot));
        }
        while(end < ends.length && ends[end].hi < key){
            const { i, side } = ends[end++];
            update(i, active[base + i] & ~side);
        }
        if (!active[1]) continue;
        const range = bounds(source), { back, front } = range;
        function visit(node, i, j) {
            let mask = active[node];
            if (!mask) return true;
            const lo = rows[i].k, hi = rows[Math.min(j, rows.length) - 1].k;
            if ('inside' in range && range.gapLo < lo && hi < range.gapHi) mask &= range.inside;
            if (!(mask & backRoot && back && lo <= back.hi && hi >= back.lo) && !(mask & frontRoot && front && lo <= front.hi && hi >= front.lo)) return true;
            if (j - i === 1) return add(rows[i].e, source);
            const mid = i + j >>> 1;
            return visit(node * 2, i, mid) && visit(node * 2 + 1, mid, j);
        }
        if (!visit(1, 0, base)) return false;
    }
    return true;
}
function parallelFamilies(lines) {
    const slots = [];
    const match = (e)=>slots.find(({ axis })=>axis.dx * e.dy === axis.dy * e.dx);
    for (const e of lines){
        const slot = match(e);
        if (slot) slot.votes++;
        else if (slots.length < 4) slots.push({
            axis: e,
            votes: 1,
            part: []
        });
        else for(let i = slots.length - 1; i >= 0; i--){
            if (--slots[i].votes === 0) slots.splice(i, 1);
        }
    }
    for (const e of lines)match(e)?.part.push(e);
    return slots.filter((s)=>s.part.length >= 8).map((s)=>supportGroups(s.part, true));
}
function transversePairs(a, b, add) {
    const offset = (e, d)=>d.dx * e.a.y - d.dy * e.a.x;
    function range(e, d) {
        const lo = offset(e, d), hi = d.dx * e.b.y - d.dy * e.b.x;
        return {
            lo: min(lo, hi),
            hi: max(lo, hi)
        };
    }
    const rows = Array.from(a.members, (e)=>{
        const { lo, hi } = range(e, b.anchor);
        return {
            e,
            k: offset(e, a.anchor),
            lo,
            back: hi,
            front: undefined
        };
    });
    const queries = Array.from(b.members, (source)=>({
            source,
            key: offset(source, b.anchor)
        }));
    queries.sort((u, v)=>sign(u.key - v.key));
    return sweepPairs(rows, queries, (e)=>({
            back: range(e, a.anchor),
            front: undefined
        }), add);
}
function arcProjection(e, axis, norm) {
    const { back, front } = arcOffsets(e, axis, norm);
    return back && front ? {
        lo: min(back.lo, front.lo),
        hi: max(back.hi, front.hi)
    } : back ?? front;
}
function projectedLineArcs(lines, orders, budget) {
    const normal = bundleNormal(lines, widerAxis(lines));
    if (!normal) return;
    const axis = {
        dx: normal.y,
        dy: -normal.x
    };
    const norm = axis.dx * axis.dx + axis.dy * axis.dy;
    const offset = (p)=>normal.x * p.x + normal.y * p.y;
    const queries = lines.map((source)=>({
            source,
            key: max(offset(source.a), offset(source.b))
        })).sort((a, b)=>sign(a.key - b.key));
    const last = queries.at(-1).key;
    const rows = [];
    let high;
    for (const order of orders)for (const e of order){
        const range = arcProjection(e, axis, norm);
        if (!range) return;
        const { lo, hi: k } = range;
        if (lo > last) continue;
        high = high === undefined ? k : max(high, k);
        rows.push({
            e,
            k,
            lo,
            back: last,
            front: undefined
        });
    }
    const pairs = [];
    if (high === undefined) return pairs;
    const hi = high;
    const bounds = (e)=>({
            back: {
                lo: min(offset(e.a), offset(e.b)),
                hi
            },
            front: undefined
        });
    const ok = sweepPairs(rows, queries, bounds, (arc, line)=>{
        if (--budget < 0) return false;
        if (boxesMeet(arc.box, line.box)) pairs.push(line, arc);
        return true;
    });
    if (ok) return pairs;
}
function orderedLinePairs(lines, orders, budget, concurrent = false) {
    const x = slabAxis(lines);
    const rows = slabRows(lines, x);
    rows.sort((a, b)=>sign(a.left * b.d - b.left * a.d) || rightOrder(a, b));
    const groups = [];
    if (concurrent) groups.push(rows);
    else for (const row of rows){
        const group = groups.find((g)=>rightOrder(g.at(-1), row) <= 0);
        if (group) group.push(row);
        else if (groups.length < 8) groups.push([
            row
        ]);
        else return;
    }
    const pairs = [];
    for (const group of groups){
        const sorted = group.map(({ source: e })=>{
            const flip = x === 'y' ? e.dy > 0n : along(e.b, x) < along(e.a, x);
            const dx = flip ? -e.dx : e.dx, dy = flip ? -e.dy : e.dy;
            return {
                e,
                dx,
                dy,
                norm: dx * dx + dy * dy,
                k: dx * e.a.y - dy * e.a.x
            };
        });
        function side(query, i) {
            const line = sorted[i];
            if (!query.circle) {
                const a = line.dx * query.a.y - line.dy * query.a.x - line.k;
                const b = line.dx * query.b.y - line.dy * query.b.x - line.k;
                return a > 0n && b > 0n ? -1 : a < 0n && b < 0n ? 1 : 0;
            }
            const range = arcProjection(query, line, line.norm);
            if (!range) return 0;
            return line.k < range.lo ? -1 : line.k > range.hi ? 1 : 0;
        }
        function visit(query, lo, hi) {
            if (lo >= hi) return true;
            const mid = lo + hi >>> 1, s = side(query, mid);
            if (!s) {
                if (--budget < 0) return false;
                const line = sorted[mid].e;
                if (boxesMeet(query.box, line.box)) pairs.push(line, query);
            } else if (concurrent) {
                return (lo === mid || side(query, lo) === s || visit(query, lo, mid)) && (mid + 1 === hi || side(query, hi - 1) === s || visit(query, mid + 1, hi));
            } else if (s < 0) return visit(query, mid + 1, hi);
            else return visit(query, lo, mid);
            return visit(query, lo, mid) && visit(query, mid + 1, hi);
        }
        for (const order of orders)for (const e of order)if (!visit(e, 0, sorted.length)) return;
    }
    return pairs;
}
function otherLineArcs(lines, orders, budget, concurrent) {
    const pairs = [];
    let available = budget;
    for (const order of orders)for (const e of lines){
        const { lo, back, front } = nestedRange(e, e, order, e.dx * e.dx + e.dy * e.dy);
        const start = Number(lo), end = Number(max(back ?? -1n, front ?? -1n));
        if ((available -= Math.max(0, end - start + 1)) < 0) {
            if (concurrent) return orderedLinePairs(lines, orders, budget, true) ?? projectedLineArcs(lines, orders, budget);
            return projectedLineArcs(lines, orders, budget) ?? orderedLinePairs(lines, orders, budget);
        }
        for(let j = start; j <= end; j++)pairs.push(e, order[j]);
    }
    return pairs;
}
function diskChains(sorted, single, blockSize = sorted.length) {
    if (single?.order.length === sorted.length) return [
        single
    ];
    const split = splitDiskChains(sorted) ?? greedyDiskChains(sorted, blockSize);
    if (!split) return single ? [
        single
    ] : [];
    const chains = [];
    for (const part of split){
        const chain = nestedSupports(part);
        if (!chain || chain.order.length !== part.length) return [];
        chains.push(chain);
    }
    return chains;
}
function translationRange(e, axis, side, rr = axis.rr) {
    const { x, y, cx } = axis;
    const [a, b] = y * e.dx < x * e.dy ? [
        e.b,
        e.a
    ] : [
        e.a,
        e.b
    ];
    const u = y * a.x - x * a.y - cx, v = y * b.x - x * b.y - cx;
    if (u > 0n && u * u > rr || v < 0n && v * v > rr) return;
    const leftY = side * (x * a.x + y * a.y), rightY = side * (x * b.x + y * b.y);
    const dx = v - u, dy = rightY - leftY, q = leftY * dx - dy * u;
    function end(x, y) {
        if (x * x > rr) {
            const t = x < 0n ? -dy : dy, d = t * t * rr, f = floorRoot(d), c = f * f === d ? f : f + 1n;
            const ceil = q + (t < 0n ? -f : c), floor = q + (t < 0n ? -c : f);
            return {
                lo: -floorQuotient(-ceil, dx),
                hi: floorQuotient(floor, dx)
            };
        }
        const d = rr - x * x, k = floorRoot(d), lo = y - k;
        return {
            lo,
            hi: k * k === d ? lo : lo - 1n
        };
    }
    const left = end(u, leftY), right = end(v, rightY);
    let lo = min(left.lo, right.lo);
    if (dx) {
        const norm = dx * dx + dy * dy, d = rr * norm;
        if (radical(-u * norm, -dy, d) >= 0 && radical(-v * norm, -dy, d) <= 0) lo = -floorQuotient(floorRoot(d) - q, dx);
    }
    const hi = max(left.hi, right.hi);
    return {
        lo,
        hi,
        limit: u * u > rr || v * v > rr ? max(leftY, rightY) : hi
    };
}
function expandingHalves(groups, axis, side) {
    const levels = [
        ...groups.keys()
    ].sort((a, b)=>sign(a - b)), squares = [];
    const norm = axis.x * axis.x + axis.y * axis.y;
    for (const h of levels){
        const group = groups.get(h), d = abs(group[0].dx), rr = (d / 2n) ** 2n * norm;
        if (rr < (squares.at(-1) ?? 0n) || group.some((e)=>abs(e.dx) !== d)) return;
        squares.push(rr);
    }
    function visit(lines, budget, add) {
        for (const e of lines){
            let i = 0, j = levels.length;
            while(i < j){
                const mid = i + j >>> 1, range = translationRange(e, axis, side, squares[mid]);
                if (range && range.lo <= levels[mid]) j = mid;
                else i = mid + 1;
            }
            for(; i < levels.length; i++){
                const h = levels[i], range = translationRange(e, axis, side, squares[i]);
                if (!range || range.limit < h) break;
                const group = groups.get(h);
                budget -= range.hi < h ? 1 : group.length;
                if (budget < 0) return false;
                if (range.hi >= h) {
                    for (const arc of group)if (!add(e, arc)) return false;
                }
            }
        }
        return true;
    }
    return {
        ...supportIndex([
            ...groups.values()
        ], true),
        separated: true,
        visit
    };
}
function trimProjection(box, x, y) {
    const { left, right, low, high } = box;
    return {
        lo: x * left + min(y * low, y * high),
        hi: x * right + max(y * low, y * high)
    };
}
function projectedTrim(e, x, y) {
    const range = trimProjection(e.box, x, y);
    if (!x || !y || !e.trim) return range;
    const { start, end, owner } = e.trim, r = abs(e.dx) / 2n;
    const a = trimProjection(tipBox(start, r, owner), x, y);
    const b = trimProjection(tipBox(end, r, owner), x, y);
    const upper = sign(e.m) !== sign(e.dx);
    if (upper === y > 0n) range.lo = min(a.lo, b.lo);
    else range.hi = max(a.hi, b.hi);
    return range;
}
function halfRanges(groups, axis, side, unit) {
    const { x, y } = axis, rows = [];
    for (const [h, list] of groups)for (const e of list){
        let lo, hi, x0, x1, minRR, maxRR;
        let rise = 0n, reach;
        if (e.disk) {
            lo = hi = h * unit;
            x0 = x1 = (y * ((e.a.x + e.b.x) / 2n) - x * e.a.y) * unit;
            minRR = maxRR = (e.dx / 2n * unit) ** 2n;
            if (e.trim) {
                const p = projectedTrim(e, x, y);
                reach = -floorQuotient(-unit * side * (side > 0n ? p.hi : p.lo), trimUnit) - lo;
            }
        } else {
            const c = e.circle, w = c.w;
            const height = side * (x * c.x + y * c.y) * unit, column = (y * c.x - x * c.y) * unit, rr = c.rr * unit * unit;
            lo = floorQuotient(height, w);
            hi = -floorQuotient(-height, w);
            x0 = floorQuotient(column, w);
            x1 = -floorQuotient(-column, w);
            minRR = rr / (w * w);
            maxRR = -floorQuotient(-rr, w * w);
            if (abs(e.m) <= e.n) rise = max(0n, min(side * (x * e.a.x + y * e.a.y), side * (x * e.b.x + y * e.b.y)) * unit - hi);
        }
        rows.push({
            lo,
            hi,
            x0,
            x1,
            minRR,
            maxRR,
            rise,
            reach,
            box: e.box,
            leaf: e,
            end: 0
        });
    }
    function centerOrder(a, b) {
        if (a.lo !== b.lo) return sign(a.lo - b.lo);
        const u = a.leaf.circle, v = b.leaf.circle;
        const dx = u.x * v.w - v.x * u.w, dy = u.y * v.w - v.y * u.w;
        return sign(side * (x * dx + y * dy)) || sign(y * dx - x * dy);
    }
    rows.sort((a, b)=>centerOrder(a, b) || radiusOrder(a.leaf, b.leaf));
    if (!rows.length) return;
    for (const [i, row] of rows.entries())row.end = i + 1;
    function join(a, b) {
        const box = {
            left: min(a.box.left, b.box.left),
            right: max(a.box.right, b.box.right),
            low: min(a.box.low, b.box.low),
            high: max(a.box.high, b.box.high)
        };
        const reach = a.reach === undefined || b.reach === undefined ? undefined : max(a.reach, b.reach);
        return {
            lo: min(a.lo, b.lo),
            hi: max(a.hi, b.hi),
            x0: min(a.x0, b.x0),
            x1: max(a.x1, b.x1),
            reach,
            rise: min(a.rise, b.rise),
            end: Math.max(a.end, b.end),
            minRR: min(a.minRR, b.minRR),
            maxRR: max(a.maxRR, b.maxRR),
            box,
            children: [
                a,
                b
            ]
        };
    }
    function build(list, i = 0, j = list.length) {
        if (j - i === 1) return list[i];
        const mid = i + j >>> 1;
        return join(build(list, i, mid), build(list, mid, j));
    }
    const bulges = rows.filter((row)=>!row.leaf.disk);
    const root = bulges.length && bulges.length < rows.length ? join(build(rows.filter((row)=>row.leaf.disk)), build(bulges)) : build(rows);
    return {
        rows,
        root,
        centerOrder
    };
}
function varyingHalves(upper, lower, axis, groups, unit, both) {
    const supports = [];
    for (const list of groups.values()){
        if (list.length === 1) {
            supports.push(list);
            continue;
        }
        const sorted = list.slice().sort(supportOrder);
        for(let i = 0, j = 0; i < sorted.length; i = j){
            j = i + 1;
            while(j < sorted.length && !supportOrder(sorted[i], sorted[j]))j++;
            supports.push(sorted.slice(i, j));
        }
    }
    const index = supportIndex(supports, true), norm = axis.x * axis.x + axis.y * axis.y;
    const up = halfRanges(upper, axis, 1n, unit), down = halfRanges(lower, axis, -1n, unit);
    const lineAxis = unit === 1n ? axis : {
        ...axis,
        x: axis.x * unit,
        y: axis.y * unit,
        cx: axis.cx * unit
    };
    function tipDistance(dy, dx, rr, ss, extra = 0n) {
        return radical(dy * dy + extra + dx * dx + (rr - ss) * norm, -2n * dx, rr * norm);
    }
    function visit(lines, budget, add) {
        const n = index.members.size;
        let work = 4 * (n + lines.length) * (1 + Math.ceil(Math.log2(n))) + 4 * budget;
        const visited = new Map();
        function search(node, e, possible) {
            if (--work < 0) return false;
            if (!boxesMeet(node.box, e.box) || !possible(node)) return true;
            if ('leaf' in node) {
                const a = e.circle, b = node.leaf.circle;
                if (a && a.x * b.w === b.x * a.w && a.y * b.w === b.y * a.w) return true;
                if (--budget < 0) return false;
                const f = node.leaf;
                if (both.size && (both.has(e) || both.has(f))) {
                    const first = e.ring < f.ring ? e : f, second = first === e ? f : e;
                    const seen = visited.get(first);
                    if (seen?.has(second)) return true;
                    if (seen) seen.add(second);
                    else visited.set(first, new Set([
                        second
                    ]));
                }
                return add(e, f);
            }
            return search(node.children[0], e, possible) && search(node.children[1], e, possible);
        }
        for (const side of [
            1n,
            -1n
        ]){
            const branch = side > 0n ? up : down;
            if (!branch) continue;
            let next = 0;
            for (const row of branch.rows){
                const { leaf: e, lo: h0, hi: h1, x0: c0, x1: c1, minRR: small, maxRR: rr, rise, reach } = row;
                if (row.end > next) {
                    next = row.end;
                    while(next < branch.rows.length && !branch.centerOrder(row, branch.rows[next]))next++;
                }
                if (!search(branch.root, e, ({ lo, hi, x0, x1, minRR, maxRR, rise: otherRise, end })=>{
                    if (end <= next) return false;
                    const nearX = max(0n, max(x0 - c1, c0 - x1)), farX = max(c1 - x0, x1 - c0);
                    const near = max(0n, lo - h1), far = hi - h0;
                    if (near * near > rr * norm) return false;
                    const extra = 2n * near * max(otherRise, rise - far);
                    if (farX * farX < minRR * norm && tipDistance(near, farX, minRR, rr, extra) > 0) return false;
                    if (nearX * nearX > maxRR * norm && tipDistance(near, nearX, maxRR, rr, extra) > 0) return false;
                    return small <= maxRR || radical(far * far + farX * farX - (small + maxRR) * norm, 2n * norm, small * maxRR) >= 0;
                })) return false;
                if (side < 0n && up && !search(up.root, e, ({ lo, hi, x0, x1, minRR, maxRR, reach: otherReach })=>{
                    const nearX = max(0n, max(x0 - c1, c0 - x1)), farX = max(c1 - x0, x1 - c0);
                    if (lo > -h0 || lo === -h0 && !farX) return false;
                    const near = max(0n, -h1 - hi), far = -h0 - lo;
                    if (reach !== undefined && near > reach && radical(near * (near - 2n * reach) + nearX * nearX + (small - maxRR) * norm, -2n * farX, rr * norm) > 0) return false;
                    if (otherReach !== undefined && near > otherReach && radical(near * (near - 2n * otherReach) + nearX * nearX + (minRR - rr) * norm, -2n * farX, maxRR * norm) > 0) return false;
                    return radical(near * near + nearX * nearX - (rr + maxRR) * norm, -2n * norm, rr * maxRR) <= 0 && tipDistance(far, -farX, rr, minRR) >= 0 && tipDistance(far, -farX, maxRR, small) >= 0;
                })) return false;
            }
            for (const e of lines){
                const { x, y } = lineAxis;
                const u = y * e.a.x - x * e.a.y, v = y * e.b.x - x * e.b.y;
                const a = side * (x * e.a.x + y * e.a.y), b = side * (x * e.b.x + y * e.b.y);
                if (!search(branch.root, e, ({ lo, hi, x0, x1, minRR, maxRR })=>{
                    if (x0 !== x1) {
                        const nearY = max(0n, min(a, b) - hi), farY = max(a, b) - lo;
                        const nearX = max(0n, max(x0 - max(u, v), min(u, v) - x1));
                        const farX = max(x1 - min(u, v), max(u, v) - x0);
                        return farY >= 0n && nearX * nearX + nearY * nearY <= maxRR * norm && farX * farX + farY * farY >= minRR * norm;
                    }
                    const column = x0 === lineAxis.cx ? lineAxis : {
                        ...lineAxis,
                        cx: x0
                    };
                    const wide = translationRange(e, column, side, maxRR * norm);
                    if (!wide || wide.lo > hi) return false;
                    if (minRR === maxRR) return wide.hi >= lo;
                    const narrow = translationRange(e, column, side, minRR * norm);
                    return !narrow || narrow.limit >= lo;
                })) return false;
            }
        }
        return true;
    }
    return {
        ...index,
        separated: false,
        visit
    };
}
function centerAxis(arcs) {
    let axis, votes = 0;
    let prev;
    for (const e of arcs){
        if (!e.disk) continue;
        if (prev) {
            const u = (prev.a.x + prev.b.x) / 2n, v = prev.a.y;
            const dx = (e.a.x + e.b.x) / 2n - u, dy = e.a.y - v;
            if (!dx && !dy) continue;
            if (!axis || !votes) {
                const k = directionDivisor(dx, dy), x = dx / k, y = dy / k;
                axis = {
                    x,
                    y,
                    cx: y * u - x * v
                };
            }
            votes += axis.y * u - axis.x * v === axis.cx && axis.y * dx === axis.x * dy ? 1 : -1;
        }
        prev = e;
    }
    return votes ? axis : undefined;
}
function halfBranch(e, x, y, h) {
    if (!e.disk) {
        const a = x * e.a.x + y * e.a.y - h, b = x * e.b.x + y * e.b.y - h;
        if (!a && !b) return BigInt(sign(e.m * (x * e.dy - y * e.dx)));
        if (a >= 0n && b >= 0n) return 1n;
        if (a <= 0n && b <= 0n) return -1n;
        return 0n;
    }
    if (!x) return sign(e.m) !== sign(e.dx) ? 1n : -1n;
    if (!e.trim) return 0n;
    const { left, right, low, high } = e.box, mid = h * trimUnit;
    if (x * left + min(y * low, y * high) >= mid) return 1n;
    if (x * right + max(y * low, y * high) <= mid) return -1n;
    return 0n;
}
function offsetAxis(arcs) {
    const vertical = {
        x: 0n,
        y: 1n,
        cx: 0n
    };
    let x0, x1 = 0n, y0 = 0n, y1 = 0n, leftY = 0n, rightY = 0n;
    for (const e of arcs){
        if (!e.disk) continue;
        if (!e.trim) return vertical;
        const x = (e.a.x + e.b.x) / 2n, y = e.a.y;
        if (x0 === undefined) {
            x0 = x1 = x;
            leftY = rightY = y0 = y1 = y;
            continue;
        }
        if (x < x0) {
            x0 = x;
            leftY = y;
        }
        if (x > x1) {
            x1 = x;
            rightY = y;
        }
        y0 = min(y0, y);
        y1 = max(y1, y);
    }
    if (x0 === undefined || x0 === x1) return vertical;
    const dx = x1 - x0, dy = rightY - leftY;
    if (dy) {
        const k = directionDivisor(dx, dy), x = dx / k, y = dy / k;
        if (2n * abs(dy) >= y1 - y0 || arcs.every((e)=>!e.disk || halfBranch(e, x, y, x * ((e.a.x + e.b.x) / 2n) + y * e.a.y))) return {
            x,
            y,
            cx: 0n
        };
    }
    return dx > y1 - y0 ? {
        x: 1n,
        y: 0n,
        cx: 0n
    } : vertical;
}
function translatedHalves(arcs, offsets = false) {
    const direction = offsets ? offsetAxis(arcs) : centerAxis(arcs);
    if (!direction) return;
    const { x, y, cx } = direction;
    const upper = new Map(), lower = new Map();
    const native = arcs.some((e)=>e.trim);
    const both = new Set();
    function insert(map, h, e) {
        const list = map.get(h) ?? [];
        list.push(e);
        map.set(h, list);
    }
    let mixed = false, varying = false, r = 0n, skipped = 0;
    for (const e of arcs){
        const c = e.circle, height = x * c.x + y * c.y;
        const aligned = offsets || y * c.x - x * c.y === cx * c.w;
        const side = aligned && (e.disk || native && abs(e.m) <= e.n) ? halfBranch(e, x * c.w, y * c.w, height) : 0n;
        if (!aligned || !side && !native) {
            skipped++;
            if (4 * skipped > arcs.length || skipped * arcs.length > arrangementSpanLimit) return;
            continue;
        }
        if (!e.disk) mixed = true;
        else if (!r) r = abs(e.dx) / 2n;
        else if (abs(e.dx) !== 2n * r) varying = true;
        const h = floorQuotient(height, c.w);
        if (side >= 0n) insert(upper, h, e);
        if (side <= 0n) insert(lower, -h, e);
        if (!side) both.add(e);
    }
    if (skipped && upper.size + lower.size < 16) return;
    const rr = r * r * (x * x + y * y), axis = {
        x,
        y,
        cx,
        rr
    };
    const opposing = upper.size > 0 && lower.size > 0;
    if (!offsets && !mixed && varying && !opposing) {
        const expanding = upper.size ? expandingHalves(upper, axis, 1n) : expandingHalves(lower, axis, -1n);
        if (expanding) return expanding;
    }
    const groups = new Map(upper);
    for (const [h, list] of lower){
        const unique = both.size ? list.filter((e)=>!both.has(e)) : list;
        if (!unique.length) continue;
        const same = groups.get(-h);
        groups.set(-h, same ? same.concat(unique) : unique);
    }
    if (offsets || varying || mixed) return varyingHalves(upper, lower, axis, groups, mixed ? trimUnit : 1n, both);
    const diameter = opposing ? floorRoot(4n * rr) : 0n;
    function opposite(e, h, above) {
        let lo = above ? h + 1n : h - diameter, hi = above ? h + diameter : h - 1n;
        if (e.trim) {
            const p = projectedTrim(e, x, y);
            lo = max(lo, -floorQuotient(-2n * p.lo, trimUnit) - h);
            hi = min(hi, floorQuotient(2n * p.hi, trimUnit) - h);
        }
        return {
            lo,
            hi
        };
    }
    function visit(lines, budget, add) {
        if (opposing) {
            const rows = [], queries = [];
            for (const [h, list] of upper)for (const e of list){
                const { lo, hi } = opposite(e, h, true);
                if (lo <= hi) rows.push({
                    e,
                    k: h,
                    lo,
                    back: hi,
                    front: undefined
                });
            }
            for (const [h, list] of lower)for (const source of list)queries.push({
                source,
                key: -h
            });
            queries.sort((a, b)=>sign(a.key - b.key));
            if (rows.length && !sweepPairs(rows, queries, (e)=>{
                const back = opposite(e, x * ((e.a.x + e.b.x) / 2n) + y * e.a.y, false);
                return {
                    back,
                    front: undefined
                };
            }, (a, b)=>--budget >= 0 && add(a, b))) return false;
        }
        if (!lines.length) return true;
        for (const side of [
            1n,
            -1n
        ]){
            const byHeight = side > 0n ? upper : lower;
            if (!byHeight.size) continue;
            const levels = [
                ...byHeight.keys()
            ].sort((a, b)=>sign(a - b));
            function query(e, lo, hi, seen) {
                let i = 0, j = levels.length;
                while(i < j){
                    const mid = i + j >>> 1;
                    if (levels[mid] < lo) i = mid + 1;
                    else j = mid;
                }
                for(; i < levels.length && levels[i] <= hi; i++){
                    const h = levels[i];
                    for (const arc of byHeight.get(h)){
                        if (seen && seen.lo <= -h && -h <= seen.hi && both.has(arc)) continue;
                        if (--budget < 0 || !add(e, arc)) return false;
                    }
                }
                return true;
            }
            for (const e of lines){
                const range = translationRange(e, axis, side);
                if (!range || range.lo > range.hi) continue;
                const seen = side < 0n && both.size ? translationRange(e, axis, 1n) : undefined;
                if (!query(e, range.lo, range.hi, seen)) return false;
            }
        }
        return true;
    }
    return {
        ...supportIndex([
            ...groups.values()
        ], true),
        separated: !opposing,
        visit
    };
}
function diameterBands(sorted, split) {
    const groups = [];
    const limit = Math.ceil(Math.log2(sorted.length));
    let first = 0;
    for(let i = 1; i <= sorted.length; i++){
        if (i !== sorted.length && i !== split && 2n * abs(sorted[i - 1].dx) >= abs(sorted[i].dx)) continue;
        if (groups.length >= limit) return;
        groups.push(sorted.slice(first, i));
        first = i;
    }
    return translationBands(sorted, groups);
}
function centerBands(arcs) {
    if (arcs.length < 32 || arcs.some((e)=>!e.trim)) return;
    let best = 0n, cut = 0, order;
    const n = BigInt(arcs.length);
    for (const horizontal of [
        true,
        false
    ]){
        const center = (e)=>horizontal ? e.a.x + e.b.x : 2n * e.a.y;
        const rows = arcs.slice().sort((a, b)=>sign(center(a) - center(b)));
        const width = center(rows[rows.length - 1]) - center(rows[0]);
        for(let i = 16; i <= rows.length - 16; i++){
            const gap = center(rows[i]) - center(rows[i - 1]);
            if (gap > best && gap * n >= 16n * width) {
                best = gap;
                cut = i;
                order = rows;
            }
        }
    }
    if (order) return translationBands(arcs, [
        order.slice(0, cut),
        order.slice(cut)
    ]);
}
function translationBands(arcs, groups) {
    const bands = [];
    const roots = [];
    for (const rows of groups){
        const direct = translatedHalves(rows);
        const part = direct?.members.size === rows.length ? direct : translatedHalves(rows, true);
        if (!part || part.members.size !== rows.length) return;
        bands.push(part);
        roots.push(tree(rows));
    }
    function visit(lines, budget, add) {
        for (const part of bands)if (!part.visit(lines, budget, add)) return false;
        let work = 8 * arcs.length * (1 + Math.ceil(Math.log2(arcs.length))) + 4 * arrangementSpanLimit;
        function walk(a, b) {
            if (--work < 0) return false;
            if (!boxesMeet(a, b)) return true;
            const u = a.disks, v = b.disks;
            const gap = max(u.small - v.large, v.small - u.large);
            if (gap > 0n) {
                const x = max(u.x1 - v.x0, v.x1 - u.x0), y = max(u.y1 - v.y0, v.y1 - u.y0);
                if (x * x + y * y < gap * gap) return true;
            }
            const x = max(0n, max(u.x0 - v.x1, v.x0 - u.x1)), y = max(0n, max(u.y0 - v.y1, v.y0 - u.y1));
            const sum = u.large + v.large;
            if (x * x + y * y > sum * sum) return true;
            const box = {
                left: max(a.left, b.left),
                right: min(a.right, b.right),
                low: max(a.low, b.low),
                high: min(a.high, b.high)
            };
            if (!mayReachBox(box, u) || !mayReachBox(box, v)) return true;
            if ('children' in a) return walk(b, a.children[0]) && walk(b, a.children[1]);
            if ('children' in b) return walk(a, b.children[0]) && walk(a, b.children[1]);
            return add(a.leaf, b.leaf);
        }
        for (const [i, root] of roots.entries())for(let j = 0; j < i; j++)if (!walk(root, roots[j])) return false;
        return true;
    }
    const siblings = {
        get (e) {
            return bands.find((part)=>part.members.has(e)).siblings.get(e);
        }
    };
    return {
        members: new Set(arcs),
        siblings,
        separated: false,
        visit
    };
}
function parallelArcs(edges) {
    const arcs = edges.filter((e)=>e.circle);
    if (arcs.length < 16) return;
    const straight = edges.filter((e)=>!e.circle), families = parallelFamilies(straight);
    const c = arcs[0].circle;
    const concentric = arcs.every(({ circle: d })=>c.x * d.w === d.x * c.w && c.y * d.w === d.y * c.w);
    const sorted = concentric ? [] : arcs.slice().sort(supportOrder);
    const single = sorted.length ? nestedSupports(sorted) : undefined;
    let chains = sorted.length ? diskChains(sorted, single, edges.length) : [];
    let translated;
    const partial = chains.length === 1 && chains[0].order.length < arcs.length;
    if (!concentric && (!chains.length || partial)) {
        const core = translationCluster(arcs, sorted), extra = arcs.length - core.length;
        if (extra > 1) {
            const large = sorted.slice(core.length);
            const tail = diskChains(large, nestedSupports(large), edges.length);
            if (tail.reduce((n, c)=>n + c.order.length, 0) === extra) {
                translated = translatedHalves(core, true);
                if (translated) chains = tail;
            } else if (!chains.length && extra >= 16) translated = diameterBands(sorted, core.length);
        }
        if (!chains.length && !translated) {
            const subset = 4 * extra <= arcs.length && extra * edges.length <= arrangementSpanLimit ? core : arcs;
            translated = translatedHalves(arcs) ?? (!extra ? centerBands(arcs) : undefined) ?? translatedHalves(subset, true);
        }
    }
    if (!chains.length && !translated && straight.length < 16) return;
    const common = chains.length || translated ? undefined : supportGroups(arcs, true);
    const supports = translated ? [
        translated,
        ...chains
    ] : common ? [
        common
    ] : chains;
    if (!supports.length) return;
    const pairs = new Map();
    let budget = Math.min(arrangementSpanLimit, 16 * edges.length);
    let lineBudget = arrangementSpanLimit, circleBudget = arrangementSpanLimit;
    function add(a, b, only) {
        if (!boxesMeet(a.box, b.box)) return true;
        if (only && tip(a, only) && tip(b, only)) return true;
        const remaining = a.circle && b.circle ? --circleBudget : a.circle || b.circle ? --budget : --lineBudget;
        if (remaining < 0) return false;
        const later = a.ring > b.ring ? a : b;
        const row = pairs.get(later) ?? [];
        row.push(later === a ? b : a);
        pairs.set(later, row);
        return true;
    }
    if (translated && !translated.visit(straight, budget, add)) {
        if (!translated.separated) return;
        const { members, siblings } = translated;
        return {
            members,
            siblings,
            cuts: [],
            required: 0,
            other: tree(edges.filter((e)=>!members.has(e)))
        };
    }
    const complete = single?.order.length === arcs.length && commonTangency(single);
    const pencil = complete || !translated && !single && chains.length > 1 ? circleJunction(arcs, active, tip) : undefined;
    const full = pencil?.members.size === arcs.length;
    const cuts = full || pencil && (straight.length < 16 || !supportGroups(arcs, true)) ? pencil.cuts : [];
    if (!full) for (const [i, chain] of chains.entries()){
        if (translated && !betweenChains(translated.members, chain.order, add)) return;
        for(let j = 0; j < i; j++)if (!chainPairs(chain, chains[j], Math.min(budget, circleBudget), add)) return;
    }
    if (!full) for (const circles of chains)for (const { p, first, last } of circles.contacts){
        const live = circles.groups.slice(first, last + 1).flatMap((group, id)=>group.filter((e)=>active(e, p)).map((e)=>({
                    e,
                    id
                })));
        live.sort((a, b)=>a.e.ring - b.e.ring || a.e.index - b.e.index);
        const head = live[0];
        if (!head) continue;
        const second = live.find((q)=>q.id !== head.id);
        if (!second) continue;
        for(let i = 1; i < live.length; i++){
            const { e, id } = live[i];
            if (!add(e, id === head.id ? second.e : head.e, p)) return;
        }
    }
    const owners = new Map();
    for (const family of families){
        const axis = family.anchor, norm = axis.dx * axis.dx + axis.dy * axis.dy;
        for (const { order } of chains){
            const rows = Array.from(family.members, (e)=>nestedRange(e, axis, order, norm));
            const queries = order.map((source, i)=>({
                    source,
                    key: BigInt(i)
                }));
            if (!sweepPairs(rows, queries, (e)=>arcOffsets(e, axis, norm), add)) return;
        }
        if (common) {
            const d = common.anchor.circle;
            const rows = Array.from(family.members, (e)=>segmentRadii(e, axis, d, norm));
            const queries = Array.from(common.members, (source)=>{
                const x = source.a.x * d.w - d.x, y = source.a.y * d.w - d.y;
                return {
                    source,
                    key: (x * x + y * y) * norm
                };
            }).sort((u, v)=>sign(u.key - v.key));
            if (!sweepPairs(rows, queries, (e)=>arcOffsets(e, axis, norm), add)) return;
        }
        for (const e of family.members)owners.set(e, family.siblings);
    }
    function record(pending) {
        for(let i = 0; i < pending.length; i += 2)if (!add(pending[i], pending[i + 1])) return false;
        return true;
    }
    let otherLines = straight.filter((e)=>!owners.has(e));
    const orders = !otherLines.length ? [] : common ? [
        [
            ...common.members
        ].sort(radiusOrder)
    ] : chains.map((c)=>c.order);
    const junctions = [], junctionCuts = [];
    let required = 0;
    if (straight.length * (straight.length - 1) > 2 * lineBudget) while(otherLines.length >= bundleSize){
        const hub = concurrentLines(otherLines, true);
        if (!hub) break;
        const lines = [
            ...hub.members
        ], pending = otherLineArcs(lines, orders, budget, true);
        if (!pending) break;
        if (!record(pending)) return;
        junctions.push({
            lines,
            p: hub.p,
            directions: hub.directions,
            siblings: hub.siblings
        });
        for (const e of hub.cuts)junctionCuts.push(e);
        required += hub.required;
        otherLines = otherLines.filter((e)=>!hub.members.has(e));
    }
    let allOrdered = false;
    if (otherLines.length) {
        const pending = otherLineArcs(otherLines, orders, budget, false);
        if (pending) {
            const rest = junctions.length ? [
                ...owners.keys(),
                ...otherLines
            ] : straight;
            const slab = (!families.length || otherLines.length * rest.length > lineBudget) && orderedLines(rest, rest, slabAxis(rest));
            if (slab) {
                for (const e of rest)owners.set(e, slab.siblings);
                allOrdered = true;
            } else {
                const index = tree(rest);
                for (const e of otherLines){
                    const near = [];
                    candidates(index, e, near);
                    for (const f of near){
                        if (e.ring <= f.ring && !owners.has(f)) continue;
                        if (!add(e, f)) return;
                    }
                }
                const empty = new Map();
                for (const e of otherLines)owners.set(e, empty);
            }
            if (!record(pending)) return;
        } else if (!junctions.length && owners.size < straight.length / 4) return;
    }
    if (!allOrdered) for (const [i, family] of families.entries()){
        for(let j = 0; j < i; j++)if (!transversePairs(families[j], family, add)) return;
    }
    for (const { lines, p, directions, siblings } of junctions.reverse()){
        const queries = [];
        for (const e of owners.keys()){
            if (!lineThrough(e, p)) {
                queries.push(e);
                continue;
            }
            const same = directions.get(directionKey(e));
            if (same) {
                for (const f of siblings.get(same) ?? [
                    same
                ])if (!add(e, f)) return;
            }
            if (covers(e, p) && !endpoint(e, p) && !add(e, lines[0] === same ? lines[1] : lines[0])) return;
        }
        if (queries.length) {
            const pending = orderedLinePairs(lines, [
                queries
            ], lineBudget, true);
            if (!pending || !record(pending)) return;
        }
        for (const e of lines)owners.set(e, siblings);
    }
    const primary = supports[0], members = primary.members;
    for (const group of supports.slice(1))for (const e of group.members)owners.set(e, group.siblings);
    for (const e of owners.keys())members.add(e);
    const siblings = {
        get (e) {
            const same = (owners.get(e) ?? primary.siblings).get(e) ?? [];
            const cross = pairs.get(e);
            return cross ? same.concat(cross) : same;
        }
    };
    const rest = edges.filter((e)=>!members.has(e));
    return {
        members,
        siblings,
        cuts: junctions.length ? junctionCuts.concat(cuts) : cuts,
        required,
        other: rest.length ? tree(rest) : undefined
    };
}
const bundleSize = 64;
function lineBundle(edges) {
    const lines = edges.filter((e)=>!e.circle && e.dx && e.dy);
    if (lines.length < bundleSize || lines.length < edges.length / 4) return;
    const first = lines[0];
    if (lines.every((e)=>first.dx * e.dy === first.dy * e.dx)) return;
    return {
        lines,
        x: widerAxis(lines)
    };
}
function widerAxis(lines) {
    let width = 0n, height = 0n;
    for (const e of lines){
        width += abs(e.dx);
        height += abs(e.dy);
    }
    return width >= height ? 'x' : 'y';
}
function slabAxis(lines) {
    if (lines.every((e)=>e.dx)) return 'x';
    if (lines.every((e)=>e.dy)) return 'y';
    const excluded = new Set();
    for (const { dx, dy } of lines)if (dy && dx % dy === 0n) excluded.add(-dx / dy);
    let k = 1n;
    while(excluded.has(k))k++;
    return k;
}
function along(p, x) {
    return typeof x === 'bigint' ? p.x + x * p.y : p[x];
}
function lineRuns(sources, x) {
    const y = x === 'y' ? 'x' : 'y';
    const rows = sources.map((source)=>{
        const { a, b } = source, u = along(a, x), v = along(b, x);
        const d = abs(v - u), rise = v > u ? b[y] - a[y] : a[y] - b[y];
        return {
            source,
            d,
            rise,
            offset: a[y] * d - u * rise,
            lo: min(u, v),
            hi: max(u, v),
            run: -1
        };
    });
    const compareAt = (a, b, t)=>sign((a.offset + a.rise * t) * b.d - (b.offset + b.rise * t) * a.d);
    const runs = [];
    function build(i, j, reverse) {
        const first = rows[reverse ? j - 1 : i], last = rows[reverse ? i : j - 1];
        if (j - i === 1) {
            first.run = runs.length;
            return {
                first,
                last,
                earliest: first.source.ring,
                lo: first.lo,
                hi: first.hi
            };
        }
        const mid = i + j >>> 1, a = build(i, mid, reverse), b = build(mid, j, reverse);
        return {
            first,
            last,
            earliest: Math.min(a.earliest, b.earliest),
            children: [
                a,
                b
            ],
            lo: min(a.lo, b.lo),
            hi: max(a.hi, b.hi)
        };
    }
    const limit = 2 * Math.ceil(Math.log2(rows.length));
    for(let i = 0; i < rows.length;){
        if (runs.length >= limit) return;
        let lo = rows[i].lo, hi = rows[i].hi, j = i + 1, order = 0;
        let lower, upper;
        for(; j < rows.length; j++){
            const a = rows[j - 1], b = rows[j];
            lo = min(lo, b.lo);
            hi = max(hi, b.hi);
            if (!order) order = compareAt(a, b, lo);
            if (!order) break;
            const low = order < 0 ? a : b, high = order < 0 ? b : a;
            const d = high.rise * low.d - low.rise * high.d;
            const n = low.offset * high.d - high.offset * low.d;
            if (!d && n >= 0n) break;
            if (d > 0n && (!lower || n * lower.d > lower.n * d)) lower = {
                n,
                d
            };
            if (d < 0n && (!upper || -n * upper.d < upper.n * -d)) upper = {
                n: -n,
                d: -d
            };
            if (lower && lo * lower.d <= lower.n || upper && hi * upper.d >= upper.n) break;
        }
        runs.push(build(i, j, order > 0));
        i = j;
    }
    const lookup = new Map(rows.map((r)=>[
            r.source,
            r
        ]));
    return {
        get (e) {
            const row = lookup.get(e), near = [];
            function visit(node) {
                if (node.earliest >= e.ring) return;
                const lo = max(node.lo, row.lo), hi = min(node.hi, row.hi);
                if (lo > hi) return;
                if (compareAt(row, node.first, lo) < 0 && compareAt(row, node.first, hi) < 0) return;
                if (compareAt(row, node.last, lo) > 0 && compareAt(row, node.last, hi) > 0) return;
                if (node.children) for (const child of node.children)visit(child);
                else near.push(node.first.source);
            }
            for(let i = 0; i < runs.length; i++)if (i !== row.run) visit(runs[i]);
            return near;
        }
    };
}
const rightOrder = (a, b)=>sign(a.right * b.d - b.right * a.d);
function sparseLinePairs(rows) {
    const sparse = new Map();
    const sorted = rows.slice();
    let budget = Math.min(arrangementSpanLimit, 16 * rows.length);
    for(let i = 1; i < rows.length; i++){
        const row = rows[i];
        let j = i;
        while(j && rightOrder(sorted[j - 1], row) >= 0){
            if (--budget < 0) return;
            const a = sorted[j - 1].source, b = row.source;
            const later = a.ring > b.ring ? a : b;
            const neighbors = sparse.get(later) ?? [];
            neighbors.push(later === a ? b : a);
            sparse.set(later, neighbors);
            sorted[j] = sorted[j - 1];
            j--;
        }
        sorted[j] = row;
    }
    return sparse;
}
function slabRows(lines, x) {
    const y = x === 'y' ? 'x' : 'y';
    let lo = along(lines[0].a, x), hi = lo;
    for (const { a, b } of lines){
        const u = along(a, x), v = along(b, x);
        lo = min(lo, min(u, v));
        hi = max(hi, max(u, v));
    }
    return lines.map((source)=>{
        const { a, b } = source, u = along(a, x), v = along(b, x);
        const d = abs(v - u), rise = v > u ? b[y] - a[y] : a[y] - b[y];
        return {
            source,
            d,
            left: a[y] * d + (lo - u) * rise,
            right: a[y] * d + (hi - u) * rise
        };
    });
}
function orderedLines(edges, lines, x) {
    const rows = slabRows(lines, x);
    rows.sort((a, b)=>sign(a.left * b.d - b.left * a.d) || rightOrder(b, a));
    const siblings = sparseLinePairs(rows) ?? lineRuns(rows.map((r)=>r.source), x);
    if (!siblings) return;
    const members = new Set(lines), rest = edges.filter((e)=>!members.has(e));
    return {
        members,
        siblings,
        cuts: [],
        required: 0,
        other: rest.length ? tree(rest) : undefined
    };
}
function circlePencil(edges, supportOrder = false) {
    const minimum = supportOrder ? 32 : 512;
    if (edges.length < minimum) return;
    const arcs = edges.filter((e)=>e.circle);
    if (arcs.length < minimum) return;
    const sample = Array.from({
        length: 16
    }, (_, i)=>arcs[Math.floor(i * arcs.length / 16)]);
    for (const [i, anchor] of sample.entries()){
        const other = sample[(i + 1) % sample.length];
        const a = anchor.circle, b = other.circle;
        const x = a.x * b.w - b.x * a.w, y = a.y * b.w - b.y * a.w, c = b.c * a.w - a.c * b.w;
        if (!x && !y) continue;
        function belongs(e) {
            const d = e.circle;
            const u = a.x * d.w - d.x * a.w, v = a.y * d.w - d.y * a.w, k = d.c * a.w - a.c * d.w;
            return u * y === v * x && (x ? x * k === u * c : y * k === v * c);
        }
        if (sample.filter(belongs).length < 8) continue;
        const groups = new Map(), siblings = new Map();
        const members = new Set();
        for (const e of arcs){
            if (!belongs(e)) continue;
            const d = e.circle, n = x ? d.x : d.y;
            let u = abs(n), v = d.w;
            while(v)[u, v] = [
                v,
                u % v
            ];
            const key = n / u + '/' + d.w / u;
            const group = groups.get(key) ?? [];
            if (supportOrder && group.length >= 8) continue;
            group.push(e);
            groups.set(key, group);
            siblings.set(e, group);
            members.add(e);
        }
        if (groups.size < 32 || members.size < arcs.length / 4) continue;
        const rest = edges.filter((e)=>!members.has(e));
        const contacts = [];
        for (const p of intersections(anchor, other)){
            const incident = [
                ...members
            ].filter((e)=>covers(e, p));
            if (supportOrder || incident.some((e)=>siblings.get(e) !== siblings.get(incident[0]))) contacts.push({
                p,
                incident
            });
        }
        return {
            members,
            siblings,
            groups,
            contacts,
            other: rest.length ? supportOrder ? radialSupportIndex(rest) : tree(rest) : undefined
        };
    }
}
function circleJunction(edges, active, tip) {
    const family = circlePencil(edges);
    if (!family) return;
    const { members, siblings, contacts, other } = family, cuts = [];
    for (const { p, incident } of contacts){
        const live = incident.filter((e)=>active(e, p));
        const first = live[0];
        if (!first) continue;
        const second = live.find((e)=>siblings.get(e) !== siblings.get(first));
        if (!second) continue;
        for (const e of live)if (!tip(e, p)) cuts.push(e, siblings.get(e) === siblings.get(first) ? second : first);
    }
    const local = supportIndex([
        ...family.groups.values()
    ], true);
    return {
        members,
        cuts,
        required: 0,
        siblings: local.siblings,
        other
    };
}
function bundleNormal(lines, axis) {
    let x = 0n, y = 0n;
    for (const e of lines){
        const reverse = (axis === 'x' ? e.dx : e.dy) < 0n;
        x += reverse ? e.dy : -e.dy;
        y += reverse ? -e.dx : e.dx;
    }
    if (x && y) return {
        x,
        y
    };
}
function projectedRange(e, normal) {
    const { left, right, low, high } = e.box;
    const a = normal.x * left, b = normal.x * right, c = normal.y * low, d = normal.y * high;
    if (e.circle) return {
        source: e,
        lo: min(a, b) + min(c, d),
        hi: max(a, b) + max(c, d)
    };
    const rising = e.dx < 0n === e.dy < 0n;
    const u = a + (rising ? c : d), v = b + (rising ? d : c);
    return {
        source: e,
        lo: min(u, v),
        hi: max(u, v)
    };
}
function addCandidate(siblings, e, f) {
    if (!boxesMeet(e.box, f.box) || e.trim && e.trim.owner === f.trim?.owner) return;
    const later = e.ring > f.ring || e.ring === f.ring && e.index > f.index ? e : f;
    const near = siblings.get(later) ?? [];
    near.push(later === e ? f : e);
    siblings.set(later, near);
}
function obliqueStrips(edges) {
    if (edges.length < bundleSize || !edges.some((e)=>e.circle)) return;
    const axes = [];
    for(let i = 0; i < 33; i++){
        const e = edges[Math.floor(i * edges.length / 33)], t = e.trim;
        let dx = e.dx * trimUnit, dy = e.dy * trimUnit;
        if (t) {
            const a = tipBox(t.start, abs(e.dx) / 2n, t.owner);
            const b = tipBox(t.end, abs(e.dx) / 2n, t.owner);
            dx = b.left + b.right - a.left - a.right;
            dy = b.low + b.high - a.low - a.high;
        }
        if (dx && dy) axes.push(dx > 0n ? {
            dx,
            dy
        } : {
            dx: -dx,
            dy: -dy
        });
    }
    if (axes.length < 8) return;
    axes.sort((a, b)=>sign(a.dy * b.dx - b.dy * a.dx));
    const axis = axes[axes.length >> 1], { dx, dy } = axis, norm = dx * dx + dy * dy;
    const rows = edges.map((e)=>{
        if (!e.circle) {
            const a = dx * e.a.y - dy * e.a.x, b = dx * e.b.y - dy * e.b.x;
            return {
                e,
                lo: min(a, b),
                hi: max(a, b)
            };
        }
        const { back, front } = arcOffsets(e, axis, norm);
        const a = back ?? front, b = front ?? back;
        return {
            e,
            lo: min(a.lo, b.lo) - 1n,
            hi: max(a.hi, b.hi) + 1n
        };
    });
    rows.sort((a, b)=>sign(a.lo - b.lo));
    let budget = Math.min(arrangementSpanLimit, 16 * edges.length);
    const siblings = new Map();
    for(let i = 0; i < rows.length; i++){
        const { e, hi } = rows[i];
        for(let j = i + 1; j < rows.length && rows[j].lo <= hi; j++){
            if (--budget < 0) return;
            addCandidate(siblings, e, rows[j].e);
        }
    }
    return {
        members: new Set(edges),
        siblings,
        cuts: [],
        required: 0,
        other: undefined
    };
}
function monotoneBundle(edges) {
    if (edges.length < bundleSize) return;
    let axis;
    for (const e of edges){
        if (!e.circle || abs(e.m) > e.n) continue;
        if (!axis || abs(e.m) * axis.n > abs(axis.m) * e.n) axis = e;
    }
    if (!axis) return;
    return orderBundle(edges, 1n, 0n) ?? orderBundle(edges, 0n, 1n) ?? (axis.dx && axis.dy ? orderBundle(edges, axis.dx, axis.dy) : undefined);
}
function aboveGraph({ x, y }, e) {
    const c = e.circle;
    if (!c) return sign(e.dx) * sign((y - e.a.y) * e.dx - (x - e.a.x) * e.dy);
    const r = c.rr - (x * c.w - c.x) ** 2n;
    return radical(y * c.w - c.y, sign(e.m) === sign(e.dx) ? 1n : -1n, r);
}
function sweepBundle(rows) {
    const blocks = [], owner = new Map();
    const siblings = new Map();
    const width = Math.ceil(Math.sqrt(rows.length));
    const left = (r)=>r.curve.dx > 0n ? r.curve.a : r.curve.b;
    let budget = 16 * rows.length, emitted = 0;
    function separate(lower, upper) {
        let ordered = true;
        for (const a of lower.items)for (const b of upper.items){
            if (--budget < 0) return false;
            const u = a.curve, v = b.curve, roots = intersections(u, v);
            if (!roots || roots.some((p)=>covers(u, p) && covers(v, p))) {
                if (++emitted > arrangementSpanLimit) {
                    budget = -1;
                    return false;
                }
                addCandidate(siblings, a.source, b.source);
                ordered = false;
            } else if (ordered) {
                ordered = a.lo >= b.lo ? aboveGraph(left(a), v) < 0 : aboveGraph(left(b), u) > 0;
            }
        }
        return ordered;
    }
    function locate(list, p) {
        let lo = 0, hi = list.length;
        while(lo < hi){
            const mid = lo + hi >>> 1;
            if (aboveGraph(p, list[mid].items[0].curve) > 0) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }
    function insert(row) {
        const p = left(row);
        if (!blocks.length) blocks.push([]);
        let lo = 0, hi = blocks.length - 1;
        while(lo < hi){
            const mid = lo + hi >>> 1;
            if (aboveGraph(p, blocks[mid].at(-1).items[0].curve) > 0) lo = mid + 1;
            else hi = mid;
        }
        const block = blocks[lo], g = {
            items: [
                row
            ],
            block
        };
        block.splice(locate(block, p), 0, g);
        owner.set(row, g);
        if (block.length > 2 * width) {
            const part = block.splice(width);
            for (const item of part)item.block = part;
            blocks.splice(lo + 1, 0, part);
        }
        return g;
    }
    function neighbor(g, step) {
        const b = g.block, peer = b[b.indexOf(g) + step];
        return peer ?? blocks[blocks.indexOf(b) + step]?.at(step < 0 ? -1 : 0);
    }
    function remove(g) {
        const b = g.block;
        b.splice(b.indexOf(g), 1);
        if (!b.length) blocks.splice(blocks.indexOf(b), 1);
    }
    function repair(g) {
        for(;;){
            const a = neighbor(g, -1), b = neighbor(g, 1);
            const peer = a && !separate(a, g) ? a : b && !separate(g, b) ? b : undefined;
            if (!peer || budget < 0) return;
            remove(peer);
            for (const r of peer.items){
                g.items.push(r);
                owner.set(r, g);
            }
        }
    }
    rows.sort((a, b)=>sign(a.lo - b.lo));
    const ends = rows.slice().sort((a, b)=>sign(a.hi - b.hi));
    let start = 0, end = 0;
    while(end < ends.length){
        if (start < rows.length && rows[start].lo <= ends[end].hi) {
            repair(insert(rows[start++]));
        } else {
            const r = ends[end++], g = owner.get(r);
            owner.delete(r);
            g.items.splice(g.items.indexOf(r), 1);
            if (!g.items.length) {
                const a = neighbor(g, -1), b = neighbor(g, 1);
                remove(g);
                if (a && b) repair(a);
            }
        }
        if (budget < 0) return;
    }
    return siblings;
}
function orderBundle(edges, dx, dy) {
    const project = ({ x, y })=>({
            x: x * dx + y * dy,
            y: y * dx - x * dy
        });
    const rows = [], rest = [];
    for (const e of edges){
        const curve = dy ? piece(project(e.a), project(e.b), e.ring, e.m, e.n) : e;
        const c = curve.circle;
        if (!curve.dx || abs(curve.m) > curve.n || c && (curve.a.y * c.w - c.y) * (curve.b.y * c.w - c.y) < 0n) {
            rest.push(e);
            if (rest.length > Math.ceil(Math.log2(edges.length))) return;
            continue;
        }
        rows.push({
            source: e,
            lo: min(curve.a.x, curve.b.x),
            hi: max(curve.a.x, curve.b.x),
            curve
        });
    }
    const lo = rows.reduce((v, r)=>max(v, r.lo), rows[0].lo);
    const hi = rows.reduce((v, r)=>min(v, r.hi), rows[0].hi);
    const group = (siblings)=>({
            members: new Set(rows.map((r)=>r.source)),
            siblings,
            cuts: [],
            required: 0,
            other: rest.length ? tree(rest) : undefined
        });
    if (lo >= hi) {
        const swept = sweepBundle(rows);
        return swept && group(swept);
    }
    for (const row of rows){
        const hits = [];
        slice(row.curve, lo + hi, 2n, hits);
        if (hits.length !== 1) return;
        row.hit = hits[0];
    }
    rows.sort((a, b)=>compare(a.hit, b.hit));
    const n = rows.length, siblings = new Map(), emitted = new Set();
    let budget = 16 * n;
    for (const left of [
        true,
        false
    ]){
        const order = rows.map((_, i)=>i).sort((i, j)=>left ? sign(rows[i].lo - rows[j].lo) : sign(rows[j].hi - rows[i].hi));
        const prev = Int32Array.from(rows, (_, i)=>i - 1), next = Int32Array.from(rows, (_, i)=>i + 1);
        const joined = new Uint8Array(n);
        for(let k = n - 1; k >= 0; k--){
            const i = order[k], a = prev[i], b = next[i];
            if (a >= 0) next[a] = b;
            if (b < n) prev[b] = a;
        }
        for (const i of order){
            const row = rows[i], a = prev[i], b = next[i];
            if (a >= 0) {
                next[a] = i;
                joined[i] = joined[a];
            }
            if (b < n) prev[b] = i;
            for (const down of [
                true,
                false
            ]){
                let j = down ? a : b, boundary = down ? a : i, hit = false;
                while(j >= 0 && j < n){
                    if (--budget < 0) return;
                    const peer = rows[j], u = row.curve, v = peer.curve;
                    const roots = intersections(u, v);
                    if (!roots || roots.some((p)=>covers(u, p) && covers(v, p))) {
                        hit = true;
                        const e = row.source, f = peer.source, key = Math.min(i, j) * n + Math.max(i, j);
                        if (!emitted.has(key)) {
                            if (emitted.size === arrangementSpanLimit) return;
                            emitted.add(key);
                            addCandidate(siblings, e, f);
                        }
                    }
                    const step = down ? prev[j] : next[j];
                    const gap = down ? step : j;
                    if (gap < 0 || !joined[gap]) {
                        if (!hit) break;
                        joined[boundary] = 1;
                        boundary = gap;
                        hit = false;
                    }
                    j = step;
                }
            }
        }
    }
    return group(siblings);
}
function endpointFan(edges) {
    if (edges.length < bundleSize || !edges.some((e)=>!e.trim && e.circle)) return;
    const same = (p, q)=>p.x === q.x && p.y === q.y;
    const sample = [
        edges[0],
        edges[edges.length >> 1],
        edges.at(-1)
    ];
    const tips = sample.flatMap((e)=>e.trim ? [] : [
            e.a,
            e.b
        ]);
    const origin = tips.find((p)=>sample.filter((e)=>!e.trim && (same(p, e.a) || same(p, e.b))).length >= 2);
    if (!origin) return;
    const cross = (a, b)=>a.u * b.v - a.v * b.u;
    const rays = [];
    let misses = 0;
    for (const e of edges){
        const forward = same(origin, e.a);
        if (e.trim || !forward && !same(origin, e.b)) {
            if (++misses > 16) return;
            continue;
        }
        const x = forward ? e.dx : -e.dx, y = forward ? e.dy : -e.dy;
        const m = forward ? e.m : -e.m, n = e.n, a = n * n - m * m, b = 2n * m * n;
        rays.push({
            e,
            x,
            y,
            w: x * x + y * y,
            u: a * x + b * y,
            v: a * y - b * x,
            pos: 0
        });
    }
    if (rays.length < bundleSize || !rays.some((r)=>r.e.circle)) return;
    let lo = rays[0], hi = lo;
    for (const r of rays){
        if (cross(lo, r) < 0n) lo = r;
        if (cross(hi, r) > 0n) hi = r;
    }
    const dx = lo === hi ? lo.u : hi.v - lo.v, dy = lo === hi ? lo.v : lo.u - hi.u;
    const start = (r)=>dx * r.x + dy * r.y;
    if (rays.some((r)=>dx * r.u + dy * r.v <= 0n)) return;
    const side = (a, b)=>b.u * (a.y * b.w - b.y * a.w) - b.v * (a.x * b.w - b.x * a.w);
    const order = (a, b)=>sign(start(a) * b.w - start(b) * a.w);
    rays.sort((a, b)=>sign(cross(b, a)) || sign(side(a, b)));
    rays.forEach((r, i)=>{
        r.pos = i;
    });
    const events = rays.slice().sort((a, b)=>order(b, a));
    const members = new Set(rays.map((r)=>r.e));
    const before = new Int32Array(rays.length), after = new Int32Array(rays.length);
    function conflict() {
        let prev = -1;
        for (const r of rays)if (members.has(r.e)) {
            before[r.pos] = prev;
            if (prev >= 0) after[prev] = r.pos;
            prev = r.pos;
        }
        after[prev] = -1;
        function separates(a, b, direction) {
            const h = sign(side(a, b));
            return h === direction || !h && !order(a, b) && cross(a, b) !== 0n;
        }
        for (const a of events)if (members.has(a.e)) {
            const l = before[a.pos], h = after[a.pos];
            if (l >= 0 && !separates(a, rays[l], 1)) return a.e;
            if (h >= 0 && !separates(a, rays[h], -1)) return a.e;
            if (l >= 0) after[l] = h;
            if (h >= 0) before[h] = l;
        }
    }
    for(;;){
        const hit = conflict();
        if (!hit) break;
        if (++misses > 16 || members.size <= bundleSize) return;
        members.delete(hit);
    }
    const rest = edges.filter((e)=>!members.has(e));
    return {
        members,
        siblings: new Map(),
        cuts: [],
        required: 0,
        other: rest.length ? tree(rest) : undefined
    };
}
function orderedTrimSupports(edges) {
    if (edges.length < bundleSize || edges.some((e)=>!e.trim || !e.disk)) return;
    const rows = edges.map((e)=>({
            e,
            x: (e.a.x + e.b.x) / 2n,
            y: e.a.y,
            r: abs(e.dx) / 2n
        }));
    let left = 0n, right = 0n, low = 0n, high = 0n;
    for (const [i, { e, x, y }] of rows.entries()){
        const a = e.box.left - x * trimUnit, b = e.box.right - x * trimUnit;
        const c = e.box.low - y * trimUnit, d = e.box.high - y * trimUnit;
        left = i ? min(left, a) : a;
        right = i ? max(right, b) : b;
        low = i ? min(low, c) : c;
        high = i ? max(high, d) : d;
    }
    rows.sort((a, b)=>sign(a.x - b.x) || sign(a.y - b.y) || sign(a.r - b.r));
    let forward = true, backward = true;
    for(let i = 1; i < rows.length; i++){
        const a = rows[i - 1], b = rows[i], u = b.x - a.x, v = b.y - a.y;
        const delta = (b.r - a.r) * (b.r + a.r) * trimUnit;
        if (!u && !v && !delta && a.e.trim.owner !== b.e.trim.owner) return;
        const x0 = u * left, x1 = u * right, y0 = v * low, y1 = v * high;
        if (delta + 2n * (min(x0, x1) + min(y0, y1)) < 0n) forward = false;
        if (delta + 2n * (max(x0, x1) + max(y0, y1)) > 0n) backward = false;
        if (!forward && !backward) return;
    }
    return {
        members: new Set(edges),
        siblings: new Map(),
        cuts: [],
        required: 0,
        other: undefined
    };
}
function networkBlocks(edges, bridges) {
    function split(block, axis) {
        if (block.length < bundleSize) return [];
        if (block.length < 2 * bundleSize) return [
            block
        ];
        const sorted = block.map((source)=>axis === 'x' ? {
                source,
                lo: source.box.left,
                hi: source.box.right
            } : axis === 'y' ? {
                source,
                lo: source.box.low,
                hi: source.box.high
            } : projectedRange(source, axis));
        sorted.sort((a, b)=>sign(a.lo - b.lo));
        const parts = [];
        const ends = sorted.map((_, i)=>i).sort((a, b)=>sign(sorted[a].hi - sorted[b].hi));
        let first = 0, cursor = 0, finished = 0;
        for(let i = 1; i < sorted.length; i++){
            const next = sorted[i].lo;
            while(cursor < ends.length){
                const j = ends[cursor];
                if (sorted[j].hi >= next) break;
                if (j >= first) finished++;
                cursor++;
            }
            const crossing = i - first - finished;
            if (!crossing && typeof axis === 'string') {
                if (finished >= bundleSize) parts.push(sorted.slice(first, i).map((row)=>row.source));
            } else {
                const smaller = Math.min(finished, sorted.length - i);
                if (smaller < bundleSize || 8 * crossing > smaller) continue;
                const left = [];
                for(let j = first; j < i; j++){
                    const { source, hi } = sorted[j];
                    if (hi < next) left.push(source);
                    else bridges.push(source);
                }
                parts.push(left);
            }
            first = i;
            finished = 0;
        }
        if (!first) return [
            block
        ];
        if (sorted.length - first >= bundleSize) parts.push(sorted.slice(first).map((row)=>row.source));
        return parts;
    }
    const ordered = [], blocks = [];
    function classify(block, allowProjection) {
        const separate = orderedTrimSupports(block) ?? endpointFan(block);
        if (separate) {
            ordered.push(separate);
            return;
        }
        const mixed = parallelArcs(block);
        if (mixed && (!mixed.required || !allowProjection)) {
            ordered.push(mixed);
            return;
        }
        const bundle = lineBundle(block);
        if (bundle) {
            const order = !mixed && (obliqueStrips(block) ?? orderedLines(block, bundle.lines, bundle.x));
            if (order) {
                ordered.push(order);
                return;
            }
            const normal = allowProjection && bundleNormal(bundle.lines, bundle.x);
            if (normal) {
                const parts = split(block, normal);
                if (parts.length > 1) {
                    for (const part of parts)classify(part, false);
                    return;
                }
            }
        }
        if (mixed) ordered.push(mixed);
        else blocks.push(block);
    }
    for (const slab of split(edges, 'x'))for (const block of split(slab, 'y'))classify(block, true);
    return {
        blocks,
        ordered
    };
}
function tip(e, p) {
    return e.trim ? !cmp(e.trim.start, p) || !cmp(e.trim.end, p) : endpoint(e, p);
}
function active(e, p) {
    if (!covers(e, p)) return false;
    if (!e.trim) return true;
    const { start, end, index, owner } = e.trim;
    if (owner.occupied) return compare(X(index ? end : start), X(p)) <= 0 && compare(X(p), X(index ? start : end)) <= 0;
    const left = owner.order(index ? end : start, p);
    const right = owner.order(p, index ? start : end);
    return left <= 0 && right <= 0;
}
function checkReservations(edges, planned, after) {
    if (planned.size !== edges.length) reject('incomplete reservation sources', 'validation_failed');
    let deficit = false;
    for (const e of edges){
        const blocks = planned.get(e);
        if (!blocks) reject('incomplete reservation sources', 'validation_failed');
        const actual = e.cuts.length === 2 ? e.cuts.slice().sort(auditCmp) : e.cuts;
        let i = 0, previous;
        for (const block of blocks)for (const p of block){
            if (previous && auditCmp(previous, p) >= 0) reject('unordered reserved cuts', 'validation_failed');
            previous = p;
            if (after) while(i < actual.length && auditCmp(actual[i], p) < 0)i++;
            const order = i < actual.length ? auditCmp(actual[i], p) : 1;
            if (order === 0) i++;
            else if (after || order < 0) reject('incomplete reserved cuts', 'validation_failed');
            else deficit = true;
        }
        if (!after && i !== actual.length) reject('incomplete reserved cuts', 'validation_failed');
    }
    if (!after && !deficit) reject('unconfirmed reservation deficit', 'validation_failed');
}
function completePartition(edges, emit) {
    const rows = edges.map((e, id)=>({
            ...bounds(e),
            size: 1,
            id
        }));
    if (rows.length < 2) return;
    const root = buildAuditTree(rows.slice());
    function visit(a, b) {
        if (a.left > b.right || b.left > a.right || a.low > b.high || b.low > a.high) return;
        if ('children' in b) {
            visit(a, b.children[0]);
            visit(a, b.children[1]);
        } else if (a.id > b.id) emit(edges[a.id], edges[b.id]);
    }
    for (const row of rows)visit(row, root);
}
function partition(edges, index, exponent, run, simple, open = false, copies, spanLimit = arrangementSpanLimit, recount, complete = false, attempt) {
    const ends = (e)=>e.trim ? [
            e.trim.start,
            e.trim.end
        ] : [
            at(e.a),
            at(e.b)
        ];
    let spans = edges.reduce((n, e)=>n + e.cuts.length - 1, 0), pairs = 0;
    if (spans > spanLimit) reject('subdivision budget', 'unsupported_geometry');
    function compact() {
        spans = edges.length;
        for (const e of edges){
            if (e.cuts.length <= 2) continue;
            const sorted = e.cuts.sort(cmp);
            e.cuts = sorted.filter((p, i)=>!i || cmp(p, sorted[i - 1]) !== 0);
            spans += e.cuts.length - 2;
        }
        if (spans > spanLimit) reject('subdivision budget', 'unsupported_geometry');
    }
    let plan;
    const bridges = [];
    const { blocks, ordered } = complete ? {
        blocks: [],
        ordered: []
    } : open && !simple ? networkBlocks(edges, bridges) : {
        blocks: simple ? [] : [
            edges
        ],
        ordered: []
    };
    const hubs = [
        ...blocks.map((block)=>lineJunction(block, open) ?? circleJunction(block, active, tip) ?? (open ? obliqueStrips(block) : undefined) ?? separatedSupports(block) ?? (open ? monotoneBundle(block) : undefined)).filter((h)=>h !== undefined),
        ...ordered
    ];
    const local = new Map();
    const bridgeIndex = bridges.length && hubs.length ? tree(bridges) : undefined;
    if (hubs.length > 1) for (const hub of hubs)for (const e of hub.members)local.set(e, hub);
    const batch = [];
    function consume() {
        const rows = [], circles = [], ids = new Map();
        for (const pair of batch)for (const edge of pair){
            if (!ids.has(edge)) ids.set(edge, (edge.disk ? circles : rows).push(edge.raw) - 1);
        }
        const id = (e)=>ids.get(e) + (e.disk ? rows.length : 0);
        const indices = batch.map(([e, f])=>[
                id(e),
                id(f)
            ]);
        function collect(pairs) {
            let data;
            try {
                data = run(circles.length ? {
                    edges: rows,
                    circles,
                    pairs
                } : {
                    edges: rows,
                    pairs
                });
            } catch (err) {
                const d = err instanceof KJValidationError ? err.details : null;
                if (!d || typeof d !== 'object' || !('code' in d) || d.code !== 'unsupported_geometry' || pairs.length < 2) throw err;
                const half = pairs.length >>> 1;
                return collect(pairs.slice(0, half)).concat(collect(pairs.slice(half)));
            }
            if (!Array.isArray(data) || data.length !== pairs.length) reject('native event batch', 'validation_failed');
            return data;
        }
        const data = collect(indices);
        for (const [i, [e, f]] of batch.entries()){
            const same = simple && e.ring === f.ring;
            const roots = decodeEvents(e, f, data[i], exponent);
            if (same && !roots && overlaps(e, f)) reject('overlapping edges');
            const contacts = roots ?? [
                ...ends(e),
                ...ends(f)
            ];
            for (const p of contacts){
                const onFirst = active(e, p), onSecond = active(f, p);
                if (!onFirst || !onSecond) continue;
                if (same) {
                    if (!endpoint(e, p) || !endpoint(f, p)) reject('self-intersection');
                } else {
                    const onE = tip(e, p), onF = tip(f, p);
                    if (onE && onF) continue;
                    if (!plan && !open && !copies?.size && !hubs.length && (onE && cmp(p, at(e.a)) || onF && cmp(p, at(f.a)))) continue;
                    spans += onE || onF ? 1 : 2;
                    if (!onE) e.cuts.push(p);
                    if (!onF) f.cuts.push(p);
                    if (spans > spanLimit + 8192) compact();
                }
            }
        }
        batch.length = 0;
    }
    if (hubs.length) {
        if (spans + hubs.reduce((n, h)=>n + h.required, 0) > spanLimit) reject('subdivision budget', 'unsupported_geometry');
        for (const hub of hubs)for(let i = 0; i < hub.cuts.length; i += 2){
            batch.push([
                hub.cuts[i],
                hub.cuts[i + 1]
            ]);
            if (batch.length === 256) consume();
        }
        if (batch.length) consume();
        compact();
    }
    const lastTangent = new Map();
    const lastCrossing = new Map();
    if (complete) {
        completePartition(edges, (e, f)=>{
            batch.push([
                e,
                f
            ]);
            if (batch.length === 256) consume();
        });
    } else for (const e of edges){
        const hub = hubs.length > 1 ? local.get(e) : hubs[0];
        const member = hub?.members.has(e) ? hub : undefined;
        const search = member ? member.other : index;
        const near = [];
        if (search) candidates(search, e, near);
        if (member && bridgeIndex) candidates(bridgeIndex, e, near);
        const group = member?.siblings?.get(e);
        if (group) for (const f of group)near.push(f);
        for (const f of near){
            if (f.ring > e.ring || e.ring === f.ring && f.index >= e.index) continue;
            if (!needsEvents(e, f, lastTangent, simple && e.ring === f.ring ? null : lastCrossing)) continue;
            if (plan && !plan.needsCut(e, f)) continue;
            pairs++;
            batch.push([
                e,
                f
            ]);
            if (batch.length === 256) {
                consume();
                if (!plan && pairs >= 8192 && !(pairs & pairs - 1)) compact();
                if (!plan && pairs >= spans + 4096) {
                    compact();
                    plan = cutPlanner(edges, spans, simple, ends, active, spanLimit);
                }
            }
        }
    }
    if (batch.length) consume();
    if (complete || plan || spans > Math.min(16384, spanLimit) || copies?.size || recount) compact();
    const missing = plan?.verify();
    if (missing) {
        if (!attempt || complete || !open || simple) reject('incomplete reserved cuts', 'validation_failed');
        checkReservations(edges, missing, false);
        attempt.reserved = missing;
        attempt.uses = spans;
        if (copies) for (const [source, list] of copies)attempt.uses += (source.cuts.length - 1) * list.length;
        const failure = new KJValidationError('Algebraic Boolean refused: incomplete reserved cuts', {
            status: 'refused',
            code: 'validation_failed',
            reason: 'incomplete reserved cuts'
        });
        attempt.failure = failure;
        throw failure;
    }
    if (copies?.size) {
        let expanded = spans;
        for (const [source, list] of copies){
            expanded += (source.cuts.length - 1) * list.length;
            if (expanded > spanLimit) reject('subdivision budget', 'unsupported_geometry');
        }
    }
    recount?.();
    const ids = new Map();
    const points = [];
    let previous, next = -1;
    for (const p of edges.flatMap((e)=>e.cuts).sort(cmp)){
        if (!previous || cmp(previous, p)) {
            next++;
            points.push(p);
        }
        ids.set(p, next);
        previous = p;
    }
    function* subdivide() {
        for (const source of edges){
            const cuts = source.cuts.map((p)=>({
                    id: ids.get(p),
                    t: parameter(source, p)
                }));
            source.cuts.length = 0;
            cuts.sort((a, b)=>compare(a.t, b.t));
            const lo = source.trim ? parameter(source, source.trim.start) : zero;
            const hi = source.trim ? parameter(source, source.trim.end) : one;
            if (compare(cuts[0].t, lo) || compare(cuts.at(-1).t, hi)) reject('cut outside edge', 'validation_failed');
            for(let i = 1; i < cuts.length; i++){
                const l = cuts[i - 1], h = cuts[i];
                if (l.id === h.id) continue;
                if (!compare(l.t, h.t)) reject('inconsistent cut order', 'validation_failed');
                yield {
                    source,
                    a: l.id,
                    b: h.id,
                    lo: l.t,
                    hi: h.t,
                    reverse: false
                };
            }
        }
    }
    return {
        atoms: subdivide(),
        points,
        capacity: spans
    };
}
function chordKey(s) {
    const c = s.source.circle;
    if (!c) return 'line';
    const gcd = (a, b)=>{
        while(b)[a, b] = [
            b,
            a % b
        ];
        return a;
    };
    const d = gcd(gcd(c.w, abs(c.x)), abs(c.y));
    return [
        sign(s.source.m) * (s.a < s.b ? 1 : -1),
        c.x / d,
        c.y / d,
        c.w / d
    ].join(',');
}
function span(s, points) {
    return {
        ...s,
        lo: parameter(s.source, points[s.a]),
        hi: parameter(s.source, points[s.b])
    };
}
function incidence(vertices, capacity) {
    const head = new Int32Array(vertices).fill(-1);
    const next = new Int32Array(2 * capacity), origin = new Int32Array(2 * capacity);
    const insert = (d, v)=>{
        origin[d] = v;
        next[d] = head[v];
        head[v] = d;
    };
    return {
        head,
        next,
        origin,
        insert
    };
}
function select(atoms, index, program, points, capacity, copies) {
    const { head, next, origin, insert } = incidence(points.length, capacity);
    const sources = [];
    let expanded = 0;
    for (const s of atoms){
        expanded += 1 + (copies.get(s.source)?.length ?? 0);
        if (expanded > arrangementSpanLimit) reject('subdivision budget', 'unsupported_geometry');
        const d = 2 * sources.length;
        if (d >= origin.length) reject('invalid span capacity', 'validation_failed');
        insert(d, s.a);
        insert(d + 1, s.b);
        sources.push(s.source);
    }
    const size = sources.length, count = program.count;
    const right = new Int32Array(size * count);
    const labels = new Uint8Array(size);
    const queued = new Uint8Array(points.length);
    const queue = [];
    const schedule = (d)=>{
        const v = origin[d];
        if (!queued[v]) {
            queued[v] = 1;
            queue.push(d);
        }
    };
    function interval(i) {
        return {
            source: sources[i],
            a: origin[2 * i],
            b: origin[2 * i + 1],
            reverse: labels[i] === 3
        };
    }
    function record(i, w) {
        const base = i * count;
        if (!labels[i]) right.set(w, base);
        else for(let j = 0; j < count; j++){
            if (right[base + j] !== w[j]) reject('inconsistent winding transport', 'validation_failed');
        }
    }
    for(let seed = 0; seed < size; seed++){
        if (labels[seed]) continue;
        const initial = sides(span(interval(seed), points), index, program);
        record(seed, initial.right);
        schedule(2 * seed);
        while(queue.length){
            const start = queue.pop(), v = origin[start], p = points[v];
            const star = [];
            for(let d = head[v]; d >= 0; d = next[d]){
                star.push(germ(d, !!(d & 1), sources[d >> 1], p, false));
            }
            star.sort((a, b)=>polar(a, b) || a.id - b.id);
            const groups = [];
            let first = -1;
            for(let k = 0; k < star.length; k++){
                if (k && !polar(star[k - 1], star[k])) {
                    if (origin[star[k - 1].id ^ 1] !== origin[star[k].id ^ 1]) reject('inconsistent coincident endpoints', 'validation_failed');
                    continue;
                }
                if (star[k].id === start) first = groups.length;
                groups.push(k);
            }
            if (first < 0) reject('missing winding seed', 'validation_failed');
            const base = (start >> 1) * count;
            const winding = Array.from(right.subarray(base, base + count));
            const step = start & 1 ? -1 : 1;
            let filled = program.filled(winding);
            for(let j = 0; j < groups.length; j++){
                const group = (first + step * j + groups.length) % groups.length;
                const begin = groups[group], end = groups[group + 1] ?? star.length;
                const d = star[begin].id, i = d >> 1;
                const beforeIsRight = ((d ^ start) & 1) === 0;
                if (beforeIsRight) record(i, winding);
                for(let k = begin; k < end; k++){
                    const ray = star[k], id = ray.id >> 1, curve = sources[id];
                    const delta = ray.incoming ? -step : step;
                    winding[program.owners[curve.ring]] += delta;
                    const repeated = copies.get(curve);
                    if (repeated) for (const copy of repeated)winding[program.owners[copy.curve.ring]] += copy.flipped ? -delta : delta;
                    if (k !== begin) {
                        if (labels[id] && labels[id] !== 4) reject('inconsistent coincident owner', 'validation_failed');
                        labels[id] = 4;
                    }
                }
                if (!beforeIsRight) record(i, winding);
                if (i === seed && !j && start === 2 * seed && winding.some((n, k)=>n !== initial.left[k])) reject('winding seed disagreement', 'validation_failed');
                const after = program.filled(winding);
                const label = filled === after ? 1 : (beforeIsRight ? filled : after) ? 3 : 2;
                if (labels[i] && labels[i] !== label) reject('inconsistent incident sides', 'validation_failed');
                labels[i] = label;
                filled = after;
                schedule(d ^ 1);
            }
            if (winding.some((n, k)=>n !== right[base + k])) reject('unbalanced winding star', 'validation_failed');
        }
    }
    const result = [];
    for(let i = 0; i < size; i++)if (labels[i] === 2 || labels[i] === 3) result.push(interval(i));
    return result;
}
function germ(id, incoming, source, p, reverse) {
    const c = source.circle, orientation = incoming === reverse ? 1n : -1n;
    const k = orientation * BigInt(sign(source.m));
    const x = c ? k * (c.y * p.w - c.w * p.y) : orientation * source.dx;
    const y = c ? k * (c.w * p.x - c.x * p.w) : orientation * source.dy;
    const u = c ? -k * c.w * p.v : 0n, v = c ? k * c.w * p.u : 0n;
    const sy = radical(y, v, p.r);
    const half = sy < 0 || !sy && radical(x, u, p.r) < 0 ? 1 : 0;
    return {
        id,
        incoming,
        x,
        y,
        u,
        v,
        r: p.r,
        half,
        curvature: c ? k * c.w * c.w : 0n,
        den: c?.rr ?? 1n
    };
}
function polar(a, b) {
    return a.half - b.half || -radical(a.x * b.y - a.y * b.x + (a.u * b.v - a.v * b.u) * a.r, a.x * b.v + a.u * b.y - a.y * b.u - a.v * b.x, a.r) || sign(a.curvature * b.den - b.curvature * a.den);
}
function trace(edges, points, boundary) {
    const links = incidence(points.length, edges.length);
    for (const [id, e] of edges.entries()){
        links.insert(2 * id, e.from);
        links.insert(2 * id + 1, e.to);
    }
    const next = new Int32Array(edges.length).fill(-1);
    for(let v = 0; v < points.length; v++){
        const star = [];
        for(let d = links.head[v]; d >= 0; d = links.next[d]){
            const id = d >> 1;
            star.push(germ(id, !!(d & 1), boundary[id].source, points[v], edges[id].reverse));
        }
        star.sort(polar);
        for (const [i, g] of star.entries()){
            const prev = star[(i + star.length - 1) % star.length];
            if (prev.incoming === g.incoming || !polar(g, prev)) reject('unbalanced junction', 'validation_failed');
            if (g.incoming) next[g.id] = prev.id;
        }
    }
    return simpleLoops(edges, next);
}
function simpleLoops(edges, next) {
    const seen = new Uint8Array(edges.length), loops = [];
    for(let i = 0; i < edges.length; i++){
        if (seen[i]) continue;
        const stack = [], nodes = new Map();
        let j = i;
        do {
            const e = edges[j];
            if (j < 0 || seen[j]) reject('unbalanced junction', 'validation_failed');
            seen[j] = 1;
            nodes.set(e.from, stack.length);
            stack.push(j);
            const at = nodes.get(e.to);
            if (at !== undefined) {
                const loop = stack.splice(at);
                for (const k of loop)nodes.delete(edges[k].from);
                loops.push(loop);
            }
            j = next[j];
        }while (j !== i)
        if (stack.length) reject('open walk', 'validation_failed');
    }
    return loops;
}
function encode(p) {
    return {
        x: String(p.x),
        y: String(p.y),
        u: String(p.u),
        v: String(p.v),
        r: String(p.r),
        w: String(p.w)
    };
}
async function arrange(contours, options, simple, program) {
    const { inputs, exponent } = sources(contours, simple);
    const all = inputs.flat();
    const run = await eventRunner(options);
    if (!all.length) return {
        sources: contours,
        exponent,
        points: [],
        edges: [],
        loops: [],
        holes: []
    };
    const index = tree(all);
    const { unique, copies } = simple ? {
        unique: all,
        copies: new Map()
    } : uniqueSources(all);
    const candidates = copies.size ? tree(unique) : index;
    const { atoms, points, capacity } = partition(unique, candidates, exponent, run, simple, false, copies);
    const boundary = select(atoms, index, program, points, capacity, copies);
    const ids = new Map(), used = [];
    const indexOf = (i)=>{
        if (!ids.has(i)) {
            ids.set(i, used.length);
            used.push(points[i]);
        }
        return ids.get(i);
    };
    const edges = boundary.map(({ a, b, source: { ring, index }, reverse })=>({
            from: indexOf(reverse ? b : a),
            to: indexOf(reverse ? a : b),
            ring,
            index,
            reverse
        }));
    const loops = trace(edges, used, boundary);
    const holes = loops.map((loop)=>clockwise(loop.map((i)=>span(boundary[i], points)), loop.map((i)=>used[edges[i].from])));
    return {
        sources: contours,
        exponent,
        points: used.map(encode),
        edges,
        loops,
        holes
    };
}
function compile(operands, steps) {
    const count = operands.length;
    const owners = operands.flatMap(({ contours }, i)=>contours.map(()=>i));
    const values = new Array(count + steps.length);
    function filled(winding) {
        for(let i = 0; i < count; i++){
            const n = winding[i];
            values[i] = operands[i].fillRule === 'nonzero' ? n !== 0 : (n & 1) !== 0;
        }
        let end = count;
        for (const { operation, left, right } of steps){
            const l = values[left], r = values[right];
            values[end++] = booleanValue(operation, l, r);
        }
        return values[end - 1];
    }
    return {
        owners,
        count,
        filled
    };
}
function booleanValue(operation, l, r) {
    return operation === 'union' ? l || r : operation === 'intersection' ? l && r : operation === 'difference' ? l && !r : l !== r;
}
function pair(operation) {
    return [
        {
            operation,
            left: 0,
            right: 1
        }
    ];
}
export async function constructBoundary(request, options) {
    const { operation, contours } = request;
    if (operation === 'offset') return reject('offset', 'unsupported_geometry');
    const inputs = contours.map((c)=>({
            fillRule: 'evenodd',
            contours: [
                c
            ]
        }));
    const graph = await arrange(contours, options, true, compile(inputs, pair(operation)));
    return deepFreeze({
        schema: 'kjdraw.algebraic-boundary.v1',
        operation,
        ...graph
    });
}
async function evaluate(inputs, steps, options) {
    const operands = inputs.map((o)=>({
            fillRule: o.fillRule,
            count: o.contours.length
        }));
    const graph = await arrange(inputs.flatMap((o)=>o.contours), options, false, compile(inputs, steps));
    return {
        operands,
        ...graph
    };
}
export async function constructRegion(request, options) {
    const { operation, operands } = request;
    const graph = await evaluate(operands, pair(operation), options);
    return deepFreeze({
        schema: 'kjdraw.algebraic-region.v1',
        operation,
        ...graph
    });
}
export async function constructSequence(request, options) {
    const { operands, steps } = request;
    const graph = await evaluate(operands, steps, options);
    return deepFreeze({
        schema: 'kjdraw.algebraic-sequence.v1',
        steps,
        ...graph
    });
}
function networkWalks(atoms, points) {
    const links = incidence(points.length, atoms.length);
    for (const [i, { a, b }] of atoms.entries()){
        links.insert(2 * i, a);
        links.insert(2 * i + 1, b);
    }
    const next = new Int32Array(atoms.length * 2);
    for(let v = 0; v < points.length; v++){
        const star = [];
        for(let d = links.head[v]; d >= 0; d = links.next[d])star.push(germ(d, false, atoms[d >> 1].source, points[v], !!(d & 1)));
        star.sort(polar);
        for (const [i, g] of star.entries()){
            const prev = star[(i + star.length - 1) % star.length];
            if (star.length > 1 && !polar(g, prev)) reject('duplicate outgoing tangent', 'validation_failed');
            next[g.id ^ 1] = prev.id;
        }
    }
    const walks = [], owner = new Int32Array(next.length).fill(-1);
    for(let i = 0; i < 2 * atoms.length; i++){
        if (owner[i] !== -1) continue;
        const walk = [];
        let j = i;
        while(owner[j] === -1){
            owner[j] = walks.length;
            walk.push(j);
            j = next[j];
        }
        if (j !== i) reject('broken network orbit', 'validation_failed');
        walks.push(walk.length < 16 ? walk.slice() : walk);
    }
    return {
        walks,
        owner
    };
}
function components(count) {
    const parent = Array.from({
        length: count
    }, (_, i)=>i);
    const find = (i)=>{
        while(i !== parent[i]){
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        return i;
    };
    return {
        find,
        join: (a, b)=>{
            parent[find(a)] = find(b);
        }
    };
}
function networkFaces(atoms, points, walks, owner) {
    const nodes = components(points.length);
    for (const { a, b } of atoms)nodes.join(a, b);
    const outer = new Map();
    const floating = walks.length, faces = components(floating + 1);
    const roots = atoms.map((s)=>nodes.find(s.a)), pending = new Set(roots);
    const count = pending.size;
    let work = 0;
    function scan(turn) {
        const coord = turn ? Y : X;
        const xs = points.map(coord);
        const curves = new Map(), endsAt = new Map();
        function locate(begin, t) {
            const source = atoms[begin].source, end = endsAt.get(begin);
            let lo = begin, hi = end;
            while(lo < hi){
                const mid = lo + hi >>> 1;
                if (compare(parameter(source, points[atoms[mid].b]), t) <= 0) lo = mid + 1;
                else hi = mid;
            }
            return lo < end && compare(parameter(source, points[atoms[lo].a]), t) < 0 ? lo : -1;
        }
        const rightmost = new Map(), leftmost = new Map();
        const intervals = [];
        for(let begin = 0; begin < atoms.length;){
            const source = atoms[begin].source;
            let end = begin + 1;
            while(end < atoms.length && atoms[end].source === source)end++;
            endsAt.set(begin, end);
            const rotate = ({ x, y })=>({
                    x: y,
                    y: -x
                });
            const curve = turn ? piece(rotate(source.a), rotate(source.b), source.ring, source.m, source.n) : source;
            curves.set(begin, curve);
            const c = curve.circle, extrema = [];
            if (c) for (const k of [
                -1n,
                1n
            ]){
                const p = {
                    x: c.x,
                    y: c.y,
                    u: k,
                    v: 0n,
                    r: c.rr,
                    w: c.w
                };
                xs.push(X(p));
                if (!covers(curve, p)) continue;
                const id = locate(begin, parameter(curve, p));
                if (id >= 0) extrema.push({
                    id,
                    x: X(p)
                });
            }
            let minX = coord(points[atoms[begin].a]), maxX = minX;
            for(let i = begin; i < end; i++){
                const s = atoms[i];
                const a = coord(points[s.a]), b = coord(points[s.b]);
                let low = compare(a, b) < 0 ? a : b;
                let high = low === a ? b : a;
                for (const { id, x } of extrema)if (i === id) {
                    if (compare(x, low) < 0) low = x;
                    if (compare(x, high) > 0) high = x;
                }
                if (compare(low, minX) < 0) minX = low;
                if (compare(high, maxX) > 0) maxX = high;
                const root = roots[i];
                if (pending.has(root) && compare(low, high) < 0) {
                    const left = leftmost.get(root);
                    if (!left || compare(low, left) < 0) leftmost.set(root, low);
                    const right = rightmost.get(root);
                    if (!right || compare(high, right) > 0) rightmost.set(root, high);
                }
            }
            if (compare(minX, maxX) < 0) intervals.push({
                lo: minX,
                hi: maxX,
                id: begin
            });
            begin = end;
        }
        if (!rightmost.size) return;
        xs.sort(compare);
        for(let i = 1; i < xs.length; i++)if (auditCompare(xs[i - 1], xs[i]) > 0) reject('unordered section events', 'validation_failed');
        function crossingsAt(begin, q, out) {
            const e = curves.get(begin), hits = [];
            slice(e, q.x, q.d, hits);
            for (const h of hits){
                const t = parameter(e, {
                    x: q.x * (h.w / q.d),
                    y: h.a,
                    u: 0n,
                    v: h.b,
                    r: h.r,
                    w: h.w
                });
                const i = locate(begin, t);
                if (i < 0) continue;
                const above = 2 * i + (h.delta > 0 ? 0 : 1);
                out.push({
                    hit: h,
                    below: owner[above ^ 1],
                    above: owner[above],
                    root: roots[i],
                    begin
                });
            }
        }
        function indexed() {
            const queries = [], byRoot = new Map();
            let last;
            for (const [root, left] of [
                ...leftmost
            ].sort((a, b)=>compare(a[1], b[1]))){
                if (!pending.has(root)) continue;
                let q = queries.at(-1)?.q;
                if (!last || auditCompare(last, left)) {
                    let lo = 0, hi = xs.length;
                    while(lo < hi){
                        const mid = lo + hi >>> 1;
                        if (compare(xs[mid], left) <= 0) lo = mid + 1;
                        else hi = mid;
                    }
                    if (lo === xs.length) reject('missing left slab', 'validation_failed');
                    if (!lo || auditCompare(xs[lo - 1], left)) reject('nonadjacent left slab', 'validation_failed');
                    q = auditBetween(left, xs[lo]);
                    if (!q) reject('network section isolation budget', 'precision_exhausted');
                    last = left;
                }
                const item = {
                    root,
                    q: q
                };
                queries.push(item);
                byRoot.set(root, item);
            }
            if (!queries.length) return;
            function rank(x) {
                let lo = 0, hi = queries.length;
                while(lo < hi){
                    const mid = lo + hi >>> 1, q = queries[mid].q;
                    if (compare({
                        a: q.x,
                        b: 0n,
                        r: 0n,
                        w: q.d
                    }, x) < 0) lo = mid + 1;
                    else hi = mid;
                }
                return lo;
            }
            const ranges = [];
            for (const { id: begin, lo, hi } of intervals){
                const end = endsAt.get(begin), c = curves.get(begin).circle;
                const l = rank(lo), r = rank(hi);
                if (l === r) continue;
                const events = [
                    l,
                    r
                ];
                const add = (x)=>{
                    const k = rank(x);
                    if (l < k && k < r) events.push(k);
                };
                if (c) for (const u of [
                    -1n,
                    1n
                ])add({
                    a: c.x,
                    b: u,
                    r: c.rr,
                    w: c.w
                });
                let previous;
                for(let i = begin; i < end; i++){
                    const s = atoms[i];
                    add(coord(points[s.a]));
                    add(coord(points[s.b]));
                    const query = byRoot.get(roots[i]);
                    if (query && query !== previous) {
                        const local = [];
                        crossingsAt(begin, query.q, local);
                        for (const h of local)if (h.root === query.root && (!query.bottom || compare(h.hit, query.bottom.hit) < 0)) query.bottom = h;
                        previous = query;
                    }
                }
                events.sort((a, b)=>a - b);
                for(let i = 1; i < events.length; i++)if (events[i - 1] !== events[i]) ranges.push({
                    begin,
                    l: events[i - 1],
                    r: events[i]
                });
            }
            for (const query of queries)if (!query.bottom) reject('uncovered left slab', 'validation_failed');
            function search(l, r, rows) {
                const mid = l + r >>> 1, left = [], right = [], list = [];
                const sample = queries[l].q;
                for (const row of rows){
                    if (row.l <= l && row.r >= r) crossingsAt(row.begin, sample, list);
                    else {
                        if (row.l < mid) left.push(row);
                        if (row.r > mid) right.push(row);
                    }
                }
                list.sort((a, b)=>compare(a.hit, b.hit));
                for(let i = 1; i < list.length; i++)if (!compare(list[i - 1].hit, list[i].hit)) reject('unsplit section contact', 'validation_failed');
                for(let j = l; list.length && j < r; j++){
                    const item = queries[j], q = item.q;
                    let low = 0, high = list.length;
                    while(low < high){
                        const k = low + high >>> 1, row = list[k];
                        let hit = row.hit;
                        if (sample !== q) {
                            const hits = [];
                            slice(curves.get(row.begin), q.x, q.d, hits);
                            hit = hits.find((h)=>h.delta === row.hit.delta);
                            if (!hit) reject('missing section branch', 'validation_failed');
                        }
                        const order = compare(hit, item.bottom.hit);
                        if (order < 0) {
                            if (!item.below || compare(item.below.hit, hit) < 0) item.below = {
                                hit,
                                walk: row.above
                            };
                            low = k + 1;
                        } else {
                            if (!order && (row.begin !== item.bottom.begin || row.hit.delta !== item.bottom.hit.delta)) reject('unsplit network contact', 'validation_failed');
                            high = k;
                        }
                    }
                }
                if (left.length) search(l, mid, left);
                if (right.length) search(mid, r, right);
            }
            search(0, queries.length, ranges);
            for (const { root, bottom, below } of queries){
                pending.delete(root);
                outer.set(root, bottom.below);
                faces.join(bottom.below, below?.walk ?? floating);
            }
        }
        const starts = intervals.slice().sort((a, b)=>compare(a.lo, b.lo));
        const ends = intervals.sort((a, b)=>compare(a.hi, b.hi));
        const active = new Set();
        let start = 0, end = 0;
        for (const [root, right] of [
            ...rightmost
        ].sort((a, b)=>compare(a[1], b[1]))){
            if (!pending.has(root)) continue;
            let lo = 0, hi = xs.length;
            while(lo < hi){
                const m = lo + hi >>> 1;
                if (compare(xs[m], right) < 0) lo = m + 1;
                else hi = m;
            }
            if (!lo) reject('missing network slab', 'validation_failed');
            if (lo === xs.length || auditCompare(xs[lo], right)) reject('nonadjacent right slab', 'validation_failed');
            const x = xs[lo - 1];
            const q = auditBetween(x, right);
            if (!q) reject('network section isolation budget', 'precision_exhausted');
            const crossings = [];
            while(start < starts.length && compare(starts[start].lo, x) <= 0)active.add(starts[start++].id);
            while(end < ends.length && compare(ends[end].hi, x) <= 0)active.delete(ends[end++].id);
            if (work + active.size > 4096 + 3 * atoms.length) return indexed();
            work += active.size;
            for (const begin of active)crossingsAt(begin, q, crossings);
            crossings.sort((a, b)=>compare(a.hit, b.hit));
            let last = floating, prev;
            for (const hit of crossings){
                if (prev && !compare(prev, hit.hit)) reject('unsplit network contact', 'validation_failed');
                if (pending.delete(hit.root)) outer.set(hit.root, hit.below);
                faces.join(last, hit.below);
                last = hit.above;
                prev = hit.hit;
            }
            if (pending.has(root)) reject('uncovered network slab', 'validation_failed');
            faces.join(last, floating);
        }
    }
    scan(false);
    if (pending.size) scan(true);
    if (pending.size) reject('unseen network component', 'validation_failed');
    const voids = new Set(outer.values());
    const result = [
        {
            shell: null,
            holes: []
        }
    ];
    const index = new Map([
        [
            faces.find(floating),
            0
        ]
    ]);
    for(let i = 0; i < walks.length; i++){
        if (voids.has(i)) continue;
        const root = faces.find(i);
        if (index.has(root)) reject('multiple network shells', 'validation_failed');
        index.set(root, result.length);
        result.push({
            shell: i,
            holes: []
        });
    }
    for (const i of [
        ...voids
    ].sort((a, b)=>a - b)){
        const id = index.get(faces.find(i));
        if (id === undefined) reject('unattached network walk', 'validation_failed');
        result[id].holes.push(i);
    }
    if (points.length - atoms.length + result.length !== 1 + count) reject('network Euler mismatch', 'validation_failed');
    return result;
}
function uniqueSources(all) {
    const copies = new Map();
    const seen = new Map();
    const unique = [];
    for (const curve of all){
        const { a, b, m, n, trim } = curve;
        const backwards = a.x > b.x || a.x === b.x && a.y > b.y;
        const [p, q] = backwards ? [
            b,
            a
        ] : [
            a,
            b
        ];
        let key = [
            p.x,
            p.y,
            q.x,
            q.y,
            backwards ? -m : m,
            n
        ].join(',');
        if (trim && (cmp(trim.start, at(a)) || cmp(trim.end, at(b)))) {
            const { fromPhase: u, toPhase: v } = trim;
            key += backwards ? ',' + v + ',' + u : ',' + u + ',' + v;
        }
        const first = seen.get(key);
        if (!first) {
            unique.push(curve);
            seen.set(key, {
                curve,
                backwards
            });
        } else {
            const group = copies.get(first.curve) ?? [];
            group.push({
                curve,
                flipped: first.backwards !== backwards
            });
            copies.set(first.curve, group);
        }
    }
    return {
        copies,
        unique
    };
}
function orderedHalf(angles, half, upper, requested) {
    const phases = new Map();
    for (const s of half){
        const t = s.trim;
        phases.set(t.start, t.fromPhase);
        phases.set(t.end, t.toPhase);
    }
    const points = [
        ...phases.keys()
    ].sort((a, b)=>{
        const x = phases.get(a), y = phases.get(b);
        if (x === y) return 0;
        if (!x || !y) return x ? -1 : 1;
        return x < y === upper ? 1 : -1;
    });
    angles.resolveJoint(points, upper);
    let retry = false;
    for(let i = 1; i < points.length; i++){
        try {
            if (angles.order(points[i - 1], points[i]) >= 0) reject('non-increasing angular cuts', 'validation_failed');
        } catch (error) {
            if (!(error instanceof RefineAngle)) throw error;
            requestPrecision(requested, error, retry);
            retry = true;
        }
    }
    return retry ? undefined : points;
}
function splitSharedHalf(half, points) {
    if (!half.length) return 0;
    const position = new Map();
    for (const [i, p] of points.entries())position.set(p, i);
    const table = {
        points,
        position
    };
    let count = 0;
    for (const s of half){
        const trim = s.trim;
        const a = position.get(trim.start), b = position.get(trim.end);
        const spans = Math.abs(a - b);
        count += spans;
        if (spans > 1) s.sharedCuts = table;
    }
    return count;
}
function materializeCuts(edges) {
    for (const e of edges){
        if (!e.sharedCuts) continue;
        const { points, position } = e.sharedCuts, t = e.trim;
        const a = position.get(t.start), b = position.get(t.end);
        e.cuts = points.slice(Math.min(a, b), Math.max(a, b) + 1);
    }
}
function reachesGridCircle(f, x, y, rr) {
    const u = f.a.x - x, v = f.a.y - y, s = f.b.x - x, t = f.b.y - y;
    const F = u * u + v * v - rr, G = s * s + t * t - rr;
    if (!F || !G || F < 0n !== G < 0n) return true;
    const { m, n } = f;
    const M = m * m, N = n * n, W = M + N;
    const B = (N - M) * (u * s + v * t - rr) + 2n * m * n * (u * t - v * s);
    return B < 0n !== F < 0n && B * B >= W * W * F * G;
}
function gridEventIndex(inputs) {
    const disks = [], spans = [];
    const seen = new Set();
    for (const list of inputs)for (const f of list){
        if (!f.disk) {
            spans.push({
                ...f,
                box: bounds(f)
            });
            continue;
        }
        if (f.index !== 0) continue;
        const { a, b } = f, key = [
            a.x,
            b.x,
            a.y
        ].join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        const radius = f.dx / 2n;
        disks.push({
            ...f,
            box: {
                left: a.x,
                right: b.x,
                low: a.y - radius,
                high: a.y + radius
            }
        });
    }
    const roots = [
        disks,
        spans
    ].filter((rows)=>rows.length).map((rows)=>tree(rows));
    return (host)=>{
        const x = (host.a.x + host.b.x) / 2n, y = host.a.y, r = host.dx / 2n, rr = r * r;
        const events = [];
        function visit(node) {
            const dx = max(0n, max(node.left - x, x - node.right)), dy = max(0n, max(node.low - y, y - node.high));
            if (dx * dx + dy * dy > rr) return;
            const ux = max(x - node.left, node.right - x), uy = max(y - node.low, node.high - y);
            if (ux * ux + uy * uy < rr) return;
            if ('children' in node) {
                if (node.disks && strictlyNested(host, node.disks)) return;
                for (const child of node.children)visit(child);
                return;
            }
            const f = node.leaf;
            if (f.disk) {
                const s = f.dx / 2n, dx = f.a.x + s - x, dy = f.a.y - y, d = dx * dx + dy * dy;
                if (!d || d < (r - s) * (r - s) || d > (r + s) * (r + s)) return;
            } else if (!reachesGridCircle(f, x, y, rr)) return;
            const hits = intersections(host, f);
            if (!hits) {
                if (!f.disk) events.push(at(f.a), at(f.b));
            } else for (const p of hits)if (f.disk || covers(f, p)) events.push(p);
        }
        for (const root of roots)visit(root);
        return events;
    };
}
function angularFamily(ids, curves, inputs, rows, requested) {
    const id = ids[0], diameter = inputs[id][0];
    const { a, b } = diameter;
    let ranks;
    for(;;){
        const angles = new AngularCuts(id, 96, (a.x + b.x) / 2n, a.y, (b.x - a.x) / 2n, requested.get(id), requested.limit, requested.compact, ranks, requested.obstacles?.get(id), requested.occupied, requested.limit === 96 && !requested.compact && requested.plan !== undefined && !requested.plan.narrowDyadic, requested.plan?.adjacent, requested.plan?.grid);
        const lower = [], upper = [];
        try {
            for (const source of ids){
                const arc = curves[source];
                const trims = angles.split(source, arc.startAngle, arc.endAngle, arc.clockwise, arc.startAngleDegrees, arc.endAngleDegrees);
                rows[source] = trims.map((trim)=>{
                    const s = {
                        ...inputs[source][trim.index],
                        trim,
                        cuts: [
                            trim.start,
                            trim.end
                        ]
                    };
                    const side = sign(s.dx) === sign(s.m) ? lower : upper;
                    side.push(s);
                    return s;
                });
            }
            if (angles.grid) {
                const events = requested.gridEvents ??= gridEventIndex(inputs);
                angles.schedule(events(diameter));
            }
            const plan = angles.axisRanks();
            if (plan) {
                if (ranks) reject('repeated angular rank plan', 'validation_failed');
                ranks = plan;
                if (!angles.applyAxisRanks(plan)) continue;
            }
            const lo = orderedHalf(angles, lower, false, requested);
            const hi = orderedHalf(angles, upper, true, requested);
            if (!lo || !hi) continue;
            return {
                angles,
                count: splitSharedHalf(lower, lo) + splitSharedHalf(upper, hi)
            };
        } catch (error) {
            if (!(error instanceof RefineAngle)) throw error;
            requestPrecision(requested, error);
        }
    }
}
function requestPrecision(requested, error, replay = false) {
    const plan = requested.plan;
    if (plan && error instanceof CoupledRefinement) {
        plan.coupled = true;
        if (plan.repair) {
            plan.participants.add(error.group);
            plan.participants.add(error.alternate.group);
            const first = plan.released.get(error.group), second = plan.released.get(error.alternate.group);
            if (first !== undefined && (second === undefined || second < first)) error = error.alternate;
        } else if (!plan.batch) {
            const i = plan.depth++;
            plan.choices[i] ??= false;
            const primary = requested.obstacles?.get(error.group)?.size ?? 0;
            const alternate = requested.obstacles?.get(error.alternate.group)?.size ?? 0;
            const preferAlternate = primary > alternate;
            if (plan.choices[i] !== preferAlternate) error = error.alternate;
        }
    }
    if (!Number.isSafeInteger(error.bits) || error.bits <= 0 || error.bits > requested.limit) reject('invalid angular precision', 'validation_failed');
    if (error.bits >= requested.limit) {
        if (error.obstacle && error.phase !== undefined && (requested.compact || plan?.adjacent)) {
            const groups = requested.obstacles ??= new Map();
            let events = groups.get(error.group);
            if (!events) groups.set(error.group, events = new Map());
            const key = error.phase.toString(16);
            const old = events.get(key);
            const extra = error.obstacle.extra?.length ?? 0;
            if (extra >= contactCapacity(requested.limit)) reject('angular obstacle count', 'validation_failed');
            if (old && extra <= (old.extra?.length ?? 0)) {
                if (replay) return;
                reject('stalled angular obstacle', 'validation_failed');
            }
            events.set(key, error.obstacle);
            return true;
        }
        reject('angular endpoint isolation budget', 'precision_exhausted');
    }
    if (error.phase === undefined) reject('missing angular phase', 'validation_failed');
    let phases = requested.get(error.group);
    if (!phases) requested.set(error.group, phases = new Map());
    const key = error.phase.toString(16);
    const next = error.bits * 2;
    if (next > requested.limit) reject('invalid angular precision step', 'validation_failed');
    if (next <= (phases.get(key) ?? 0)) {
        if (replay) return;
        reject('stalled angular precision', 'validation_failed');
    }
    phases.set(key, next);
    return true;
}
function repairContacts(all, unique, requested, primary, groups, curves, inputs) {
    const taken = new Set(), changed = new Set(), pairs = [];
    function defer(a, b) {
        if (taken.has(a.group) || taken.has(b.group)) return;
        taken.add(a.group);
        taken.add(b.group);
        pairs.push(new CoupledRefinement(a, b));
    }
    defer(primary, primary.alternate);
    checkTrimSupports(all, requested, unique, {
        defer,
        changed
    });
    const byId = new Map();
    for (const ids of groups.values())byId.set(ids[0], ids);
    const scratch = [];
    for (const pair of pairs){
        if (changed.has(pair.group) || changed.has(pair.alternate.group)) continue;
        const a = new RefineAngle(pair.group, pair.bits, pair.phase, pair.obstacle), b = pair.alternate;
        const ranks = requested.plan.released;
        const [candidate, other] = ranks.get(a.group) < ranks.get(b.group) ? [
            a,
            b
        ] : [
            b,
            a
        ];
        const id = candidate.group;
        const probe = Object.assign(new Map(), {
            limit: requested.limit,
            compact: requested.compact,
            occupied: true
        });
        probe.set(id, new Map(requested.get(id)));
        probe.obstacles = new Map([
            [
                id,
                new Map(requested.obstacles?.get(id))
            ]
        ]);
        try {
            requestPrecision(probe, candidate);
            angularFamily(byId.get(id), curves, inputs, scratch, probe);
        } catch (error) {
            if (!exhaustedContact(error)) throw error;
            requestPrecision(requested, other);
            continue;
        }
        requestPrecision(requested, candidate);
    }
}
const directAuditLimit = 128;
const contactPairBudget = 1_048_576;
const auditCmp = (a, b)=>{
    if (a.r === 0n && b.r === 0n && a.w > 0n && b.w > 0n) return auditSign(a.x * b.w - b.x * a.w) || auditSign(a.y * b.w - b.y * a.w);
    return auditCompare(X(a), X(b)) || auditCompare(Y(a), Y(b));
};
function auditActive(e, p) {
    if (!auditCovers(e, p)) return false;
    if (!e.trim) return true;
    const { owner, start, end, index } = e.trim;
    if (owner.occupied) return auditCompare(X(index ? end : start), X(p)) <= 0 && auditCompare(X(p), X(index ? start : end)) <= 0;
    const left = owner.order(index ? end : start, p, auditCompare);
    const right = owner.order(p, index ? start : end, auditCompare);
    return left <= 0 && right <= 0;
}
function auditBox(e) {
    const { a, b, m, n, circle } = e;
    const left = min(a.x, b.x), right = max(a.x, b.x), low = min(a.y, b.y), high = max(a.y, b.y);
    if (!circle) return {
        left,
        right,
        low,
        high
    };
    if (abs(m) < n) {
        const q = n * n - m * m, d = 2n * q;
        const x = (a.x + b.x) * q + 2n * m * n * e.dy, y = (a.y + b.y) * q - 2n * m * n * e.dx;
        const sx = m * e.dy, sy = -m * e.dx, h = 2n * n;
        return {
            left: max(min(left, floorQuotient(x, d)), left + floorQuotient(min(0n, sx), h)),
            right: min(max(right, -floorQuotient(-x, d)), right - floorQuotient(min(0n, -sx), h)),
            low: max(min(low, floorQuotient(y, d)), low + floorQuotient(min(0n, sy), h)),
            high: min(max(high, -floorQuotient(-y, d)), high - floorQuotient(min(0n, -sy), h))
        };
    }
    const { x, y, w, rr } = circle, r = floorRoot(rr) + 1n;
    return {
        left: floorQuotient(x - r, w),
        right: -floorQuotient(-x - r, w),
        low: floorQuotient(y - r, w),
        high: -floorQuotient(-y - r, w)
    };
}
function buildAuditTree(rows) {
    if (rows.length === 1) return rows[0];
    let { left, right, low, high } = rows[0], size = 0;
    for (const r of rows){
        left = min(left, r.left);
        right = max(right, r.right);
        low = min(low, r.low);
        high = max(high, r.high);
        size += r.size;
    }
    const x = right - left >= high - low;
    rows.sort((a, b)=>sign(x ? a.left + a.right - b.left - b.right : a.low + a.high - b.low - b.high));
    const k = rows.length >>> 1;
    return {
        left,
        right,
        low,
        high,
        size,
        children: [
            buildAuditTree(rows.slice(0, k)),
            buildAuditTree(rows.slice(k))
        ]
    };
}
function indexedAudit(all, cuts, visit, locate, junction) {
    const groups = new Map(), copyOf = new Map();
    let equivalentPairs = 0, separatedPairs = 0;
    for (const [id, e] of all.entries()){
        const { a, b, m, n, trim } = e;
        const flip = a.x > b.x || a.x === b.x && a.y > b.y;
        const [p, q] = flip ? [
            b,
            a
        ] : [
            a,
            b
        ];
        const data = [
            p.x,
            p.y,
            q.x,
            q.y,
            flip ? -m : m,
            n
        ];
        if (trim) data.push(flip ? trim.toPhase : trim.fromPhase, flip ? trim.fromPhase : trim.toPhase);
        const key = data.join('/');
        const group = groups.get(key);
        if (group) {
            const set = cuts[group.id];
            if (set.size !== 2 || [
                ...cuts[id]
            ].some((point)=>!set.has(point))) reject('inconsistent duplicate endpoints', 'validation_failed');
            equivalentPairs += group.size++;
            copyOf.set(id, group.id);
        } else groups.set(key, {
            ...auditBox(e),
            id,
            size: 1
        });
    }
    function cross(a, b) {
        if (a.right < b.left || b.right < a.left || a.high < b.low || b.high < a.low) {
            separatedPairs += a.size * b.size;
            return;
        }
        if ('children' in a && (!('children' in b) || a.size >= b.size)) {
            cross(a.children[0], b);
            cross(a.children[1], b);
        } else if ('children' in b) {
            cross(a, b.children[0]);
            cross(a, b.children[1]);
        } else if ('id' in a) {
            visit(a.id, b.id);
            equivalentPairs += a.size * b.size - 1;
        } else reject('invalid audit partition', 'validation_failed');
    }
    function diagonal(a) {
        if ('children' in a) {
            const [l, r] = a.children;
            diagonal(l);
            diagonal(r);
            cross(l, r);
        }
    }
    function classes(rows, order) {
        rows.sort(order);
        let previous = 0, crossPairs = 0;
        for(let i = 0; i < rows.length;){
            let j = i + 1;
            while(j < rows.length && !order(rows[i], rows[j]))j++;
            const bucket = rows.slice(i, j);
            let group;
            if (bucket.length > directAuditLimit && bucket.every((r)=>all[r.id].trim)) {
                const tips = bucket.flatMap((r)=>{
                    const t = all[r.id].trim;
                    return [
                        t.start,
                        t.end
                    ];
                }).sort((a, b)=>auditCompare(X(a), X(b)));
                const rank = new Map();
                let value = 0n;
                for (const [k, p] of tips.entries()){
                    if (k && auditCompare(X(tips[k - 1]), X(p))) value++;
                    rank.set(p, value);
                }
                group = buildAuditTree(bucket.map(({ id, size })=>{
                    const t = all[id].trim, a = rank.get(t.start), b = rank.get(t.end);
                    return {
                        id,
                        size,
                        left: min(a, b),
                        right: max(a, b),
                        low: 0n,
                        high: 0n
                    };
                }));
            } else group = buildAuditTree(bucket);
            crossPairs += previous * group.size;
            previous += group.size;
            diagonal(group);
            i = j;
        }
        return crossPairs;
    }
    function split(rows, y) {
        const lo = y ? 'low' : 'left', hi = y ? 'high' : 'right';
        rows.sort((a, b)=>auditSign(a[lo] - b[lo]));
        const chunks = [];
        let end, previous = 0, weight = 0;
        for (const r of rows){
            if (end === undefined || end < r[lo]) {
                chunks.push([]);
                previous += weight;
                weight = 0;
                end = r[hi];
            }
            if (end < r[hi]) end = r[hi];
            separatedPairs += previous * r.size;
            weight += r.size;
            chunks.at(-1).push(r);
        }
        return chunks;
    }
    const rows = [
        ...groups.values()
    ];
    const chunks = rows.length > directAuditLimit ? split(rows, false).flatMap((chunk)=>chunk.length > directAuditLimit ? split(chunk, true) : [
            chunk
        ]) : [
        rows
    ];
    for (const leaves of chunks){
        if (leaves.length < 2) continue;
        const disks = leaves.filter((r)=>all[r.id].circle);
        const lines = leaves.filter((r)=>!all[r.id].circle);
        function radiusOrder(a, b) {
            const p = all[a.id].circle, q = all[b.id].circle;
            return auditSign(p.rr * q.w * q.w - q.rr * p.w * p.w);
        }
        function nestedSupports() {
            disks.sort(radiusOrder);
            for(let i = 1; i < disks.length; i++){
                const p = all[disks[i - 1].id].circle, q = all[disks[i].id].circle;
                const x = p.x * q.w - q.x * p.w, y = p.y * q.w - q.y * p.w;
                const a = p.rr * q.w * q.w, b = q.rr * p.w * p.w;
                if (!x && !y && a === b) continue;
                const d = x * x + y * y, t = b - a - d;
                if (t <= 0n || t * t <= 4n * a * d) return false;
            }
            return true;
        }
        function pencil() {
            if (disks.length <= directAuditLimit) return;
            const support = (r)=>all[r.id].circle;
            function difference(a, b) {
                const p = support(a), q = support(b);
                return [
                    p.x * q.w - q.x * p.w,
                    p.y * q.w - q.y * p.w,
                    p.c * q.w - q.c * p.w
                ];
            }
            for (const pos of [
                0,
                disks.length >> 1,
                disks.length - 1
            ]){
                const a = disks[pos];
                let b;
                for(let j = 1; j < disks.length; j++){
                    const candidate = disks[(pos + j) % disks.length];
                    const [x, y] = difference(a, candidate);
                    if (x || y) {
                        b = candidate;
                        break;
                    }
                }
                if (!b) return;
                const [x, y, z] = difference(a, b);
                const members = [], rest = [];
                for (const row of disks){
                    const [u, v, t] = difference(a, row);
                    if (x * v === y * u && x * t === z * u && y * t === z * v) members.push(row);
                    else rest.push(row);
                }
                if (members.length <= directAuditLimit || members.length * 2 < disks.length) continue;
                const roots = visit(a.id, b.id);
                if (!roots) reject('coincident pencil seeds', 'validation_failed');
                function order(l, r) {
                    const [u, v] = difference(l, r);
                    return auditSign(x ? u : v);
                }
                const firstOwner = members.find((r)=>all[r.id].trim);
                const fullOrder = firstOwner && members.some((r)=>all[r.id].trim && order(r, firstOwner));
                for (const p of roots){
                    const base = members.filter((r)=>auditCovers(all[r.id], p));
                    if (!base.some((r)=>order(r, base[0]))) {
                        if (fullOrder) {
                            for (const r of base)if (all[r.id].trim) auditActive(all[r.id], p);
                        }
                        continue;
                    }
                    const incident = base.filter((r)=>auditActive(all[r.id], p));
                    if (!incident.some((r)=>order(r, incident[0]))) continue;
                    const id = locate(p);
                    for (const r of incident)cuts[r.id].add(id);
                }
                const between = classes(members, order);
                equivalentPairs += between - 1;
                if (rest.length) {
                    const other = buildAuditTree(rest);
                    diagonal(other);
                    cross(buildAuditTree(members), other);
                }
                return {
                    members,
                    rest,
                    pole: roots.length === 1 ? roots[0] : undefined
                };
            }
        }
        const nested = disks.length > 0 && nestedSupports();
        const family = disks.length && !nested ? pencil() : undefined;
        if (disks.length && !family) {
            if (nested) {
                const between = classes(disks, radiusOrder);
                separatedPairs += between;
            } else diagonal(buildAuditTree(disks));
        }
        if (lines.length) {
            const { dx, dy } = all[lines[0].id];
            if (lines.every((r)=>dx * all[r.id].dy === dy * all[r.id].dx)) {
                const between = classes(lines, (a, b)=>{
                    const p = all[a.id].a, q = all[b.id].a;
                    return auditSign(dx * (p.y - q.y) - dy * (p.x - q.x));
                });
                separatedPairs += between;
            } else if (lines.length > directAuditLimit) {
                const p = junction(lines);
                const fan = [], other = [];
                for (const r of lines){
                    const s = all[r.id];
                    const on = p && !auditRadical((p.x - p.w * s.a.x) * s.dy - (p.y - p.w * s.a.y) * s.dx, p.u * s.dy - p.v * s.dx, p.r) && auditCovers(s, p);
                    (on ? fan : other).push(r);
                }
                const first = fan.length > directAuditLimit ? all[fan[0].id] : undefined;
                const second = first && fan.find((r)=>first.dx * all[r.id].dy !== first.dy * all[r.id].dx);
                if (p && second) {
                    visit(fan[0].id, second.id);
                    const point = locate(p);
                    for (const r of fan)cuts[r.id].add(point);
                    const reduced = classes(fan, (a, b)=>{
                        const u = all[a.id], v = all[b.id];
                        const forward = (s)=>s.dx > 0n || !s.dx && s.dy > 0n;
                        return auditSign((u.dx * v.dy - u.dy * v.dx) * (forward(u) === forward(v) ? 1n : -1n));
                    });
                    equivalentPairs += reduced - 1;
                    if (other.length) {
                        const rest = buildAuditTree(other);
                        diagonal(rest);
                        cross(buildAuditTree(fan), rest);
                    }
                } else {
                    const oriented = lines.map(({ id, size })=>{
                        const { a, b } = all[id];
                        const u = dx * a.x + dy * a.y, v = dx * b.x + dy * b.y;
                        const l = dx * a.y - dy * a.x, h = dx * b.y - dy * b.x;
                        return {
                            id,
                            size,
                            left: min(u, v),
                            right: max(u, v),
                            low: min(l, h),
                            high: max(l, h)
                        };
                    });
                    diagonal(buildAuditTree(oriented));
                }
            } else diagonal(buildAuditTree(lines));
            const pole = family?.pole;
            if (family && pole && !pole.r && lines.length > directAuditLimit) {
                if (family.rest.length) cross(buildAuditTree(lines), buildAuditTree(family.rest));
                const normal = (r)=>{
                    const c = all[r.id].circle;
                    return {
                        x: c.x * pole.w - pole.x * c.w,
                        y: c.y * pole.w - pole.y * c.w
                    };
                };
                const ref = normal(family.members[0]);
                for (const side of [
                    1n,
                    -1n
                ]){
                    const rings = family.members.filter((r)=>{
                        const { x, y } = normal(r);
                        return (x * ref.x + y * ref.y) * side > 0n;
                    });
                    if (!rings.length) continue;
                    const rest = [];
                    let reduced = 0;
                    for (const r of lines){
                        const { a, b, dx, dy } = all[r.id];
                        const atPole = (p)=>p.x * pole.w === pole.x && p.y * pole.w === pole.y;
                        const dot = (dx * ref.x + dy * ref.y) * side;
                        if (atPole(a) && dot <= 0n || atPole(b) && dot >= 0n) reduced += r.size;
                        else rest.push(r);
                    }
                    if (reduced) {
                        const id = locate(pole);
                        for (const r of rings){
                            equivalentPairs += reduced * r.size;
                            if (auditActive(all[r.id], pole)) cuts[r.id].add(id);
                        }
                    }
                    if (rest.length) cross(buildAuditTree(rest), buildAuditTree(rings));
                }
            } else if (disks.length) cross(buildAuditTree(lines), buildAuditTree(disks));
        }
    }
    for (const [i, j] of copyOf)cuts[i] = cuts[j];
    return {
        method: 'indexed-pairs',
        separatedPairs,
        equivalentPairs
    };
}
function motionRange(p, r, bits) {
    if (p.w <= 0n || p.u || p.v || p.r) reject('invalid moving proxy', 'validation_failed');
    const scale = 1n << BigInt(bits - 3), den = p.w * scale, pad = r * p.w;
    const x = p.x * scale, y = p.y * scale;
    const down = (n)=>n >= 0n ? n / den : (n - den + 1n) / den;
    return {
        left: -down(pad - x),
        right: down(x + pad),
        low: -down(pad - y),
        high: down(y + pad)
    };
}
const motionUnit = 1n << 192n;
function motionDiameters(index, all) {
    const table = new Map();
    function combine(l, r) {
        return {
            a0: min(l.a0, r.a0),
            a1: max(l.a1, r.a1),
            b0: min(l.b0, r.b0),
            b1: max(l.b1, r.b1),
            c0: min(l.c0, r.c0),
            c1: max(l.c1, r.c1)
        };
    }
    function collect(node) {
        let bounds;
        if ('children' in node) {
            const a = collect(node.children[0]), b = collect(node.children[1]);
            if (!a || !b) return;
            bounds = {
                x: combine(a.x, b.x),
                y: combine(a.y, b.y)
            };
        } else {
            const circle = all[node.id].circle;
            if (!circle) return;
            const { x, y, w, rr } = circle;
            const squared = rr * motionUnit * motionUnit;
            const lo = floorRoot(squared), hi = lo * lo === squared ? lo : lo + 1n;
            const floor = (v)=>floorQuotient(v, w);
            const ceil = (v)=>-floor(-v);
            const axis = (u, v)=>({
                    a0: floor(u - hi),
                    a1: ceil(u - lo),
                    b0: floor(u + lo),
                    b1: ceil(u + hi),
                    c0: floor(v),
                    c1: ceil(v)
                });
            const X = x * motionUnit, Y = y * motionUnit;
            bounds = {
                x: axis(X, Y),
                y: axis(Y, X)
            };
        }
        table.set(node, bounds);
        return bounds;
    }
    collect(index);
    return table;
}
function motionCap(p, s, bits) {
    const R = abs(s.dx) / 2n, S = 1n << BigInt(bits - 3);
    const x = p.x - (s.a.x + s.b.x) / 2n * p.w, y = p.y - s.a.y * p.w;
    const den = 2n * S * S * p.w;
    const dx = 2n * S * abs(y) + R * p.w, dy = 2n * S * abs(x) + R * p.w;
    const u = 2n * S * S * p.x, v = 2n * S * S * p.y;
    const down = (n)=>floorQuotient(n * motionUnit, den);
    return {
        left: down(u - dx),
        right: -down(-u - dx),
        low: down(v - dy),
        high: -down(-v - dy)
    };
}
function meetsDiameter(d, l, h, u, v) {
    if (h < d.a0 || l > d.b1) return false;
    const far = max(v - d.c0, d.c1 - u), near = max(0n, max(u - d.c1, d.c0 - v));
    return (h - d.a0) * (d.b1 - l) >= near * near && max(0n, l - d.a1) * max(0n, d.b0 - h) <= far * far;
}
function auditPole(s) {
    return {
        x: (s.a.x + s.b.x) / 2n,
        y: s.a.y,
        r: abs(s.dx) / 2n,
        mask: 15
    };
}
function sharedPoles(a, b) {
    let mask = a.mask & b.mask;
    if (a.y !== b.y) mask &= 12;
    if (a.x !== b.x) mask &= 3;
    if (mask & 1 && a.x - a.r !== b.x - b.r) mask &= 14;
    if (mask & 2 && a.x + a.r !== b.x + b.r) mask &= 13;
    if (mask & 4 && a.y - a.r !== b.y - b.r) mask &= 11;
    if (mask & 8 && a.y + a.r !== b.y + b.r) mask &= 7;
    return mask;
}
function sweepPoles(index, all) {
    const table = new Map();
    const owners = new Map();
    let occupied;
    for (const s of all)if (s.trim) {
        const { owner } = s.trim;
        if (occupied !== undefined && occupied !== owner.occupied) return table;
        occupied = owner.occupied;
        const { x, y, r } = auditPole(s);
        const key = x.toString(16) + ',' + y.toString(16) + ',' + r.toString(16);
        const prior = owners.get(key);
        if (prior && prior !== owner) return table;
        owners.set(key, owner);
    }
    function collect(node) {
        let pole;
        if ('children' in node) {
            const a = collect(node.children[0]), b = collect(node.children[1]);
            if (!a || !b) return;
            const mask = sharedPoles(a, b);
            if (!mask) return;
            pole = {
                ...a,
                mask
            };
        } else {
            const s = all[node.id];
            if (!s.trim) return;
            pole = auditPole(s);
        }
        table.set(node, pole);
        return pole;
    }
    collect(index);
    return table;
}
function safePoles(s, list) {
    const pole = auditPole(s), { x, r } = pole;
    const value = (a)=>({
            a,
            b: 0n,
            r: 0n,
            w: 1n
        });
    const west = value(x - r), east = value(x + r), middle = value(x);
    for (const tip of list){
        const bound = s.trim.owner.motionBounds(tip);
        if (!bound) continue;
        const contains = (v)=>auditCompare(bound.low, v) <= 0 && auditCompare(bound.high, v) >= 0;
        if (pole.mask & 1 && contains(west)) pole.mask &= 14;
        if (pole.mask & 2 && contains(east)) pole.mask &= 13;
        if (pole.mask & 12 && contains(middle)) pole.mask &= 3;
        if (!pole.mask) break;
    }
    return pole;
}
function checkSweepTips(all) {
    const halves = new Map(), rows = [];
    const windows = new Map();
    for (const [id, s] of all.entries()){
        const t = s.trim;
        if (t) {
            const key = 2 * t.owner.group + Number(auditSign(s.dx) === auditSign(s.m));
            let h = halves.get(key);
            if (!h) {
                h = {
                    s,
                    tips: new Map()
                };
                halves.set(key, h);
                rows.push({
                    ...auditBox(s),
                    id,
                    size: 1
                });
            }
            h.tips.set(t.start, t.fromPhase);
            h.tips.set(t.end, t.toPhase);
            if (t.owner.occupied) {
                let w = windows.get(h.s);
                if (!w) {
                    w = {
                        starts: [],
                        ends: []
                    };
                    windows.set(h.s, w);
                }
                const forward = auditCmp(t.start, t.end) < 0;
                const a = forward ? t.start : t.end, b = forward ? t.end : t.start;
                w.starts.push(t.owner.motionBounds(a)?.low ?? X(a));
                w.ends.push(t.owner.motionBounds(b)?.high ?? X(b));
            }
        }
    }
    let tipTests = 0;
    if (!halves.size) return tipTests;
    const fixed = new Set();
    for (const [id, s] of all.entries())if (!s.trim) {
        const { a, b, m, n } = s;
        const reverse = a.x > b.x || a.x === b.x && a.y > b.y;
        const key = (reverse ? [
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
        ]).join(':');
        if (fixed.has(key)) continue;
        fixed.add(key);
        rows.push({
            ...auditBox(s),
            id,
            size: 1
        });
    }
    rows.sort((a, b)=>auditSign(a.low + a.high - b.low - b.high) || auditSign(a.left + a.right - b.left - b.right));
    const rounds = rows.filter((row)=>all[row.id].circle);
    const lines = rows.filter((row)=>!all[row.id].circle);
    const index = buildAuditTree(rounds);
    const segments = lines.length ? buildAuditTree(lines) : undefined;
    const bands = new Map();
    function collect(node) {
        let band;
        if ('children' in node) {
            const a = collect(node.children[0]), b = collect(node.children[1]);
            if (!a || !b || a.x !== b.x || a.y !== b.y) return;
            band = {
                x: a.x,
                y: a.y,
                lo: min(a.lo, b.lo),
                hi: max(a.hi, b.hi)
            };
        } else {
            const { a, b, dx, dy, m, n, trim } = all[node.id];
            if (trim) return;
            const d = directionDivisor(dx, dy), x = -dy / d, y = dx / d;
            const h = (x * a.x + y * a.y) * motionUnit;
            if (h !== (x * b.x + y * b.y) * motionUnit) return;
            const offset = m * (x * dy - y * dx) * motionUnit;
            band = {
                x,
                y,
                lo: h + floorQuotient(min(0n, offset), 2n * n),
                hi: h - floorQuotient(min(0n, -offset), 2n * n)
            };
        }
        bands.set(node, band);
        return band;
    }
    if (segments) collect(segments);
    if (rounds.length > halves.size) collect(index);
    const diameters = motionDiameters(index, all);
    const poles = sweepPoles(index, all);
    for (const { starts, ends } of windows.values()){
        starts.sort(auditCompare);
        ends.sort(auditCompare);
    }
    function countBefore(values, x, inclusive) {
        let a = 0, b = values.length;
        while(a < b){
            const k = a + b >>> 1;
            const d = auditCompare(values[k], x);
            if (d < 0 || inclusive && !d) a = k + 1;
            else b = k;
        }
        return a;
    }
    for (const { s, tips } of halves.values()){
        const owner = s.trim.owner, list = [
            ...tips.keys()
        ].sort(auditCmp);
        const west = 884279719003555n * 36n << 1074n;
        const rank = (p)=>abs(tips.get(p) - west);
        for(let i = 1; i < list.length; i++){
            const a = list[i - 1], b = list[i];
            if (owner.order(a, b, auditCompare) >= 0 || rank(a) >= rank(b) || auditCompare(X(a), X(b)) >= 0) reject('unordered sweep tips', 'validation_failed');
        }
        const safe = safePoles(s, list);
        const checked = new Set();
        function search(node, box, cap) {
            if (node.left > box.right || node.right < box.left || node.low > box.high || node.high < box.low) return;
            if (checked.has(node)) return;
            const pole = poles.get(node);
            if (pole && sharedPoles(safe, pole)) return;
            const band = bands.get(node);
            if (band) {
                const { x, y, lo, hi } = band;
                const u = x * cap.left, v = x * cap.right, w = y * cap.low, z = y * cap.high;
                if (max(u, v) + max(w, z) < lo || min(u, v) + min(w, z) > hi) return;
            }
            const d = diameters.get(node);
            if (d && (!meetsDiameter(d.x, cap.left, cap.right, cap.low, cap.high) || !meetsDiameter(d.y, cap.low, cap.high, cap.left, cap.right))) return;
            if ('children' in node) {
                const [a, b] = node.children;
                search(a, box, cap);
                search(b, box, cap);
                if (checked.has(a) && checked.has(b)) checked.add(node);
                return;
            }
            const other = all[node.id];
            checked.add(node);
            if (other.trim?.owner === owner) return;
            tipTests++;
            for (const p of branchContact(s, other) ?? [
                at(other.a),
                at(other.b)
            ]){
                if (!auditCovers(s, p) || !other.trim && !auditCovers(other, p)) continue;
                if (owner.occupied && other.trim) {
                    const w = windows.get(other);
                    if (!w) reject('missing angular window', 'validation_failed');
                    if (!auditCovers(other, p)) continue;
                    const x = X(p);
                    const depth = countBefore(w.starts, x, true) - countBefore(w.ends, x, false);
                    if (depth < 0) reject('negative angular coverage', 'validation_failed');
                    if (!depth) continue;
                }
                let l = 0, r = list.length;
                while(l < r){
                    const m = l + r >>> 1;
                    if (owner.order(list[m], p, auditCompare) < 0) l = m + 1;
                    else r = m;
                }
                const a = list[l - 1], b = list[l], x = X(p);
                if (a && auditCompare(owner.motionBounds(a)?.high ?? X(a), x) >= 0) reject('angular predecessor crossed contact', 'validation_failed');
                if (b) {
                    const bound = owner.motionBounds(b);
                    if (bound ? auditCompare(bound.low, x) <= 0 : auditCompare(X(b), x) < 0) reject('angular successor crossed contact', 'validation_failed');
                }
            }
        }
        for (const p of list){
            const bits = owner.motionBounds(p)?.bits;
            if (bits !== owner.proxyBits(p)) reject('angular motion precision mismatch', 'validation_failed');
            if (bits) {
                const box = motionRange(p, abs(s.dx) / 2n, bits), cap = motionCap(p, s, bits);
                search(index, box, cap);
                if (segments) search(segments, box, cap);
            }
        }
    }
    return tipTests;
}
function recoverSweepCuts(all, points, edges, cuts) {
    const bySource = new Map();
    for (const [i, s] of all.entries()){
        const list = bySource.get(s.ring);
        if (list) list.push(i);
        else bySource.set(s.ring, [
            i
        ]);
    }
    for (const { from, to, uses } of edges)for (const use of uses){
        const [a, b] = use.reverse ? [
            to,
            from
        ] : [
            from,
            to
        ];
        const p = points[a], q = points[b];
        if (!p || !q) reject('unknown sweep vertex', 'validation_failed');
        let selected;
        for (const i of bySource.get(use.source) ?? []){
            const s = all[i];
            if ((s.disk ? s.index : undefined) !== use.half || !onSweepSource(s, p) || !onSweepSource(s, q)) continue;
            const t = position(s, p), u = position(s, q);
            if (auditCompare(t, u) >= 0) continue;
            if (s.trim && (auditCompare(t, position(s, s.trim.start)) < 0 || auditCompare(u, position(s, s.trim.end)) > 0)) continue;
            if (selected !== undefined) reject('ambiguous sweep use', 'validation_failed');
            selected = i;
        }
        if (selected === undefined) reject('off-source sweep use', 'validation_failed');
        cuts[selected].add(a).add(b);
    }
}
function checkCutWitnesses(state, atoms, sweep) {
    function visit(id, i) {
        const prior = state[id];
        if (prior < 0) return;
        if (!prior) {
            state[id] = i + 1;
            return;
        }
        const s = atoms[i].source, t = atoms[prior - 1].source;
        const a = s.circle, b = t.circle;
        if (a && b ? a.x * b.w !== b.x * a.w || a.y * b.w !== b.y * a.w : a || b || s.dx * t.dy !== s.dy * t.dx) state[id] = -1;
    }
    for (const [i, atom] of atoms.entries()){
        visit(atom.a, i);
        visit(atom.b, i);
    }
    for (const mark of state)if (mark !== -1) reject(sweep ? 'unjustified sweep vertex' : 'unjustified contact vertex', 'validation_failed');
}
function auditAttempt(all, points, edges, unique, attempt, uses) {
    try {
        return auditContacts(all, points, edges, unique, attempt.replay);
    } catch (error) {
        const d = error instanceof KJValidationError ? error.details : null;
        if (!attempt.replay && d && typeof d === 'object' && 'code' in d && d.code === 'validation_failed' && 'reason' in d && typeof d.reason === 'string' && [
            'missing network contact',
            'unexpected network interval',
            'unresolved contact in open slab',
            'unsplit vertical crossing',
            'unsplit endpoint contact',
            'unsplit interior contact',
            'unsplit vertical interval',
            'unrepresented extremum contact',
            'duplicate vertical interval',
            'overlapping atomic branches'
        ].includes(d.reason)) {
            attempt.failure = error;
            attempt.uses = uses;
        }
        throw error;
    }
}
function auditContacts(all, points, edges, unique, replay = false) {
    for(let i = 1; i < points.length; i++)if (auditCmp(points[i - 1], points[i]) >= 0) reject('unordered network vertices', 'validation_failed');
    function locate(p) {
        let lo = 0, hi = points.length;
        while(lo < hi){
            const mid = lo + hi >>> 1;
            if (auditCmp(points[mid], p) < 0) lo = mid + 1;
            else hi = mid;
        }
        if (lo === points.length || auditCmp(points[lo], p)) reject('missing network contact', 'validation_failed');
        return lo;
    }
    const tips = all.map((e)=>e.trim ? [
            e.trim.start,
            e.trim.end
        ] : [
            at(e.a),
            at(e.b)
        ]);
    const fresh = ()=>tips.map((pair)=>new Set(pair.map(locate)));
    let cuts = fresh();
    const witnesses = new Int32Array(points.length);
    for (const endpoints of cuts)for (const id of endpoints)witnesses[id] = -1;
    let pairs = 0;
    const switchToSweep = Symbol('dense contact product');
    const switchAt = Math.min(contactPairBudget, Math.max(8192, all.length * 32));
    function visit(i, j) {
        const e = all[i], f = all[j];
        if (pairs >= switchAt) throw switchToSweep;
        pairs++;
        const roots = intersections(e, f);
        for (const p of roots ?? [
            ...tips[i],
            ...tips[j]
        ]){
            const onE = auditCovers(e, p), onF = auditCovers(f, p);
            if (!onE || !onF) {
                if (roots && e.trim && f.trim) {
                    if (onE) auditActive(e, p);
                    if (onF) auditActive(f, p);
                }
                continue;
            }
            const onFirst = auditActive(e, p), onSecond = auditActive(f, p);
            if (!onFirst || !onSecond) continue;
            const id = locate(p);
            cuts[i].add(id);
            cuts[j].add(id);
        }
        return roots;
    }
    let hints;
    function junction(lines) {
        if (!hints) {
            const degree = new Uint32Array(points.length), vertices = new Map();
            for (const { from, to } of edges){
                degree[from] = degree[from] + 1;
                degree[to] = degree[to] + 1;
            }
            for (const { from, to, uses } of edges){
                const id = degree[from] >= degree[to] ? from : to;
                for (const { source } of uses){
                    const old = vertices.get(source);
                    if (old === undefined || degree[id] > degree[old]) vertices.set(source, id);
                }
            }
            hints = {
                degree,
                vertices
            };
        }
        const { degree, vertices } = hints;
        let best;
        for (const row of lines){
            const id = vertices.get(all[row.id].ring);
            if (id !== undefined && (best === undefined || degree[id] > degree[best])) best = id;
        }
        return best === undefined ? undefined : points[best];
    }
    let indexed;
    let sweepTips;
    try {
        if (replay) throw switchToSweep;
        if (all.length > directAuditLimit) indexed = indexedAudit(all, cuts, visit, locate, junction);
        else for(let i = 1; i < all.length; i++)for(let j = 0; j < i; j++)visit(i, j);
        if (pairs + (indexed?.equivalentPairs ?? 0) + (indexed?.separatedPairs ?? 0) !== all.length * (all.length - 1) / 2) reject('incomplete contact partition', 'validation_failed');
    } catch (error) {
        if (error !== switchToSweep) throw error;
        cuts = fresh();
        sweepTips = checkSweepTips(all);
        recoverSweepCuts(all, points, edges, cuts);
    }
    const size = points.length;
    const expected = new Map();
    function key(ring, half, a, b) {
        if (!Number.isSafeInteger(ring) || ring < 0 || half !== undefined && half !== 0 && half !== 1 || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= size || b >= size) reject('unexpected network interval', 'validation_failed');
        const id = ((ring * 3 + (half === undefined ? 0 : half + 1)) * size + a) * size + b;
        return Number.isSafeInteger(id) ? id : [
            ring,
            half,
            a,
            b
        ].join(':');
    }
    for (const [i, e] of all.entries()){
        const ordered = Array.from(cuts[i], (id)=>({
                id,
                t: position(e, points[id])
            })).sort((a, b)=>auditCompare(a.t, b.t));
        for(let j = 1; j < ordered.length; j++){
            const a = ordered[j - 1], b = ordered[j];
            const token = key(e.ring, e.disk ? e.index : undefined, a.id, b.id);
            if (auditCompare(a.t, b.t) >= 0 || expected.has(token)) reject('ambiguous network interval', 'validation_failed');
            expected.set(token, chordKey({
                source: e,
                a: a.id,
                b: b.id
            }));
        }
    }
    const uses = expected.size;
    const seen = new Set();
    for (const { from, to, uses: list } of edges){
        let support;
        for (const { source, reverse, half } of list){
            const token = key(source, half, reverse ? to : from, reverse ? from : to);
            const found = expected.get(token);
            if (found === undefined || support !== undefined && support !== found) reject('unexpected network interval', 'validation_failed');
            support = found;
            expected.delete(token);
        }
        const lo = Math.min(from, to), hi = Math.max(from, to);
        const span = support === 'line' && size <= 2 ** 26 ? lo * size + hi : [
            lo,
            hi,
            support
        ].join(':');
        if (support === undefined || seen.has(span)) reject('unmerged network interval', 'validation_failed');
        seen.add(span);
    }
    if (expected.size) reject('missing network interval', 'validation_failed');
    checkEdgeBinding(unique, edges);
    checkCutWitnesses(witnesses, unique, sweepTips !== undefined);
    if (sweepTips !== undefined) return {
        method: 'atom-sweep',
        spans: all.length,
        pairs,
        uses,
        tipTests: sweepTips,
        ...checkSweep(points, unique, position)
    };
    checkSweepTips(all);
    checkSweep(points, unique, position);
    return {
        ...indexed ?? {
            method: 'all-pairs'
        },
        spans: all.length,
        pairs,
        uses
    };
}
function checkEdgeBinding(unique, edges) {
    if (unique.length !== edges.length) reject('edge binding count', 'validation_failed');
    for (const [i, e] of unique.entries()){
        const { from, to, uses: list } = edges[i], s = e.source;
        if (from !== e.a || to !== e.b || !list.some((u)=>!u.reverse && u.source === s.ring && u.half === (s.disk ? s.index : undefined))) reject('edge binding mismatch', 'validation_failed');
    }
}
export async function constructNetwork(curves, options) {
    return (await buildNetwork(curves, options, false)).network;
}
export async function constructAuditedNetwork(curves, options) {
    deepFreeze(curves);
    const { network, audit, embedding } = await buildNetwork(curves, options, true);
    if (!audit || !embedding) reject('missing network contact audit', 'validation_failed');
    return Object.freeze({
        network,
        audit: Object.freeze(audit),
        embedding
    });
}
export async function constructSlabNetwork(curves, options, slabs) {
    deepFreeze(curves);
    const { network, audit, embedding } = await buildNetwork(curves, options, true, slabs);
    if (!audit || !embedding) reject('missing joined contact audit', 'validation_failed');
    return network;
}
async function buildNetwork(curves, options, audited, slabs) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) reject('invalid network options');
    const { maxContactBranches, contactRecovery, ...policy } = options;
    if (contactRecovery === 'grid') {
        try {
            return await buildNetwork(curves, {
                ...policy,
                maxContactBranches,
                contactRecovery: 'adjacent'
            }, audited, slabs);
        } catch (error) {
            if (!exhaustedContact(error)) throw error;
        }
        return await buildTrial(curves, policy, true, {
            grid: true,
            narrowDyadic: true,
            batch: true,
            repair: false,
            choices: [],
            depth: 0,
            coupled: false,
            participants: new Set(),
            released: new Map()
        }, slabs);
    }
    const adjacent = contactRecovery === 'adjacent';
    if (adjacent ? (policy.angularContacts ?? 'support') !== 'support' || (policy.angularWitness ?? 'dyadic') !== 'dyadic' : contactRecovery !== undefined && (contactRecovery !== 'ranked' || policy.angularContacts !== 'occupied' || policy.angularWitness !== 'compact')) reject('invalid contactRecovery');
    if (maxContactBranches !== undefined && maxContactBranches !== 'all' && (!Number.isSafeInteger(maxContactBranches) || maxContactBranches < 1)) reject('invalid maxContactBranches');
    const plan = {
        adjacent,
        batch: true,
        repair: false,
        choices: [],
        depth: 0,
        coupled: false,
        participants: new Set(),
        released: new Map()
    };
    const budget = maxContactBranches ?? Math.min(64, Math.max(1, Math.floor(arrangementSpanLimit / Math.max(1, curves.length))));
    let remaining = budget;
    for(;;){
        plan.depth = 0;
        try {
            return await buildTrial(curves, policy, audited, plan, slabs);
        } catch (error) {
            if (error instanceof RetryDyadicOrder && policy.maxAngularBits === 96 && (policy.angularWitness ?? 'dyadic') === 'dyadic') return await buildTrial(curves, policy, audited, {
                ...plan,
                narrowDyadic: true
            }, slabs);
            if (!exhaustedContact(error) || !plan.coupled || policy.angularContacts !== 'occupied' || policy.angularWitness !== 'compact') throw error;
            if (plan.batch) {
                plan.batch = false;
                plan.repair = true;
                continue;
            }
            if (plan.repair) {
                plan.repair = false;
                continue;
            }
            plan.choices.length = plan.depth;
            while(plan.choices.length && plan.choices[plan.choices.length - 1])plan.choices.pop();
            if (!plan.choices.length) throw error;
            if (remaining !== 'all' && --remaining === 0) {
                if (contactRecovery === 'ranked') {
                    try {
                        return await buildTrial(curves, policy, true, {
                            ranked: true,
                            batch: true,
                            repair: false,
                            choices: [],
                            depth: 0,
                            coupled: false,
                            participants: new Set(),
                            released: new Map()
                        }, slabs);
                    } catch (candidate) {
                        if (!(candidate instanceof RefineAngle) && !exhaustedContact(candidate)) throw candidate;
                    }
                }
                const reason = 'unvisited angular contact branches';
                throw new KJValidationError('Algebraic Boolean refused: ' + reason, {
                    status: 'refused',
                    code: 'precision_exhausted',
                    reason,
                    contactSearch: 'truncated',
                    branchesTried: budget,
                    pendingDepth: plan.choices.length
                });
            }
            plan.choices[plan.choices.length - 1] = true;
        }
    }
}
async function buildTrial(curves, options, audited, plan, slabs) {
    if (!options || typeof options !== 'object' || Array.isArray(options)) reject('invalid network options');
    const { maxAngularBits: limit = 6144, angularWitness = 'dyadic', angularContacts = 'support', maxSubdivisions = arrangementSpanLimit, maxInputSpans: _initial, ...backend } = options;
    if (!Number.isSafeInteger(maxSubdivisions) || maxSubdivisions < 1 || maxSubdivisions > networkSubdivisionCeiling) reject('invalid maxSubdivisions');
    if (angularContacts !== 'support' && angularContacts !== 'occupied') reject('invalid angularContacts');
    if (angularWitness !== 'dyadic' && angularWitness !== 'compact') reject('invalid angularWitness');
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
    ].includes(limit)) reject('invalid maxAngularBits');
    const paths = curves.map((c)=>'center' in c ? c : {
            closed: true,
            vertices: [
                {
                    point: c.start,
                    bulge: c.bulge
                },
                {
                    point: c.end
                }
            ]
        });
    const { inputs, exponent } = sources(paths, false, true);
    const run = await eventRunner(backend);
    const groups = new Map();
    const capacity = slabs ? Math.min(2 ** 25, maxSubdivisions * (slabs.cuts.length + 1 + (slabs.adaptive?.maxExtraCuts ?? 0))) : maxSubdivisions;
    let angularBudget = capacity;
    for (const [i, curve] of curves.entries()){
        if (!('startAngle' in curve)) {
            angularBudget -= inputs[i].length;
            continue;
        }
        const { a, b } = inputs[i][0];
        const key = [
            a.x,
            b.x,
            a.y
        ].join(',');
        const ids = groups.get(key);
        if (ids) ids.push(i);
        else groups.set(key, [
            i
        ]);
    }
    const requested = Object.assign(new Map(), {
        limit,
        compact: angularWitness === 'compact',
        occupied: angularContacts === 'occupied',
        plan
    });
    if (plan.grid && slabs && groups.size) {
        const fixed = gridEventIndex(inputs), append = slabGridEvents(slabs, exponent);
        requested.gridEvents = (host)=>{
            const events = fixed(host);
            append(host, events);
            return events;
        };
    }
    for(;;){
        const rows = inputs.slice(), circles = [];
        let budget = angularBudget;
        for (const ids of groups.values()){
            const id = ids[0];
            let family;
            try {
                family = angularFamily(ids, curves, inputs, rows, requested);
            } catch (error) {
                if (!plan.repair || !plan.participants.has(id) || plan.released.has(id) || !exhaustedContact(error) || !requested.obstacles?.delete(id)) throw error;
                plan.released.set(id, plan.released.size);
                family = angularFamily(ids, curves, inputs, rows, requested);
            }
            budget -= family.count;
            circles.push(family.angles);
        }
        if (budget < 0) reject('subdivision budget', 'unsupported_geometry');
        const all = rows.flat();
        if (all.length > capacity) reject('network exceeds ' + capacity + ' spans', 'unsupported_geometry');
        const checkPolicies = ()=>{
            const inspect = (owner)=>{
                if (owner.occupied !== (angularContacts === 'occupied') || owner.compact !== (angularWitness === 'compact') || owner.grid !== !!plan.grid || owner.adjacent !== !!plan.adjacent) reject('changed angular owner policy', 'validation_failed');
            };
            for (const owner of circles)inspect(owner);
            for (const e of all)if (e.trim) inspect(e.trim.owner);
        };
        if (audited) checkPolicies();
        if (plan.ranked && !recoverContacts(all, limit)) reject('no ranked proposal', 'precision_exhausted');
        if (audited) checkSourceBinding(curves, exponent, all);
        const confirmMotion = audited && checkSourceMotion(curves, exponent, all);
        const { unique, copies } = uniqueSources(all);
        try {
            if (circles.length) {
                checkTrimSupports(all, undefined, all, undefined, plan);
                boundTrims(unique);
                materializeCuts(unique);
            }
            const recount = slabs ? slabLedger(slabs, exponent, maxSubdivisions, unique, copies) : undefined;
            const attempt = {
                uses: 0,
                replay: false
            };
            let result;
            try {
                const { atoms, points } = unique.length ? partition(unique, tree(unique), exponent, run, false, true, copies, capacity, recount, false, audited ? attempt : undefined) : {
                    atoms: [],
                    points: []
                };
                if (audited) checkRepresentatives(curves, exponent, all, unique, copies);
                result = finishNetwork(curves, exponent, circles, atoms, points, copies, audited ? all : undefined, unique, capacity, attempt);
            } catch (error) {
                if (!audited || !attempt.failure || error !== attempt.failure) throw error;
                for (const e of unique)e.cuts = e.trim ? [
                    e.trim.start,
                    e.trim.end
                ] : [
                    at(e.a),
                    at(e.b)
                ];
                const ledger = slabs ? slabLedger(slabs, exponent, maxSubdivisions, unique, copies) : undefined;
                const fresh = partition(unique, tree(unique), exponent, run, false, true, copies, capacity, ledger, true);
                let expanded = fresh.capacity;
                for (const [source, list] of copies)expanded += (source.cuts.length - 1) * list.length;
                if (expanded <= attempt.uses) throw error;
                if (attempt.reserved) checkReservations(unique, attempt.reserved, true);
                checkRepresentatives(curves, exponent, all, unique, copies);
                result = finishNetwork(curves, exponent, circles, fresh.atoms, fresh.points, copies, all, unique, capacity, {
                    uses: 0,
                    replay: true
                });
                if (result.audit?.method !== 'atom-sweep' || result.audit.uses !== expanded) throw error;
            }
            if (audited) {
                checkPolicies();
                const expected = angularContacts === 'occupied' && groups.size ? 'occupied' : undefined;
                if (result.network.angularContacts !== expected || result.network.angleBounds?.some((b)=>b.bits > limit || (b.startBits ?? 0) > limit || (b.endBits ?? 0) > limit)) reject('changed angular policy', 'validation_failed');
            }
            if (confirmMotion) confirmMotion(result.network.angleBounds);
            return result;
        } catch (error) {
            if (plan.ranked || !(error instanceof RefineAngle)) throw error;
            if (plan.repair && error instanceof CoupledRefinement && plan.released.has(error.group) && plan.released.has(error.alternate.group)) {
                boundTrims(unique);
                repairContacts(all, unique, requested, error, groups, curves, inputs);
            } else {
                requestPrecision(requested, error);
                boundTrims(unique);
                checkTrimSupports(all, requested, unique);
            }
            for (const list of inputs)for (const e of list)e.cuts = [
                at(e.a),
                at(e.b)
            ];
        }
    }
}
export function freezeNetwork(g) {
    deepFreeze(g.sources);
    for (const p of g.points)Object.freeze(p);
    for (const e of g.edges){
        for (const u of e.uses)Object.freeze(u);
        Object.freeze(e.uses);
        Object.freeze(e);
    }
    for (const w of g.walks)Object.freeze(w);
    for (const f of g.faces){
        Object.freeze(f.holes);
        Object.freeze(f);
    }
    if (g.angleBounds) {
        for (const b of g.angleBounds)Object.freeze(b);
        Object.freeze(g.angleBounds);
    }
    Object.freeze(g.points);
    Object.freeze(g.edges);
    Object.freeze(g.walks);
    Object.freeze(g.faces);
    return Object.freeze(g);
}
function finishNetwork(curves, exponent, circles, atoms, points, copies, auditSources, elected, spanLimit = arrangementSpanLimit, attempt = {
    uses: 0,
    replay: false
}) {
    const binding = auditSources ? bindAtoms(curves, exponent, auditSources, elected, points) : undefined;
    let uses = 0;
    const unique = [], edges = [];
    const candidates = new Map();
    for (const s of atoms){
        const key = Math.min(s.a, s.b) * points.length + Math.max(s.a, s.b);
        let group = candidates.get(key);
        if (typeof group === 'number') {
            group = new Map([
                [
                    chordKey(unique[group]),
                    group
                ]
            ]);
            candidates.set(key, group);
        }
        const support = group ? chordKey(s) : '';
        let i = group?.get(support);
        if (i === undefined) {
            i = unique.length;
            unique.push({
                source: s.source,
                a: s.a,
                b: s.b,
                reverse: false
            });
            edges.push({
                from: s.a,
                to: s.b,
                uses: []
            });
            if (group === undefined) candidates.set(key, i);
            else group.set(support, i);
        }
        binding?.add(s, i);
        const edge = edges[i];
        const append = (curve, flipped)=>{
            if (++uses > spanLimit) reject('subdivision budget', 'unsupported_geometry');
            const use = {
                source: curve.ring,
                reverse: s.a !== edge.from !== flipped
            };
            const row = curve.disk ? {
                ...use,
                half: curve.index
            } : use;
            if (edge.uses.length) edge.uses.push(row);
            else edge.uses = [
                row
            ];
        };
        append(s.source, false);
        for (const copy of copies.get(s.source) ?? [])append(copy.curve, copy.flipped);
    }
    candidates.clear();
    if (copies.size) for (const e of edges)e.uses.sort((a, b)=>a.source - b.source);
    const checkedPoints = auditSources ? points.map((p)=>Object.freeze(p)) : undefined;
    const audit = auditSources ? auditAttempt(auditSources, points, edges, unique, attempt, uses) : undefined;
    const { walks, owner } = networkWalks(unique, points);
    const faces = networkFaces(unique, points, walks, owner);
    const angleBounds = circles.flatMap((angles)=>angles.evidence((p)=>{
            let low = 0, high = points.length;
            while(low < high){
                const mid = low + high >>> 1;
                if (cmp(points[mid], p) < 0) low = mid + 1;
                else high = mid;
            }
            if (low === points.length || cmp(points[low], p)) reject('missing ARC endpoint', 'validation_failed');
            return low;
        })).sort((a, b)=>a.source - b.source);
    const network = freezeNetwork({
        schema: 'kjdraw.algebraic-network.v1',
        sources: curves,
        exponent,
        ...angleBounds.length ? {
            angleBounds
        } : {},
        ...circles[0]?.occupied ? {
            angularContacts: 'occupied'
        } : {},
        points: points.map(encode),
        edges,
        walks,
        faces
    });
    if (audit && (network.edges !== edges || network.walks !== walks || network.faces !== faces || network.exponent !== exponent)) reject('changed network topology', 'validation_failed');
    if (audit && checkedPoints) {
        if (network.schema !== 'kjdraw.algebraic-network.v1' || points.length !== checkedPoints.length || checkedPoints.some((p, i)=>p !== points[i])) reject('changed network geometry', 'validation_failed');
        checkEdgeBinding(unique, network.edges);
    }
    const embedding = audit ? checkEmbedding(points, unique, walks, faces, position) : undefined;
    binding?.finish(unique);
    if (audit) checkDirectedCover(network, curves, points);
    return {
        network,
        audit,
        embedding
    };
}
export function fillNetwork(network, operation, operands) {
    const { edges, faces, walks, points } = network;
    const left = new Int32Array(edges.length * 2).fill(-1);
    const next = new Int32Array(left.length);
    const delta = new Int32Array(left.length);
    const balance = new Int32Array(points.length * 2);
    const boundaries = faces.map(({ shell, holes })=>shell === null ? holes : [
            shell,
            ...holes
        ]);
    for (const [face, ids] of boundaries.entries())for (const id of ids){
        const walk = walks[id];
        for(let i = 0; i < walk.length; i++){
            const d = walk[i];
            if (left[d] !== -1) reject('repeated network dart', 'validation_failed');
            left[d] = face;
            next[d] = walk[(i + 1) % walk.length];
        }
    }
    if (left.includes(-1)) reject('missing network dart', 'validation_failed');
    for (const [i, edge] of edges.entries()){
        for (const use of edge.uses){
            const k = use.source < operands[0].count ? 0 : 1;
            const sign = use.reverse ? -1 : 1;
            delta[2 * i + k] += sign;
            balance[2 * edge.from + k] += sign;
            balance[2 * edge.to + k] -= sign;
        }
    }
    const gap = balance.findIndex((n)=>n !== 0);
    if (gap >= 0) reject('open directed chain in operand ' + (gap & 1) + ' at vertex ' + (gap >> 1));
    const winding = new Int32Array(2 * faces.length);
    const seen = new Uint8Array(faces.length);
    const queue = [
        0
    ];
    seen[0] = 1;
    for(let i = 0; i < queue.length; i++){
        const f = queue[i];
        for (const id of boundaries[f])for (const d of walks[id]){
            const other = left[d ^ 1];
            for(let k = 0; k < 2; k++){
                const n = winding[2 * f + k] + (d & 1 ? 1 : -1) * delta[(d & ~1) + k];
                if (seen[other] && winding[2 * other + k] !== n) reject('inconsistent face winding', 'validation_failed');
                winding[2 * other + k] = n;
            }
            if (!seen[other]) {
                seen[other] = 1;
                queue.push(other);
            }
        }
    }
    if (queue.length !== faces.length) reject('disconnected face adjacency', 'validation_failed');
    const inside = (n, k)=>operands[k].fillRule === 'nonzero' ? n !== 0 : !!(n & 1);
    const filled = new Uint8Array(faces.length);
    const filledFaces = [];
    for(let i = 1; i < faces.length; i++){
        const a = inside(winding[2 * i], 0), b = inside(winding[2 * i + 1], 1);
        if (booleanValue(operation, a, b)) {
            filled[i] = 1;
            filledFaces.push(i);
        }
    }
    const darts = [], links = new Int32Array(left.length).fill(-1);
    for(let d = 0; d < left.length; d++)if (filled[left[d]] && !filled[left[d ^ 1]]) {
        links[d] = darts.length;
        darts.push(d);
    }
    const successor = new Int32Array(darts.length);
    let remaining = left.length;
    const directed = darts.map((d, i)=>{
        let out = next[d];
        while(filled[left[out ^ 1]]){
            if (--remaining < 0) reject('interior seam cycle', 'validation_failed');
            out = next[out ^ 1];
        }
        successor[i] = links[out];
        const { from, to } = edges[d >> 1];
        return d & 1 ? {
            from: to,
            to: from
        } : {
            from,
            to
        };
    });
    const loops = simpleLoops(directed, successor).map((loop)=>loop.map((i)=>darts[i]));
    return deepFreeze({
        schema: 'kjdraw.algebraic-network-region.v1',
        operation,
        operands,
        network,
        filledFaces,
        loops
    });
}
