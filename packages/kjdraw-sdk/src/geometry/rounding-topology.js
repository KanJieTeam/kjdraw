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
function split([a, b, c]) {
    const mid = a + 2n * b + c;
    return [
        [
            4n * a,
            2n * (a + b),
            mid
        ],
        [
            mid,
            2n * (b + c),
            4n * c
        ]
    ];
}
function positive(a, b, c) {
    return a > 0n && c > 0n && (b >= 0n || a * c > b * b);
}
export function checkRoundingTopology(source, target, edges) {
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
            if (cross(u, v) === 0n && dot(u, v) <= 0n) return 'vertex-collision';
        }
    }
    let splits = 16384;
    function checkInterval(area, outside, depth = 0) {
        const [a, b, c] = area;
        if (positive(a, b, c) || positive(-a, -b, -c)) return;
        if (!outside) return 'turn';
        if (positive(outside[0], outside[1], outside[2])) return;
        if (a === 0n && outside[0] <= 0n || c === 0n && outside[2] <= 0n || outside.every((x)=>x <= 0n)) return 'separation-unproved';
        if (depth >= 96 || splits-- <= 0) return 'topology-budget';
        const [left, right] = split(area);
        const gap = outside && split(outside);
        return checkInterval(left, gap?.[0], depth + 1) ?? checkInterval(right, gap?.[1], depth + 1);
    }
    for(let i = 0; i < count; i++){
        const incident = neighbors[i].map((j)=>ray(i, j));
        for(let j = 0; j < incident.length; j++){
            for(let k = 0; k < j; k++){
                const area = controls(incident[j], incident[k], cross);
                if (area[0] === 0n) {
                    if (area[1] !== 0n || area[2] !== 0n) return 'turn';
                } else {
                    const failure = checkInterval(area);
                    if (failure) return failure;
                }
            }
        }
    }
    for(let i = 0; i < count; i++){
        const rays = source.map((_, j)=>ray(i, j));
        for (const { from, to } of edges){
            if (from === i || to === i) continue;
            const u = rays[from], v = rays[to];
            const failure = checkInterval(controls(u, v, cross), controls(u, v, dot));
            if (failure) return failure;
        }
    }
    return undefined;
}
