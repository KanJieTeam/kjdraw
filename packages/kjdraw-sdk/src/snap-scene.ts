import type { KJCanvasRenderer } from './canvas-renderer.js'

// Keep the renderer out of public snap options. The workbench uses a fresh
// XY pair for exactly one SDK call. SDK wrappers which copy that pair fall
// back to document snapping. A JSON cursor cannot carry a scene or records.
const requests = new WeakMap<object, KJCanvasRenderer>()

export function sceneCursor(point: readonly [number, number], renderer: KJCanvasRenderer): [number, number] {
  const cursor: [number, number] = [point[0], point[1]]
  requests.set(cursor, renderer)
  return cursor
}

export function takeSnapScene(cursor: object): KJCanvasRenderer | undefined {
  const renderer = requests.get(cursor)
  if (renderer) requests.delete(cursor)
  return renderer
}
