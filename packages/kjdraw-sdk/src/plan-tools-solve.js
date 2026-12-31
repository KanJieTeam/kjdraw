// Generated from plan-tools-solve.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJValidationError } from './errors.js';
const error = (message)=>{
    throw new KJValidationError(message);
};
const dot = (a, b)=>a.reduce((sum, x, i)=>sum + x * b[i], 0);
const wrap = (angle)=>Math.atan2(Math.sin(angle), Math.cos(angle));
const tol = 1e-8;
function linearSolve(rows, rhs) {
    const n = rows.length;
    for(let k = 0; k < n; k++){
        let p = k;
        for(let i = k + 1; i < n; i++)if (Math.abs(rows[i][k]) > Math.abs(rows[p][k])) p = i;
        [rows[k], rows[p]] = [
            rows[p],
            rows[k]
        ];
        [rhs[k], rhs[p]] = [
            rhs[p],
            rhs[k]
        ];
        const pivot = rows[k][k];
        if (Math.abs(pivot) < 1e-20) return null;
        for(let i = k + 1; i < n; i++){
            const f = rows[i][k] / pivot;
            if (!f) continue;
            for(let j = k + 1; j < n; j++)rows[i][j] = rows[i][j] - f * rows[k][j];
            rhs[i] = rhs[i] - f * rhs[k];
        }
    }
    for(let i = n - 1; i >= 0; i--){
        for(let j = i + 1; j < n; j++)rhs[i] = rhs[i] - rows[i][j] * rhs[j];
        rhs[i] = rhs[i] / rows[i][i];
    }
    return rhs;
}
export function solvePlanConstraints(entities, constraints, fixed = []) {
    return solveSystem(entities, constraints, fixed, true);
}
function solveSystem(entities, constraints, fixed, diagnose) {
    const ids = new Set(constraints.map((c)=>c.id));
    if (ids.size !== constraints.length || constraints.length > 64 || constraints.some((c)=>!c.id?.trim())) error('Expected up to 64 uniquely named constraints');
    const byId = new Map(entities.map((e)=>[
            e.id,
            e
        ]));
    const initial = [], positive = [];
    const used = [
        ...new Set(constraints.flatMap((c)=>c.entities))
    ];
    if (used.length > 48) error('At most 48 entities per constraint model');
    const locked = new Set([
        ...fixed,
        ...constraints.filter((c)=>c.kind === 'fix').flatMap((c)=>c.entities)
    ]);
    function scalar(x, constant, nonzero = false) {
        if (!Number.isFinite(x) || nonzero && x <= tol) error('Invalid constraint geometry');
        if (constant) return (_)=>x;
        const i = initial.push(0) - 1;
        if (nonzero) positive.push(i);
        return (v)=>x + v[i];
    }
    const minima = new Map();
    const points = used.map((id)=>{
        const entity = byId.get(id) ?? error('Missing constraint entity: ' + id);
        const p = entity.payload, type = entity.type;
        if (entity.erased || ![
            'POINT',
            'LINE',
            'CIRCLE'
        ].includes(type)) error('Constraints require XY lines, points or circles');
        const a = type === 'LINE' ? p.start : type === 'CIRCLE' ? p.center : p.position, b = type === 'LINE' ? p.end : a;
        if ((a[2] ?? 0) !== 0 || (b[2] ?? 0) !== 0) error('Expected XY geometry');
        const constant = locked.has(id), dx = b[0] - a[0], dy = b[1] - a[1];
        const x = scalar(a[0] + dx / 2, constant), y = scalar(a[1] + dy / 2, constant);
        const angle = scalar(Math.atan2(dy, dx), constant || type !== 'LINE');
        const length = type === 'POINT' ? 1 : type === 'CIRCLE' ? Number(p.radius) : Math.hypot(dx, dy);
        const size = scalar(length, constant || type === 'POINT', true);
        if (!constant && type !== 'POINT') minima.set(initial.length - 1, tol - length);
        return {
            id,
            type,
            constant,
            x,
            y,
            angle,
            size,
            tip: (v, s)=>[
                    x(v) + s * size(v) * Math.cos(angle(v)) / 2,
                    y(v) + s * size(v) * Math.sin(angle(v)) / 2,
                    0
                ]
        };
    });
    const map = new Map(points.map((p)=>[
            p.id,
            p
        ]));
    const groups = constraints.map((c)=>{
        const input = c.entities.map((id)=>map.get(id) ?? error('Unknown constraint target'));
        const a = input[0], b = input[1], d = input[2], e = input[3];
        const requireTypes = (...types)=>{
            if (types.length !== input.length || types.some((t, i)=>t && input[i].type !== t)) error('Invalid references for ' + c.id);
        };
        const target = (positive = true)=>{
            if (!Number.isFinite(c.value) || positive && c.value <= tol) error('Invalid dimension: ' + c.id);
            return c.value;
        };
        let evalGroup;
        switch(c.kind){
            case 'fix':
                requireTypes('');
                evalGroup = ()=>[];
                break;
            case 'horizontal':
            case 'vertical':
                requireTypes('LINE');
                evalGroup = (v)=>[
                        wrap(2 * a.angle(v) - (c.kind === 'vertical' ? Math.PI : 0)) / 2
                    ];
                break;
            case 'length':
            case 'radius':
                {
                    requireTypes(c.kind === 'length' ? 'LINE' : 'CIRCLE');
                    const n = target();
                    evalGroup = (v)=>[
                            a.size(v) - n
                        ];
                    break;
                }
            case 'equalLength':
            case 'equalRadius':
                {
                    const t = c.kind === 'equalLength' ? 'LINE' : 'CIRCLE';
                    requireTypes(t, t);
                    evalGroup = (v)=>[
                            a.size(v) - b.size(v)
                        ];
                    break;
                }
            case 'angle':
            case 'parallel':
            case 'perpendicular':
                {
                    requireTypes('LINE', 'LINE');
                    const n = c.kind === 'angle' ? target(false) * Math.PI / 180 : c.kind === 'parallel' ? 0 : Math.PI / 2;
                    const k = c.kind === 'angle' ? 1 : 2;
                    evalGroup = (v)=>[
                            wrap((b.angle(v) - a.angle(v) - n) * k) / k
                        ];
                    break;
                }
            case 'equalAngle':
                requireTypes('LINE', 'LINE', 'LINE', 'LINE');
                evalGroup = (v)=>[
                        wrap(b.angle(v) - a.angle(v) - (e.angle(v) - d.angle(v)))
                    ];
                break;
            case 'symmetric':
                requireTypes('', '', 'LINE');
                evalGroup = (v)=>{
                    const cs = Math.cos(d.angle(v)), sn = Math.sin(d.angle(v));
                    const x = a.x(v) - d.x(v), y = a.y(v) - d.y(v), k = 2 * (cs * x + sn * y);
                    return [
                        cs * k - x - (b.x(v) - d.x(v)),
                        sn * k - y - (b.y(v) - d.y(v))
                    ];
                };
                break;
            case 'distance':
                {
                    requireTypes('', '');
                    const n = target();
                    evalGroup = (v)=>[
                            Math.hypot(a.x(v) - b.x(v), a.y(v) - b.y(v)) - n
                        ];
                    break;
                }
            case 'coincident':
                requireTypes('', '');
                evalGroup = (v)=>[
                        a.x(v) - b.x(v),
                        a.y(v) - b.y(v)
                    ];
                break;
            case 'join':
                requireTypes('LINE', 'LINE');
                evalGroup = (v)=>a.tip(v, 1).slice(0, 2).map((x, i)=>x - b.tip(v, -1)[i]);
                break;
            default:
                return error('Unknown constraint: ' + c.id);
        }
        return {
            id: c.id,
            evalGroup
        };
    });
    function run(active) {
        const residuals = (v)=>active.flatMap((g)=>g.evalGroup(v));
        let v = initial.slice(), r = residuals(v), lambda = 1e-5;
        const jacobian = ()=>{
            const rows = r.map(()=>[]);
            for(let j = 0; j < v.length; j++){
                const h = 1e-6 * Math.max(1, Math.abs(v[j])), q = v.slice();
                q[j] = v[j] + h;
                const f = residuals(q);
                q[j] = v[j] - h;
                const b = residuals(q);
                for(let i = 0; i < r.length; i++){
                    const df = f[i] - r[i], db = r[i] - b[i];
                    rows[i][j] = Math.abs(df - db) > 1 ? (Math.abs(df) < Math.abs(db) ? df : db) / h : (df + db) / (2 * h);
                }
            }
            return rows;
        };
        const worst = ()=>Math.max(0, ...r.map(Math.abs));
        for(let t = 0; t < 55 && worst() > tol && v.length; t++){
            const j = jacobian();
            const gram = j.map((a, i)=>j.map((b, k)=>dot(a, b) + (i === k ? lambda : 0)));
            const w = linearSolve(gram, r.slice());
            if (!w) break;
            const next = v.map((x, i)=>x - w.reduce((sum, u, k)=>sum + u * j[k][i], 0));
            const trial = residuals(next);
            if (positive.every((i)=>next[i] > minima.get(i)) && dot(trial, trial) < dot(r, r)) {
                v = next;
                r = trial;
                lambda = Math.max(1e-12, lambda * 0.2);
            } else if ((lambda *= 10) > 1e10) break;
        }
        return {
            v,
            r,
            jacobian,
            residual: worst(),
            ok: worst() <= tol
        };
    }
    const solution = run(groups), { v, residual } = solution;
    const conflicts = [], release = [], redundant = [];
    const basis = [];
    if (!solution.ok && diagnose) {
        const canSolve = (subset)=>{
            const selected = new Set(subset.map((g)=>g.id));
            const active = constraints.filter((c)=>selected.has(c.id));
            return constraints.some((c)=>c.kind === 'fix' && !selected.has(c.id)) ? solveSystem(entities, active, fixed, false).converged : run(subset).ok;
        };
        let core = groups.slice();
        for (const g of [
            ...core
        ]){
            const rest = core.filter((k)=>k !== g);
            if (!canSolve(rest)) core = rest;
        }
        conflicts.push(...core.map((g)=>g.id));
        release.push(...core.filter((g)=>canSolve(groups.filter((k)=>k !== g))).map((g)=>g.id));
    } else if (solution.ok && diagnose) {
        const rows = solution.jacobian();
        let index = 0;
        const fixedIds = new Set();
        for (const [k, g] of groups.entries()){
            const constraint = constraints[k];
            if (constraint.kind === 'fix') {
                if (fixedIds.has(constraint.entities[0])) redundant.push(g.id);
                fixedIds.add(constraint.entities[0]);
                continue;
            }
            const rank = basis.length;
            for (const _ of g.evalGroup(v)){
                let row = rows[index++];
                for (const q of basis){
                    const d = dot(q, row);
                    row = row.map((x, j)=>x - q[j] * d);
                }
                const n = Math.hypot(...row);
                if (n > 1e-7) basis.push(row.map((x)=>x / n));
            }
            if (rank === basis.length) redundant.push(g.id);
        }
    }
    const updates = [];
    if (solution.ok) for (const p of points){
        if (p.constant || [
            p.x,
            p.y,
            p.angle,
            p.size
        ].every((f)=>f(v) === f(initial))) continue;
        const center = [
            p.x(v),
            p.y(v),
            0
        ];
        const payload = p.type === 'LINE' ? {
            start: p.tip(v, -1),
            end: p.tip(v, 1)
        } : p.type === 'POINT' ? {
            position: center
        } : {
            center,
            radius: p.size(v)
        };
        updates.push({
            id: p.id,
            payload
        });
    }
    return {
        converged: solution.ok,
        residual,
        updates,
        redundant,
        conflicts,
        release,
        degreesOfFreedom: initial.length - basis.length
    };
}
