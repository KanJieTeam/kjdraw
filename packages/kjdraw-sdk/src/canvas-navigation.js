// Generated from canvas-navigation.ts by scripts/build-typescript.mjs. Do not edit directly.
export const navigation = new WeakMap();
export class NavigationBuffer {
    #enabled = false;
    #overview = null;
    #surface = null;
    #timer;
    #refresh;
    #renderer;
    constructor(renderer, draw){
        this.#renderer = renderer;
        navigation.set(renderer, {
            enable: ()=>{
                this.#enabled = true;
            },
            draw,
            finish: ()=>this.finish()
        });
    }
    reset() {
        this.cancel();
        this.#overview = null;
    }
    #copy(camera) {
        const { canvas } = this.#renderer;
        if (!canvas.ownerDocument || !canvas.width || !canvas.height || canvas.width * canvas.height > 3_000_000) return null;
        const copy = canvas.ownerDocument.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const context = copy.getContext('2d', {
            willReadFrequently: true
        });
        if (!context || context.isContextLost?.()) return null;
        context.drawImage(canvas, 0, 0);
        return {
            context,
            camera: {
                centerX: camera.centerX,
                centerY: camera.centerY,
                scale: camera.scale
            }
        };
    }
    rememberFit() {
        if (this.#enabled) this.#overview = this.#copy(this.#renderer.camera);
    }
    cancel() {
        if (this.#timer !== undefined) clearTimeout(this.#timer);
        this.#timer = undefined;
        this.#surface = null;
        this.#refresh = undefined;
    }
    finish() {
        if (!this.#surface) return;
        const refresh = this.#refresh;
        this.#renderer.render();
        refresh?.();
    }
    #composite(ratio, previous, background) {
        const overview = this.#overview;
        if (!overview) return false;
        const { canvas, context, camera } = this.#renderer;
        const { width, height } = canvas;
        if (width !== overview.context.canvas.width || height !== overview.context.canvas.height || overview.context.isContextLost?.() || camera.scale / overview.camera.scale > 48) {
            this.#overview = null;
            this.#surface = null;
            return false;
        }
        if (!this.#surface && previous) {
            const base = overview.camera;
            this.#surface = base.scale === previous.scale && base.centerX === previous.centerX && base.centerY === previous.centerY ? overview : this.#copy(previous);
        }
        const sample = (surface)=>{
            const source = surface.camera;
            const scale = camera.scale / source.scale;
            const x = width * (1 - scale) / 2 + (source.centerX - camera.centerX) * camera.scale * ratio;
            const y = height * (1 - scale) / 2 + (camera.centerY - source.centerY) * camera.scale * ratio;
            context.drawImage(surface.context.canvas, x, y, width * scale, height * scale);
        };
        context.save();
        try {
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.fillStyle = background;
            context.fillRect(0, 0, width, height);
            sample(overview);
            if (this.#surface && this.#surface !== overview) sample(this.#surface);
            this.#surface ??= overview;
        } finally{
            context.restore();
        }
        return true;
    }
    paint(ratio, previous, background, render, refresh) {
        if (!this.#composite(ratio, previous, background) && !this.#extend(ratio, previous, render)) return false;
        if (this.#timer !== undefined) clearTimeout(this.#timer);
        this.#refresh = refresh;
        this.#timer = setTimeout(()=>this.finish(), 90);
        return true;
    }
    #extend(ratio, previous, render) {
        const { canvas, camera, context } = this.#renderer;
        const { width, height } = canvas;
        const margin = Math.ceil(Math.max(width, height) * .08);
        if (!canvas.ownerDocument || !width || !height || (width + 2 * margin) * (height + 2 * margin) > 6_000_000) return false;
        const crop = (source)=>{
            if (!source) return null;
            const scale = camera.scale / source.scale;
            const x = margin + (camera.centerX - source.centerX) * source.scale * ratio + width * (1 - 1 / scale) / 2;
            const y = margin - (camera.centerY - source.centerY) * source.scale * ratio + height * (1 - 1 / scale) / 2;
            if (scale > 1.35 || x < 1 || y < 1 || x + width / scale > width + 2 * margin - 1 || y + height / scale > height + 2 * margin - 1) return null;
            return [
                x,
                y,
                width / scale,
                height / scale
            ];
        };
        let surface = this.#surface;
        let sample = crop(surface?.camera ?? previous);
        if (!surface || !sample || surface.context.isContextLost?.()) {
            const reuse = sample && !surface ? previous : null;
            const extra = surface?.context.canvas ?? canvas.ownerDocument.createElement('canvas');
            extra.width = width + 2 * margin;
            extra.height = height + 2 * margin;
            const target = extra.getContext('2d', {
                willReadFrequently: true
            });
            if (!target || target.isContextLost?.()) return false;
            render(target, margin, reuse);
            this.#surface = surface = {
                context: target,
                camera: {
                    ...reuse ?? camera
                }
            };
            if (!reuse) sample = [
                margin,
                margin,
                width,
                height
            ];
        }
        if (!sample) return false;
        context.save();
        try {
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, width, height);
            context.drawImage(surface.context.canvas, ...sample, 0, 0, width, height);
        } finally{
            context.restore();
        }
        return true;
    }
}
