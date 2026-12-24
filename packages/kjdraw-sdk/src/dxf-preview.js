// Generated from dxf-preview.ts by scripts/build-typescript.mjs. Do not edit directly.
import { aciColor } from './canvas-renderer.js';
const CAPACITY = 32_768;
export function createDxfPreview(canvas, theme = 'dark') {
    const view = canvas.ownerDocument.defaultView;
    let overlay = null;
    let sample = null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let seen = 0, seed = 1, disposed = false, frame = null;
    function paint() {
        frame = null;
        if (!sample || disposed || !canvas.parentElement) return;
        if (!overlay) {
            overlay = canvas.ownerDocument.createElement('canvas');
            overlay.setAttribute('aria-hidden', 'true');
            Object.assign(overlay.style, {
                position: 'absolute',
                inset: '0',
                width: '100%',
                height: '100%',
                cursor: 'progress'
            });
            canvas.after(overlay);
        }
        const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
        const ratio = Math.min(1, 2048 / Math.max(width, height));
        const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
        if (overlay.width !== w) overlay.width = w;
        if (overlay.height !== h) overlay.height = h;
        const ctx = overlay.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = theme === 'dark' ? '#081016' : '#f8fafc';
        ctx.fillRect(0, 0, w, h);
        const dx = maxX - minX, dy = maxY - minY;
        const scale = 0.9 * Math.min(dx ? w / dx : Infinity, dy ? h / dy : Infinity);
        if (!Number.isFinite(scale) || scale <= 0) return;
        const x = (w - dx * scale) / 2, y = (h + dy * scale) / 2;
        ctx.strokeStyle = aciColor(7, theme);
        ctx.beginPath();
        for(let i = 0; i < Math.min(seen, CAPACITY) * 4; i += 4){
            ctx.moveTo(x + (sample[i] - minX) * scale, y - (sample[i + 1] - minY) * scale);
            ctx.lineTo(x + (sample[i + 2] - minX) * scale, y - (sample[i + 3] - minY) * scale);
        }
        ctx.stroke();
        overlay.dataset.dxfPreview = String(seen);
    }
    function push(segments) {
        if (disposed || !view || segments.length < 4) return;
        sample ??= new Float64Array(CAPACITY * 4);
        for(let i = 0; i + 3 < segments.length; i += 4){
            const x1 = segments[i], y1 = segments[i + 1], x2 = segments[i + 2], y2 = segments[i + 3];
            if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) continue;
            minX = Math.min(minX, x1, x2);
            maxX = Math.max(maxX, x1, x2);
            minY = Math.min(minY, y1, y2);
            maxY = Math.max(maxY, y1, y2);
            let index = seen++;
            if (index >= CAPACITY) {
                seed = Math.imul(1664525, seed) + 1013904223 >>> 0;
                index = Math.floor(seed / 0x100000000 * seen);
                if (index >= CAPACITY) continue;
            }
            const offset = index * 4;
            sample[offset] = x1;
            sample[offset + 1] = y1;
            sample[offset + 2] = x2;
            sample[offset + 3] = y2;
        }
        if (seen && frame === null) frame = view.requestAnimationFrame(paint);
    }
    function dispose() {
        disposed = true;
        if (frame !== null) view?.cancelAnimationFrame(frame);
        overlay?.remove();
        overlay = null;
        sample = null;
    }
    return {
        push,
        dispose
    };
}
