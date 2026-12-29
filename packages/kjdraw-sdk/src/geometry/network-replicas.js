// Generated from network-replicas.ts by scripts/build-typescript.mjs. Do not edit directly.
import { normalizedArcPhase } from './angular-cuts.js';
function identity(c) {
    if ('center' in c) {
        const key = [
            c.center[0],
            c.center[1],
            c.radius
        ].join(',');
        if (!('startAngle' in c)) return [
            'C' + key,
            c.clockwise
        ];
        const start = normalizedArcPhase(c.startAngle, c.startAngleDegrees);
        const end = normalizedArcPhase(c.endAngle, c.endAngleDegrees);
        const endpoints = c.clockwise ? [
            end,
            start
        ] : [
            start,
            end
        ];
        return [
            'A' + key + ',' + endpoints.join(','),
            c.clockwise
        ];
    }
    const { start: a, end: b, bulge } = c;
    const reversed = a[0] > b[0] || a[0] === b[0] && a[1] > b[1];
    const row = reversed ? [
        b[0],
        b[1],
        a[0],
        a[1],
        -bulge
    ] : [
        a[0],
        a[1],
        b[0],
        b[1],
        bulge
    ];
    return [
        'S' + row.join(','),
        reversed
    ];
}
function restoreTip(b, { source, flip }) {
    if (!flip) return {
        ...b,
        source
    };
    return {
        source,
        start: b.end,
        end: b.start,
        bits: b.bits,
        startExact: b.endExact,
        endExact: b.startExact,
        ...b.endBits === undefined ? {} : {
            startBits: b.endBits
        },
        ...b.startBits === undefined ? {} : {
            endBits: b.startBits
        }
    };
}
function restoreUse(u, { source, flip }) {
    const reverse = u.reverse !== flip;
    if (u.half === undefined) return {
        source,
        reverse
    };
    const half = flip ? u.half === 0 ? 1 : 0 : u.half;
    return {
        source,
        reverse,
        half
    };
}
export function groupReplicas(curves) {
    const unique = [], groups = [];
    const table = new Map();
    for (const [source, c] of curves.entries()){
        const [key, reversed] = identity(c);
        const existing = table.get(key);
        if (existing) {
            groups[existing.id].push({
                source,
                flip: existing.reversed !== reversed
            });
        } else {
            table.set(key, {
                id: unique.length,
                reversed
            });
            unique.push(c);
            groups.push([
                {
                    source,
                    flip: false
                }
            ]);
        }
    }
    const repeated = curves.length !== unique.length;
    const weights = repeated ? groups.map((group)=>group.length) : undefined;
    function restore(edges, angles) {
        if (!repeated) return;
        for (const e of edges){
            const uses = [];
            for (const u of e.uses)for (const copy of groups[u.source])uses.push(restoreUse(u, copy));
            if (e.uses.length > 1) uses.sort((a, b)=>a.source - b.source);
            e.uses = uses;
        }
        const original = angles.slice();
        angles.length = 0;
        for (const b of original)for (const copy of groups[b.source])angles.push(restoreTip(b, copy));
    }
    return {
        unique,
        weights,
        restore
    };
}
