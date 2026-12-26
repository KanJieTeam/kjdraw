// Generated from angular-cuts.ts by scripts/build-typescript.mjs. Do not edit directly.
import { halfAngleInterval } from './angular-interval.js';
import { compare } from './arc-certificate.js';
import { dyadic } from './planar-certificate.js';
import { KJValidationError } from '../errors.js';
function units(angle) {
    const [m, e] = dyadic(angle);
    return m << BigInt(e + 1074);
}
const radianTurn = units(2 * Math.PI), degreeTurn = units(360);
function gcd(a, b) {
    while(b)[a, b] = [
        b,
        a % b
    ];
    return a;
}
const common = gcd(radianTurn, degreeTurn);
const radianScale = degreeTurn / common, degreeScale = radianTurn / common;
const turn = radianTurn * radianScale, half = turn / 2n, quarter = turn / 4n;
const phaseOf = (radians, degrees)=>degrees === undefined ? units(radians) * radianScale : units(degrees) * degreeScale;
const mod = (x)=>(x % turn + turn) % turn;
const xOf = (p)=>({
        a: p.x,
        b: p.u,
        r: p.r,
        w: p.w
    });
export const normalizedArcPhase = (radians, degrees)=>mod(phaseOf(radians, degrees));
export class RefineAngle extends Error {
    group;
    bits;
    phase;
    constructor(group, bits, phase){
        super(), this.group = group, this.bits = bits, this.phase = phase;
    }
}
export class AngularCuts {
    group;
    bits;
    x;
    y;
    radius;
    precision;
    bounds = new WeakMap();
    ends = [];
    points = new Map();
    constructor(group, bits, x, y, radius, precision){
        this.group = group;
        this.bits = bits;
        this.x = x;
        this.y = y;
        this.radius = radius;
        this.precision = precision;
    }
    proxyBits(p) {
        return this.bounds.get(p)?.bits;
    }
    order(a, b) {
        const l = this.bounds.get(a), r = this.bounds.get(b);
        if (!l && !r) return compare(xOf(a), xOf(b));
        if (l && r && l.phase === r.phase) return 0;
        if (compare(l?.high ?? xOf(a), r?.low ?? xOf(b)) < 0) return -1;
        if (compare(l?.low ?? xOf(a), r?.high ?? xOf(b)) > 0) return 1;
        const tip = l && r ? l.bits <= r.bits ? l : r : l ?? r;
        throw new RefineAngle(this.group, tip.bits, tip.phase);
    }
    split(source, startAngle, endAngle, clockwise, startDegrees, endDegrees) {
        const { x, y, radius } = this;
        const start = normalizedArcPhase(startAngle, startDegrees), end = normalizedArcPhase(endAngle, endDegrees);
        if (start === end) {
            const reason = 'ARC requires a nonzero partial sweep';
            throw new KJValidationError(reason, {
                status: 'refused',
                code: 'invalid_input',
                reason
            });
        }
        const construct = (phase, key)=>{
            const q = Number(phase / quarter), rem = phase % quarter;
            const rotate = (a, b)=>{
                switch(q){
                    case 0:
                        return [
                            a,
                            b
                        ];
                    case 1:
                        return [
                            -b,
                            a
                        ];
                    case 2:
                        return [
                            -a,
                            -b
                        ];
                    default:
                        return [
                            b,
                            -a
                        ];
                }
            };
            if (!rem) {
                const [dx, dy] = rotate(radius, 0n);
                return {
                    x: x + dx,
                    y: y + dy,
                    w: 1n,
                    u: 0n,
                    v: 0n,
                    r: 0n
                };
            }
            if (rem * 2n === quarter) {
                const [u, v] = rotate(radius, radius);
                return {
                    x: 2n * x,
                    y: 2n * y,
                    w: 2n,
                    u,
                    v,
                    r: 2n
                };
            }
            if (3n * rem === quarter || 3n * rem === 2n * quarter) {
                const first = 3n * rem === quarter;
                const [dx, dy] = rotate(first ? 0n : radius, first ? radius : 0n);
                const [u, v] = rotate(first ? radius : 0n, first ? 0n : radius);
                return {
                    x: 2n * x + dx,
                    y: 2n * y + dy,
                    w: 2n,
                    u,
                    v,
                    r: 3n
                };
            }
            let bits = Math.max(this.bits, this.precision?.get(key) ?? 0);
            let d = 1n << BigInt(bits);
            let { lo, hi } = halfAngleInterval(rem, quarter, bits);
            while(lo <= 0n || hi >= d){
                if (bits === 6144) throw new RefineAngle(this.group, bits);
                bits *= 2;
                d = 1n << BigInt(bits);
                ({ lo, hi } = halfAngleInterval(rem, quarter, bits));
            }
            const project = (t)=>{
                const w = d * d + t * t;
                const [dx, dy] = rotate(d * d - t * t, 2n * d * t);
                return {
                    x: x * w + dx * radius,
                    y: y * w + dy * radius,
                    w,
                    u: 0n,
                    v: 0n,
                    r: 0n
                };
            };
            const p = project(lo + hi >> 1n), a = xOf(project(lo)), b = xOf(project(hi));
            this.bounds.set(p, compare(a, b) < 0 ? {
                phase,
                bits,
                low: a,
                high: b
            } : {
                phase,
                bits,
                low: b,
                high: a
            });
            return p;
        };
        const point = (angle)=>{
            const phase = mod(angle);
            const key = phase.toString(16);
            let p = this.points.get(key);
            if (!p) {
                p = construct(phase, key);
                this.points.set(key, p);
            }
            return p;
        };
        const a = point(start), b = point(end);
        this.ends.push({
            source,
            start: a,
            end: b
        });
        const finish = clockwise ? start - mod(start - end) : start + mod(end - start);
        let position = start, tip = a;
        const parts = [];
        while(position !== finish){
            const seam = clockwise ? position - (mod(position) % half || half) : position + half - mod(position) % half;
            const stop = clockwise ? seam > finish ? seam : finish : seam < finish ? seam : finish;
            const next = stop === finish ? b : point(stop);
            const upper = mod(clockwise ? stop : position) < half;
            const index = Number(upper !== clockwise);
            parts.push({
                owner: this,
                start: tip,
                end: next,
                index,
                fromPhase: mod(position),
                toPhase: mod(stop)
            });
            position = stop;
            tip = next;
        }
        return parts;
    }
    evidence(find) {
        return this.ends.map(({ source, start, end })=>{
            const a = this.bounds.get(start), b = this.bounds.get(end);
            const bits = a && b ? Math.min(a.bits, b.bits) : a?.bits ?? b?.bits ?? this.bits;
            return {
                source,
                start: find(start),
                end: find(end),
                bits,
                startExact: !a,
                endExact: !b,
                ...a && b && a.bits !== b.bits ? {
                    startBits: a.bits,
                    endBits: b.bits
                } : {}
            };
        });
    }
}
