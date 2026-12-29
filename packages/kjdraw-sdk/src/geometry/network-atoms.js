// Generated from network-atoms.ts by scripts/build-typescript.mjs. Do not edit directly.
import { compare, radical } from './network-order.js';
import './arc-certificate.js';
import { checkSourceBinding } from './network-source.js';
import { KJValidationError } from '../errors.js';
function fail(reason) {
    throw new KJValidationError('Network atom refused: ' + reason, {
        status: 'refused',
        code: 'validation_failed',
        reason
    });
}
function endpoint(s, p, end) {
    if (!s.trim) {
        const a = end ? s.b : s.a;
        return !radical(p.x - p.w * a.x, p.u, p.r) && !radical(p.y - p.w * a.y, p.v, p.r);
    }
    const t = end ? s.trim.end : s.trim.start;
    return !compare({
        a: p.x,
        b: p.u,
        w: p.w,
        r: p.r
    }, {
        a: t.x,
        b: t.u,
        w: t.w,
        r: t.r
    }) && !compare({
        a: p.y,
        b: p.v,
        w: p.w,
        r: p.r
    }, {
        a: t.y,
        b: t.v,
        w: t.w,
        r: t.r
    });
}
function matches(first, s) {
    const reverse = first.a === s.b;
    if (reverse ? first.b !== s.a : first.a !== s.a || first.b !== s.b) return false;
    const a = first.source, b = s.source, c = a.circle, d = b.circle;
    if (!c || !d) return !c && !d && a.dx * b.dx + a.dy * b.dy < 0n === reverse;
    return c.x * d.w === d.x * c.w && c.y * d.w === d.y * c.w && a.m < 0n !== b.m < 0n === reverse;
}
export function bindAtoms(curves, exponent, all, elected, points) {
    const owners = elected.slice();
    const last = new Map(owners.map((s, i)=>[
            s,
            {
                i,
                end: -1
            }
        ]));
    const pages = [];
    const size = 4096;
    let count = 0;
    function add(atom, id) {
        const { source: s, a, b } = atom, prev = last.get(s);
        if (!Number.isSafeInteger(id) || id < 0 || id > count || !Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b < 0 || a >= points.length || b >= points.length) fail('invalid atom index');
        if (prev === undefined) fail('foreign atom source');
        const p = points[a], q = points[b];
        if (!p || !q || a === b || atom.reverse !== false) fail('invalid directed atom');
        if (prev.end < 0 ? !endpoint(s, p, false) : a !== prev.end) fail('broken atom chain');
        prev.end = b;
        const slot = id % size, offset = 3 * slot;
        if (id === count && slot === 0) pages.push(new Uint32Array(3 * size));
        const page = pages[Math.floor(id / size)];
        if (id < count) {
            const first = {
                source: owners[page[offset]],
                a: page[offset + 1],
                b: page[offset + 2]
            };
            if (!matches(first, atom)) fail('different merged atom');
        } else {
            page[offset] = prev.i;
            page[offset + 1] = a;
            page[offset + 2] = b;
            count++;
        }
    }
    function finish(selected) {
        checkSourceBinding(curves, exponent, all);
        for (const [s, { end: id }] of last){
            if (id < 0 || !endpoint(s, points[id], true)) fail('incomplete atom chain');
        }
        if (count !== selected.length) fail('missing selected atom');
        for (const [i, atom] of selected.entries()){
            const page = pages[Math.floor(i / size)], offset = 3 * (i % size);
            if (atom.source !== owners[page[offset]] || atom.a !== page[offset + 1] || atom.b !== page[offset + 2] || atom.reverse !== false) fail('changed selected atom');
        }
    }
    return {
        add,
        finish
    };
}
