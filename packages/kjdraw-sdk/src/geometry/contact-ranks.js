// Generated from contact-ranks.ts by scripts/build-typescript.mjs. Do not edit directly.
const limit = 65536;
const exhausted = Symbol();
function accepts(budget, test, n, d) {
    if (--budget.tests < 0) throw exhausted;
    const yes = test(n, d);
    if (typeof yes !== 'boolean') throw exhausted;
    return yes;
}
function first(D, test, length, budget) {
    if (D < 2n) return;
    if (accepts(budget, test, 1n, D)) return {
        a: 0n,
        b: 1n,
        c: 1n,
        d: D,
        length
    };
    if (!accepts(budget, test, D - 1n, D)) return;
    let a = 0n, b = 1n, c = 1n, d = 1n;
    while(b + d <= D){
        const right = accepts(budget, test, a + c, b + d);
        const cap = right ? (D - d) / b : (D - b) / d;
        const same = (k)=>right ? accepts(budget, test, c + k * a, d + k * b) : !accepts(budget, test, a + k * c, b + k * d);
        let lo = 1n, hi = 2n;
        while(hi <= cap && same(hi)){
            lo = hi;
            hi *= 2n;
        }
        if (hi > cap) hi = cap + 1n;
        while(lo + 1n < hi){
            const k = lo + hi >> 1n;
            if (same(k)) lo = k;
            else hi = k;
        }
        if (right) {
            c += lo * a;
            d += lo * b;
        } else {
            a += lo * c;
            b += lo * d;
        }
    }
    return {
        a,
        b,
        c,
        d,
        length
    };
}
function compareSeed(x, y) {
    const diff = x.c * y.d - y.c * x.d;
    return diff < 0n ? -1 : diff > 0n ? 1 : 0;
}
function candidates(D, seeds, budget) {
    seeds.sort(compareSeed);
    const out = [];
    let i = 0, remaining = 0, site;
    while(i < seeds.length || remaining){
        if (!remaining) site = seeds[i];
        const { a, b, c, d } = site;
        if (c === d) break;
        while(i < seeds.length && !compareSeed(site, seeds[i]))remaining = Math.max(remaining, seeds[i++].length);
        if (--budget.sites < 0) throw exhausted;
        out.push([
            c,
            d
        ]);
        if (--remaining) {
            const k = (D + b) / d;
            site = {
                a: c,
                b: d,
                c: k * c - a,
                d: k * d - b,
                length: remaining
            };
        }
    }
    return out;
}
function boundary(sites, test, lower, budget) {
    let lo = 0, hi = sites.length;
    while(lo < hi){
        const mid = lo + hi >>> 1;
        if (accepts(budget, test, ...sites[mid]) === lower) hi = mid;
        else lo = mid + 1;
    }
    return lower ? lo : lo - 1;
}
function graph(initial) {
    const allocate = (n)=>new Int32Array(Math.max(16, n));
    let size = initial, count = 0, head = allocate(size), tail = allocate(size);
    let next = allocate(size), to = allocate(size);
    function grow(old) {
        const copy = allocate(old.length * 2);
        copy.set(old);
        return copy;
    }
    function auxiliary() {
        if (size >= 524288) throw exhausted;
        if (size + 2 > head.length) {
            head = grow(head);
            tail = grow(tail);
        }
        size += 2;
        return size - 2;
    }
    function edge(a, b) {
        if (++count >= 1048576) throw exhausted;
        if (count === next.length) {
            next = grow(next);
            to = grow(to);
        }
        to[count] = b;
        if (head[a]) next[tail[a]] = count;
        else head[a] = count;
        tail[a] = count;
    }
    function imply(a, b) {
        edge(a, b);
        if (a !== (b ^ 1)) edge(b ^ 1, a ^ 1);
    }
    function components() {
        const seen = new Uint8Array(size), stack = allocate(size), cursor = allocate(size);
        const order = allocate(size), result = allocate(size);
        let end = 0, id = 0;
        for(let root = 0; root < size; root++){
            if (seen[root]) continue;
            let top = 0;
            stack[0] = root;
            cursor[0] = head[root];
            seen[root] = 1;
            while(top >= 0){
                const e = cursor[top];
                if (!e) {
                    order[end++] = stack[top--];
                    continue;
                }
                cursor[top] = next[e];
                const w = to[e];
                if (seen[w]) continue;
                seen[w] = 1;
                stack[++top] = w;
                cursor[top] = head[w];
            }
        }
        while(end){
            const root = order[--end];
            if (result[root]) continue;
            result[root] = ++id;
            let top = 0;
            stack[0] = root;
            while(top >= 0){
                const v = stack[top--];
                for(let e = head[v ^ 1]; e; e = next[e]){
                    const w = to[e] ^ 1;
                    if (result[w]) continue;
                    result[w] = id;
                    stack[++top] = w;
                }
            }
        }
        return result;
    }
    return {
        auxiliary,
        imply,
        components
    };
}
function connect(events, g) {
    function merge(start, end) {
        if (end - start < 2) return events.slice(start, end);
        const mid = start + end >>> 1;
        const left = merge(start, mid), right = merge(mid, end), result = [];
        let i = 0, j = 0, head = -1;
        while(i < left.length || j < right.length){
            if (j === right.length || i < left.length && left[i].key <= right[j].key) {
                const x = left[i++];
                if (x.lower && head >= 0) g.imply(x.id, head);
                result.push(x);
            } else {
                const y = right[j++];
                if (!y.lower && i < left.length) {
                    const node = g.auxiliary();
                    if (head >= 0) g.imply(node, head);
                    g.imply(node, y.id ^ 1);
                    head = node;
                }
                result.push(y);
            }
        }
        return result;
    }
    events.sort((a, b)=>a.pos - b.pos || Number(b.lower) - Number(a.lower));
    merge(0, events.length);
}
function solve({ D, rows, chains, clauses }) {
    const n = rows.length;
    if (D < 1n || D > 1n << 24576n || n > limit || chains.length > limit || clauses.length > limit) return;
    const weight = Math.ceil(D.toString(2).length / 128);
    const budget = {
        sites: Math.min(limit, Math.floor(262144 / weight)),
        tests: Math.floor(4194304 / weight)
    };
    const valid = (i)=>Number.isInteger(i) && i >= 0 && i < n;
    const group = new Int32Array(n).fill(-1), pos = new Int32Array(n);
    const paths = [];
    for (const chain of chains){
        if (chain.length > n) return;
        for (const [k, i] of chain.entries()){
            if (!valid(i) || group[i] !== -1) return;
            group[i] = paths.length;
            pos[i] = k;
        }
        if (chain.length) paths.push(chain);
    }
    const lower = [];
    for (const [i, row] of rows.entries()){
        if (group[i] === -1) {
            group[i] = paths.length;
            paths.push([
                i
            ]);
        }
        lower.push([
            row.lo
        ]);
    }
    for (const clause of clauses){
        if (clause.length < 1 || clause.length > 2) return;
        for (const [i, op, test] of clause){
            if (!valid(i) || op !== 'le' && op !== 'ge') return;
            if (op === 'ge') lower[i].push(test);
        }
    }
    const sites = [], ranks = new Int32Array(n), low = new Int32Array(n), high = new Int32Array(n);
    for (const path of paths){
        const seeds = [], used = new Set();
        for (const [k, i] of path.entries())for (const test of lower[i]){
            if (used.has(test)) continue;
            used.add(test);
            const seed = first(D, test, path.length - k, budget);
            if (seed) seeds.push(seed);
        }
        const table = candidates(D, seeds, budget);
        if (table.length < path.length) return;
        let prefix = -1;
        for (const i of path){
            sites[i] = table;
            const row = rows[i];
            const l = boundary(table, row.lo, true, budget), h = boundary(table, row.hi, false, budget);
            ranks[i] = l;
            prefix = Math.max(prefix, l - pos[i]);
            low[i] = prefix;
            high[i] = h - pos[i];
            if (prefix > high[i]) return;
        }
        for(let k = path.length - 2; k >= 0; k--){
            const i = path[k];
            high[i] = Math.min(high[i], high[path[k + 1]]);
        }
    }
    const size = clauses.length * 2, g = graph(size), terms = [];
    const events = new Map();
    for(let id = 0; id < size; id++){
        const t = clauses[id >> 1][id & 1];
        if (!t) {
            g.imply(id, id ^ 1);
            continue;
        }
        const [i, op, test] = t, isLower = op === 'ge';
        const bound = boundary(sites[i], test, isLower, budget), key = bound - pos[i];
        terms[id] = {
            i,
            lower: isLower,
            bound
        };
        if (isLower ? key > high[i] : key < low[i]) {
            g.imply(id, id ^ 1);
            continue;
        }
        if (isLower ? key <= low[i] : key >= high[i]) continue;
        const chain = group[i];
        let list = events.get(chain);
        if (!list) events.set(chain, list = []);
        list.push({
            id,
            pos: pos[i],
            lower: isLower,
            key
        });
    }
    for (const list of events.values())connect(list, g);
    const component = g.components();
    for(let id = 0; id < size; id += 2){
        if (component[id] === component[id + 1]) return;
        const term = terms[id + Number(component[id] < component[id + 1])];
        if (!term) return;
        if (term.lower && term.bound > ranks[term.i]) ranks[term.i] = term.bound;
    }
    const output = [];
    for (const path of paths){
        let rank = -1, previous;
        for (const i of path){
            rank = Math.max(rank + 1, ranks[i]);
            const point = sites[i][rank];
            if (!point) return;
            const [a, b] = point;
            if (a <= 0n || a >= b || b > D || previous && previous[0] * b >= previous[1] * a) return;
            if (!accepts(budget, rows[i].lo, a, b) || !accepts(budget, rows[i].hi, a, b)) return;
            output[i] = previous = point;
        }
    }
    for (const clause of clauses){
        if (!clause.some(([i, , test])=>accepts(budget, test, ...output[i]))) return;
    }
    return output;
}
export function solveContactRanks(input) {
    try {
        return solve(input);
    } catch (error) {
        if (error !== exhausted) throw error;
        return;
    }
}
