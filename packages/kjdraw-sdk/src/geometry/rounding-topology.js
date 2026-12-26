// Generated from rounding-topology.ts by scripts/build-typescript.mjs. Do not edit directly.
const coordinateLimit = 1n << 8192n;
const subtract = (a, b)=>[
        a[0] - b[0],
        a[1] - b[1]
    ];
const cross = (a, b)=>a[0] * b[1] - a[1] * b[0];
const dot = (a, b)=>a[0] * b[0] + a[1] * b[1];
function controls([u, v], [w, z], product) {
    return [
        2n * product(u, w),
        product(u, z) + product(v, w),
        2n * product(v, z)
    ];
}
function positive(a, b, c) {
    return a > 0n && c > 0n && (b >= 0n || a * c > b * b);
}
function nonzero(a, b, c) {
    return positive(a, b, c) || positive(-a, -b, -c);
}
function separated([a, b, c], [d, e, f]) {
    if (nonzero(a, b, c) || positive(d, e, f)) return true;
    if (!a && d <= 0n || !c && f <= 0n) return false;
    if (!a && !c) return b !== 0n;
    if (!c) [a, c, d, f] = [
        c,
        a,
        f,
        d
    ];
    if (c < 0n) {
        a = -a;
        b = -b;
        c = -c;
    }
    const p = c * d - f * a, q = 2n * (c * e - f * b);
    if (p <= 0n && q <= 0n) return false;
    if (p >= 0n && q >= 0n) return true;
    const u = q < 0n ? -q : q, v = p < 0n ? -p : p;
    const left = a * u + b * v, right = b * u + c * v;
    const cut = u * left + v * right;
    return p < 0n ? nonzero(a, left, cut) : nonzero(cut, right, c);
}
export function checkRoundingTopology(source, target, edges, conflict) {
    if (!Array.isArray(source) || !Array.isArray(target) || !Array.isArray(edges)) return 'invalid-input';
    const count = source.length;
    if (count !== target.length) return 'vertex-count';
    if (count > 64 || edges.length > 128) return 'topology-budget';
    for (const points of [
        source,
        target
    ]){
        for (const p of points){
            if (!Array.isArray(p) || p.length !== 2) return 'invalid-point';
            for (const x of p){
                if (typeof x !== 'bigint') return 'invalid-point';
                if (x <= -coordinateLimit || x >= coordinateLimit) return 'topology-budget';
            }
        }
    }
    const neighbors = Array.from({
        length: count
    }, ()=>[]);
    const valid = (i)=>Number.isInteger(i) && i >= 0 && i < count;
    for (const edge of edges){
        if (!edge || !valid(edge.from) || !valid(edge.to) || edge.from === edge.to) return 'invalid-edge';
        neighbors[edge.from].push(edge.to);
        neighbors[edge.to].push(edge.from);
    }
    function ray(i, j) {
        return [
            subtract(source[j], source[i]),
            subtract(target[j], target[i])
        ];
    }
    for(let i = 0; i < count; i++){
        for(let j = 0; j < i; j++){
            const [u, v] = ray(i, j);
            if (cross(u, v) === 0n && dot(u, v) <= 0n) {
                conflict?.([
                    i,
                    j
                ]);
                return 'vertex-collision';
            }
        }
    }
    for(let i = 0; i < count; i++){
        const incident = neighbors[i].map((j)=>ray(i, j));
        for(let j = 0; j < incident.length; j++){
            for(let k = 0; k < j; k++){
                const area = controls(incident[j], incident[k], cross);
                if (area[0] === 0n ? area[1] !== 0n || area[2] !== 0n : !nonzero(...area)) {
                    conflict?.([
                        i,
                        neighbors[i][j],
                        neighbors[i][k]
                    ]);
                    return 'turn';
                }
            }
        }
    }
    for(let i = 0; i < count; i++){
        const rays = source.map((_, j)=>ray(i, j));
        for (const { from, to } of edges){
            if (from === i || to === i) continue;
            const u = rays[from], v = rays[to];
            if (!separated(controls(u, v, cross), controls(u, v, dot))) {
                conflict?.([
                    i,
                    from,
                    to
                ]);
                return 'separation-unproved';
            }
        }
    }
    return undefined;
}
