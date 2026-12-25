// Generated from disk-validation.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from '../errors.js';
const TAU = 2 * Math.PI;
const GRID = 2 ** 208;
function disk(input) {
    const [a, b] = input.vertices;
    if (!input.closed || input.vertices.length !== 2 || !a || !b || a.bulge !== 1 && a.bulge !== -1 || a.bulge !== b.bulge) return;
    const [x, y] = a.point;
    const [u, v] = b.point;
    if (![
        x,
        y,
        u,
        v
    ].every((c)=>Math.abs(c) <= 1e9 && Number.isInteger(c * GRID))) return;
    const ax = BigInt(x * GRID), ay = BigInt(y * GRID);
    const bx = BigInt(u * GRID), by = BigInt(v * GRID);
    const rr = (ax - bx) ** 2n + (ay - by) ** 2n;
    if (!rr) return;
    return {
        x: ax + bx,
        y: ay + by,
        rr,
        r: Math.sqrt(Number(rr)) / (2 * GRID),
        localX: (p)=>(p - x + (p - u)) / 2,
        localY: (p)=>(p - y + (p - v)) / 2
    };
}
function segment(a) {
    return Math.abs(a) < 0.01 ? a ** 3 * (2 / 3 - a * a * (2 / 15 - a * a * 4 / 315)) : a - Math.sin(a) * Math.cos(a);
}
function expected(operation, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const dd = dx * dx + dy * dy;
    const q = dd - a.rr - b.rr;
    const discriminant = 4n * a.rr * b.rr - q * q;
    const parts = [];
    const add = (source, start = 0, sweep = TAU)=>parts.push({
            source,
            x: 0,
            y: 0,
            r: source.r,
            start,
            sweep
        });
    let shared = 0, holes = 0;
    if (discriminant > 0n) {
        const h = Math.sqrt(Number(discriminant));
        const alpha = Math.atan2(h, Number(dd + a.rr - b.rr));
        const beta = Math.atan2(h, Number(dd + b.rr - a.rr));
        const phi = Math.atan2(Number(dy), Number(dx));
        shared = a.r ** 2 * segment(alpha) + b.r ** 2 * segment(beta);
        if (operation === 'intersection') add(a, phi - alpha, 2 * alpha);
        else add(a, phi + alpha, TAU - 2 * alpha);
        if (operation === 'union') add(b, phi + Math.PI + beta, TAU - 2 * beta);
        else if (operation === 'difference') add(b, phi + Math.PI + beta, -2 * beta);
        else add(b, phi + Math.PI - beta, 2 * beta);
    } else if (q > 0n) {
        if (operation !== 'intersection') add(a);
        if (operation === 'union') add(b);
    } else {
        const [small, large] = a.rr <= b.rr ? [
            a,
            b
        ] : [
            b,
            a
        ];
        shared = Math.PI * small.r ** 2;
        if (operation === 'union') add(large);
        else if (operation === 'intersection') add(small);
        else if (a.rr > b.rr) {
            add(a);
            add(b, 0, -TAU);
            holes = 1;
        }
    }
    const area = operation === 'intersection' ? shared : Math.PI * a.r ** 2 + (operation === 'union' ? Math.PI * b.r ** 2 : 0) - shared;
    return {
        parts,
        area,
        holes,
        rings: discriminant > 0n ? 1 : parts.length
    };
}
function refuse(reason) {
    throw new KJValidationError('Disk Boolean validation failed: ' + reason, {
        status: 'refused',
        code: 'validation_failed'
    });
}
function edgesOf(ring) {
    if (!ring.closed || ring.vertices.length < 2) refuse('invalid ring');
    return ring.vertices.map(({ point: [x, y], bulge: k }, i)=>{
        if (!k || !Number.isFinite(k) || Math.abs(k) > 1e6) refuse('invalid native arc');
        const [u, v] = ring.vertices[(i + 1) % ring.vertices.length].point;
        const dx = u - x, dy = v - y;
        const factor = (1 / k - k) / 4;
        const ox = dx / 2 - dy * factor, oy = dy / 2 + dx * factor;
        const r = Math.hypot(ox, oy);
        if (!(r > 0 && Number.isFinite(r))) refuse('degenerate arc');
        return {
            x,
            y,
            dx,
            dy,
            ox,
            oy,
            r,
            start: Math.atan2(-oy, -ox),
            sweep: 4 * Math.atan(k)
        };
    });
}
function point(a, t) {
    const f = a.start + a.sweep * t;
    return {
        x: a.x + a.r * Math.cos(f),
        y: a.y + a.r * Math.sin(f)
    };
}
function distance(p, a) {
    const x = p.x - a.x, y = p.y - a.y;
    const angle = (Math.sign(a.sweep) * (Math.atan2(y, x) - a.start) + 2 * TAU) % TAU;
    if (angle <= Math.abs(a.sweep)) return Math.abs(Math.hypot(x, y) - a.r);
    const u = point(a, 0), v = point(a, 1);
    return Math.min(Math.hypot(p.x - u.x, p.y - u.y), Math.hypot(p.x - v.x, p.y - v.y));
}
function probe(source, targets) {
    let worst = 0;
    for(let i = 0; i <= 16; i++){
        const p = point(source, i / 16);
        let best = Infinity;
        for (const target of targets){
            if (target.sweep * source.sweep > 0) best = Math.min(best, distance(p, target));
        }
        worst = Math.max(worst, best);
    }
    return worst;
}
export function checkDiskBoolean(operation, inputs, output, area, tolerance) {
    if (operation === 'offset' || inputs.length !== 2 || !(tolerance > 0 && Number.isFinite(tolerance))) return;
    const a = disk(inputs[0]), b = disk(inputs[1]);
    if (!a || !b) return;
    const truth = expected(operation, a, b);
    if (output.length !== truth.rings || output.filter((r)=>r.hole).length !== truth.holes) refuse('ring roles');
    const checksPassed = [
        'disk-exact-relation',
        'disk-ring-roles',
        'disk-analytic-area'
    ];
    if (!output.length) {
        if (area !== 0) refuse('nonzero empty area');
        return {
            checksPassed,
            maxObservedError: 0
        };
    }
    const radius = Math.max(a.r, b.r);
    const roundoff = 64 * Number.EPSILON * radius;
    const budget = 2 * TAU * (a.r + b.r) * (tolerance + roundoff);
    if (!(area > 0 && Math.abs(area - truth.area) <= budget)) refuse('analytic area');
    let integrated = 0, perimeter = 0;
    const edges = output.flatMap((ring)=>{
        const segments = edgesOf(ring);
        const { x, y } = segments[0];
        let sum = 0, length = 0;
        for (const edge of segments){
            length += edge.r * Math.abs(edge.sweep);
            sum += ((edge.x - x) * edge.dy - (edge.y - y) * edge.dx) / 2 + edge.r ** 2 * segment(edge.sweep / 2);
        }
        integrated += sum;
        perimeter += length;
        const ringBudget = 2 * length * (tolerance + roundoff);
        if (!(Math.abs(sum - ring.area) <= ringBudget && (ring.hole ? sum < 0 && ring.area < 0 : sum > 0 && ring.area > 0))) refuse('ring area');
        return segments;
    });
    if (!(Math.abs(integrated - truth.area) <= budget && Math.abs(output.reduce((sum, ring)=>sum + ring.area, 0) - area) <= budget)) refuse('total area');
    const expectedLength = truth.parts.reduce((sum, arc)=>sum + arc.r * Math.abs(arc.sweep), 0);
    if (!(Math.abs(perimeter - expectedLength) <= 4 * edges.length * (tolerance + roundoff))) refuse('arc length');
    const forward = edges.map(()=>Infinity);
    let reverse = 0;
    for (const part of truth.parts){
        const arcs = edges.map((edge)=>({
                ...edge,
                x: part.source.localX(edge.x) + edge.ox,
                y: part.source.localY(edge.y) + edge.oy
            }));
        reverse = Math.max(reverse, probe(part, arcs));
        arcs.forEach((arc, i)=>{
            forward[i] = Math.min(forward[i], probe(arc, [
                part
            ]));
        });
    }
    const maxObservedError = forward.reduce((max, d)=>Math.max(max, d), reverse);
    if (!(maxObservedError <= tolerance + roundoff)) refuse('sampled boundary distance');
    if (roundoff > tolerance || maxObservedError > tolerance) return;
    checksPassed.push('disk-integrated-area', 'disk-arc-length', 'disk-boundary-probes', 'disk-reverse-probes');
    return {
        checksPassed,
        maxObservedError
    };
}
