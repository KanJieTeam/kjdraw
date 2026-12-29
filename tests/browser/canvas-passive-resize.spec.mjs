import { test, expect } from '@playwright/test'

async function setup(page) {
  await page.goto('/docs/latest/geometry/')
  await page.evaluate(async () => {
    const { createKJDrawSDK } = await import('/packages/kjdraw-sdk/src/index.js')
    const { KJCanvasRenderer } = await import('/packages/kjdraw-sdk/src/canvas-renderer.js')
    const doc = createKJDrawSDK().createDocument()
    await doc.transact('Line', tx => tx.createEntity('LINE', { start: [0, 0, 0], end: [100, 50, 0] }))
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'display:block;width:400px;height:240px'
    document.body.replaceChildren(canvas)
    const renderer = new KJCanvasRenderer(canvas, { grid: false })
    renderer.setDocument(doc, { fit: true })
    const initial = renderer.report
    window.fixture = { canvas, renderer, doc, initial }
    // A second observer signals actual browser delivery, not just a timer tick.
    await new Promise(resolve => {
      const observer = new ResizeObserver(() => { observer.disconnect(); resolve() })
      observer.observe(canvas)
    })
  })
}

test('initial layout preserves the fitted frame and explicit calls still repaint', async ({ page }) => {
  await setup(page)
  const result = await page.evaluate(() => {
    const { canvas, renderer: r, initial } = window.fixture
    const unchanged = r.report === initial
    const changed = action => {
      const last = r.report
      action()
      return last !== r.report
    }
    const force = [changed(() => r.resize()), changed(() => r.fit()), changed(() => r.render())]
    const passive = changed(() => r.resizeIfNeeded())
    const oldPixels = canvas.toDataURL()
    canvas.width = canvas.width
    const reset = oldPixels !== canvas.toDataURL()
    const restored = changed(() => r.resizeIfNeeded()) && oldPixels === canvas.toDataURL()
    canvas.height = 42
    const corrected = changed(() => r.resizeIfNeeded()) && canvas.height === Math.round(240 * devicePixelRatio)
    canvas.dispatchEvent(new Event('contextrestored'))
    const context = changed(() => r.resizeIfNeeded())
    return { unchanged, force, passive, reset, restored, corrected, context }
  })
  expect(result).toEqual({ unchanged: true, force: [true, true, true], passive: false, reset: true,
    restored: true, corrected: true, context: true })
})

test('automatic layout follows CSS, DPR, deferred camera changes and live scene queries', async ({ page }) => {
  await setup(page)
  const result = await page.evaluate(async () => {
    const { canvas, renderer: r, doc } = window.fixture
    const repainted = action => {
      const before = r.report
      action()
      return r.report !== before
    }
    const scale = r.camera.scale
    canvas.style.height = '360px'
    canvas.style.width = '610px'
    await new Promise(resolve => {
      const observer = new ResizeObserver(() => { observer.disconnect(); resolve() })
      observer.observe(canvas)
    })
    const sized = r.report.width === 610 && r.report.height === 360 && r.camera.scale > scale
    const nextRatio = devicePixelRatio > 1 ? 1 : 2
    Object.defineProperty(window, 'devicePixelRatio', { value: nextRatio, configurable: true })
    const dpr = repainted(() => r.resizeIfNeeded()) && canvas.width === 610 * nextRatio
    const camera = { ...r.camera }
    const deferred = repainted(() => r.panBy(12, 8, { render: false }))
    const moved = r.camera.centerX === camera.centerX - 12 / camera.scale && r.camera.centerY === camera.centerY + 8 / camera.scale
    const updates = [repainted(() => r.resizeIfNeeded()), repainted(() => r.resizeIfNeeded()), repainted(() => r.panBy(-12, -8))]
    r.zoomAt(1.2, undefined, { render: false })
    updates.push(repainted(() => r.resizeIfNeeded()))
    r.camera.centerY += 2
    updates.push(repainted(() => r.resizeIfNeeded()))
    let enabled = true
    r.setSceneProvider({ listEntities: () => enabled ? doc.listEntities() : [] })
    const before = r.report.total
    enabled = false
    r.resizeIfNeeded()
    const after = r.report.total
    return { sized, dpr, deferred, moved, updates, before, after }
  })
  expect(result).toEqual({ sized: true, dpr: true, deferred: false, moved: true,
    updates: [true, false, true, true, true], before: 1, after: 0 })
})

test('selection, document edits, grips and transient paint never leave a stale frame', async ({ page }) => {
  await setup(page)
  const result = await page.evaluate(async () => {
    const { canvas, renderer: r, doc } = window.fixture
    const line = doc.listEntities()[0]
    const plain = canvas.toDataURL()
    r.setSelection([line.id])
    const selected = canvas.toDataURL()
    r.drawGrips()
    const grips = selected !== canvas.toDataURL()
    r.resizeIfNeeded()
    const restored = canvas.toDataURL() === selected
    r.setSelection([])
    r.drawPreview([{ type: 'LINE', payload: { start: [0, 50, 0], end: [100, 0, 0] } }])
    const transient = plain !== canvas.toDataURL()
    r.resizeIfNeeded()
    const clean = canvas.toDataURL() === plain
    await doc.transact('Hide layer', tx => tx.updateObject(line.payload.layerId, { payload: { visible: false } }))
    const hidden = r.report.hidden
    await doc.undo()
    const visible = r.report.rendered
    return { selection: plain !== selected, grips, restored, transient, clean, hidden, visible }
  })
  expect(result).toEqual({ selection: true, grips: true, restored: true, transient: true,
    clean: true, hidden: 1, visible: 1 })
})
