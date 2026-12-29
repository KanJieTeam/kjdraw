import type { KJCanvasCamera, KJCanvasRenderer } from './canvas-renderer.js'

// Only workbench pointer gestures request a temporary image. Direct SDK
// renders, plotting, exports and inspection keep their vector path.
type Navigation = { enable: () => void; draw: (refresh: () => void) => void; finish: () => void }
export const navigation = new WeakMap<KJCanvasRenderer, Navigation>()

interface Surface {
  context: CanvasRenderingContext2D
  camera: KJCanvasCamera
}

/** One overscanned frame. Always sample the original, never the previous
 * resampling. Outside its coverage, paint a new one instead of exposing edges. */
export class NavigationBuffer {
  #enabled = false
  #overview: Surface | null = null
  #surface: Surface | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #refresh: (() => void) | undefined
  readonly #renderer: KJCanvasRenderer

  constructor(renderer: KJCanvasRenderer, draw: Navigation['draw']) {
    this.#renderer = renderer
    navigation.set(renderer, { enable: () => { this.#enabled = true }, draw, finish: () => this.finish() })
  }

  reset(): void {
    this.cancel()
    this.#overview = null
  }

  #copy(camera: KJCanvasCamera): Surface | null {
    const { canvas } = this.#renderer
    if (!canvas.ownerDocument || !canvas.width || !canvas.height || canvas.width * canvas.height > 3_000_000) return null
    const copy = canvas.ownerDocument.createElement('canvas')
    copy.width = canvas.width; copy.height = canvas.height
    const context = copy.getContext('2d', { willReadFrequently: true })
    if (!context || context.isContextLost?.()) return null
    context.drawImage(canvas, 0, 0)
    return { context, camera: { centerX: camera.centerX, centerY: camera.centerY, scale: camera.scale } }
  }

  rememberFit(): void {
    if (this.#enabled) this.#overview = this.#copy(this.#renderer.camera)
  }

  cancel(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#timer = undefined
    this.#surface = null
    this.#refresh = undefined
  }

  finish(): void {
    if (!this.#surface) return
    const refresh = this.#refresh
    this.#renderer.render()
    refresh?.()
  }

  // The fitted image covers the whole drawing. On a large pan it supplies
  // only the newly exposed area, under the sharp local frame. Both use
  // the current world transform and neither is a resampled motion frame.
  #composite(ratio: number, previous: KJCanvasCamera | null, background: string): boolean {
    const overview = this.#overview
    if (!overview) return false
    const { canvas, context, camera } = this.#renderer
    const { width, height } = canvas
    if (width !== overview.context.canvas.width || height !== overview.context.canvas.height ||
        overview.context.isContextLost?.() || camera.scale / overview.camera.scale > 48) {
      this.#overview = null
      this.#surface = null
      return false
    }
    if (!this.#surface && previous) {
      const base = overview.camera
      this.#surface = base.scale === previous.scale && base.centerX === previous.centerX && base.centerY === previous.centerY
        ? overview : this.#copy(previous)
    }
    const sample = (surface: Surface) => {
      const source = surface.camera
      const scale = camera.scale / source.scale
      const x = width * (1 - scale) / 2 + (source.centerX - camera.centerX) * camera.scale * ratio
      const y = height * (1 - scale) / 2 + (camera.centerY - source.centerY) * camera.scale * ratio
      context.drawImage(surface.context.canvas, x, y, width * scale, height * scale)
    }
    context.save()
    try {
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.fillStyle = background
      context.fillRect(0, 0, width, height)
      sample(overview)
      if (this.#surface && this.#surface !== overview) sample(this.#surface)
      this.#surface ??= overview
    } finally { context.restore() }
    return true
  }

  paint(ratio: number, previous: KJCanvasCamera | null, background: string,
      render: (context: CanvasRenderingContext2D, margin: number, source: KJCanvasCamera | null) => void,
      refresh: () => void): boolean {
    if (!this.#composite(ratio, previous, background) && !this.#extend(ratio, previous, render)) return false
    if (this.#timer !== undefined) clearTimeout(this.#timer)
    this.#refresh = refresh
    this.#timer = setTimeout(() => this.finish(), 90)
    return true
  }

  #extend(ratio: number, previous: KJCanvasCamera | null,
      render: (context: CanvasRenderingContext2D, margin: number, source: KJCanvasCamera | null) => void): boolean {
    const { canvas, camera, context } = this.#renderer
    const { width, height } = canvas
    const margin = Math.ceil(Math.max(width, height) * .08)
    // At most 24 MiB of additional RGBA storage. Avoid huge backing stores.
    if (!canvas.ownerDocument || !width || !height || (width + 2 * margin) * (height + 2 * margin) > 6_000_000) return false
    const crop = (source: KJCanvasCamera | null) => {
      if (!source) return null
      const scale = camera.scale / source.scale
      const x = margin + (camera.centerX - source.centerX) * source.scale * ratio + width * (1 - 1 / scale) / 2
      const y = margin - (camera.centerY - source.centerY) * source.scale * ratio + height * (1 - 1 / scale) / 2
      if (scale > 1.35 || x < 1 || y < 1 || x + width / scale > width + 2 * margin - 1 ||
          y + height / scale > height + 2 * margin - 1) return null
      return [x, y, width / scale, height / scale] as const
    }
    let surface = this.#surface
    let sample = crop(surface?.camera ?? previous)
    if (!surface || !sample || surface.context.isContextLost?.()) {
      const reuse = sample && !surface ? previous : null
      const extra = surface?.context.canvas ?? canvas.ownerDocument.createElement('canvas')
      extra.width = width + 2 * margin
      extra.height = height + 2 * margin
      // A software backing surface materializes the vectors once. Letting
      // Chromium replay a deferred GPU display list on each drawImage can
      // be more expensive than redrawing the source geometry.
      const target = extra.getContext('2d', { willReadFrequently: true })
      if (!target || target.isContextLost?.()) return false
      render(target, margin, reuse)
      this.#surface = surface = { context: target, camera: { ...(reuse ?? camera) } }
      if (!reuse) sample = [margin, margin, width, height]
    }
    if (!sample) return false
    context.save()
    try {
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, width, height)
      context.drawImage(surface.context.canvas, ...sample, 0, 0, width, height)
    } finally { context.restore() }
    return true
  }
}
