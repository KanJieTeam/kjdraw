// Generated from plan-tools-view.ts by scripts/build-typescript.mjs. Do not edit directly.
const length = (a, b)=>Math.hypot(a[0] - b[0], a[1] - b[1]);
function bounds(items) {
    let x = Infinity, y = Infinity, u = -Infinity, v = -Infinity;
    for (const item of items)for (const p of item.points){
        const r = item.radius ?? 0;
        x = Math.min(x, p[0] - r);
        y = Math.min(y, p[1] - r);
        u = Math.max(u, p[0] + r);
        v = Math.max(v, p[1] + r);
    }
    if (!(x <= u && y <= v)) return {
        x: 0,
        y: 0,
        u: 100,
        v: 100
    };
    return {
        x,
        y,
        u,
        v
    };
}
export function planViewport(canvas) {
    const ctx = canvas.getContext('2d');
    let cx = 0, cy = 0, scale = 1, width = 1, height = 1;
    function resize() {
        const rect = canvas.getBoundingClientRect();
        width = rect.width || 600;
        height = rect.height || 450;
        const w = Math.round(width * 2), h = Math.round(height * 2);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
    }
    function fit(items, focus) {
        resize();
        const { x, y, u, v } = bounds(items);
        cx = focus?.[0] ?? x + (u - x) / 2;
        cy = focus?.[1] ?? y + (v - y) / 2;
        const minimum = u === x && v === y ? 10 : 1e-6;
        scale = 0.88 * Math.min(width / Math.max(u - x, minimum), height / Math.max(v - y, minimum));
        if (focus) scale *= 2;
    }
    const screen = ([x, y])=>[
            width / 2 + (x - cx) * scale,
            height / 2 - (y - cy) * scale
        ];
    const world = (x, y)=>[
            cx + (x - width / 2) / scale,
            cy - (y - height / 2) / scale
        ];
    function zoom(factor, x = width / 2, y = height / 2) {
        const before = world(x, y);
        scale = Math.max(1e-10, Math.min(1e10, scale * factor));
        const after = world(x, y);
        cx += before[0] - after[0];
        cy += before[1] - after[1];
    }
    function pan(dx, dy) {
        cx -= dx / scale;
        cy += dy / scale;
    }
    function draw(items) {
        resize();
        ctx.setTransform(2, 0, 0, 2, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        function path(points, closed = false) {
            for (const [i, p] of points.entries()){
                const [a, b] = screen(p);
                if (i) ctx.lineTo(a, b);
                else ctx.moveTo(a, b);
            }
            if (closed) ctx.closePath();
        }
        const labels = [];
        for (const s of items){
            if (!s.points.length) continue;
            ctx.strokeStyle = s.marker ? '#ffac49' : s.accent ? '#5bc3ff' : s.highlight ? '#4cebbe' : s.ghost ? '#f5cf84' : '#99aec5';
            ctx.setLineDash(s.ghost ? [
                6,
                5
            ] : []);
            ctx.lineWidth = s.highlight || s.marker || s.accent ? 2.6 : 1.3;
            ctx.beginPath();
            const [a, b] = screen(s.points[0]);
            if (s.points.length === 1) {
                ctx.arc(a, b, s.radius ? s.radius * scale : s.marker ? 6 : s.accent ? 5 : 3, 0, Math.PI * 2);
                if (s.marker && s.accent) {
                    ctx.moveTo(a - 15, b);
                    ctx.lineTo(a + 15, b);
                    ctx.moveTo(a, b - 15);
                    ctx.lineTo(a, b + 15);
                }
            } else path(s.points, s.closed);
            for (const p of s.holes ?? [])path(p, true);
            if (s.closed && s.highlight) {
                ctx.fillStyle = '#50edbc30';
                ctx.fill('evenodd');
            }
            ctx.stroke();
            if (s.accent && s.points.length > 1 && !s.closed) for (const p of s.points){
                const [a, b] = screen(p);
                ctx.fillStyle = '#5bc3ff';
                ctx.fillRect(a - 3, b - 3, 6, 6);
            }
            if (s.label) {
                const [x, y] = s.points.length === 2 ? screen([
                    (s.points[0][0] + s.points[1][0]) / 2,
                    (s.points[0][1] + s.points[1][1]) / 2
                ]) : [
                    a,
                    b
                ];
                labels.push({
                    x: x + 7,
                    y: y - 7,
                    label: s.label
                });
            }
        }
        ctx.setLineDash([]);
        ctx.font = 'bold 12px system-ui';
        for (const { x, y, label } of labels){
            const w = ctx.measureText(label).width + 10;
            ctx.fillStyle = '#126497';
            ctx.fillRect(x, y - 14, w, 19);
            ctx.fillStyle = '#fff';
            ctx.fillText(label, x + 5, y);
        }
    }
    function hit(items, p, allow, tip = false) {
        let best;
        const test = (q)=>{
            if (q.distance * scale <= 11 && (!best || q.distance < best.distance)) best = q;
        };
        for (const s of items){
            const id = s.id;
            if (!id || !allow(id)) continue;
            const first = s.points[0];
            if (s.points.length === 1) {
                const d = length(first, p);
                test({
                    id,
                    point: first,
                    index: 0,
                    distance: Math.min(d, Math.abs(d - (s.radius ?? 0)))
                });
                continue;
            }
            for(let i = 0; i < s.points.length - (s.closed ? 0 : 1); i++){
                const a = s.points[i], b = s.points[(i + 1) % s.points.length];
                const x = b[0] - a[0], y = b[1] - a[1], n = x * x + y * y;
                if (!n) continue;
                const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / n));
                const q = tip && length(a, p) * scale <= 8 ? a : tip && length(b, p) * scale <= 8 ? b : [
                    a[0] + t * x,
                    a[1] + t * y
                ];
                test({
                    id,
                    index: i,
                    point: q,
                    distance: length(p, q),
                    endpoints: [
                        a,
                        b
                    ]
                });
            }
        }
        return best;
    }
    return {
        world,
        screen,
        draw,
        fit,
        hit,
        pan,
        zoom
    };
}
