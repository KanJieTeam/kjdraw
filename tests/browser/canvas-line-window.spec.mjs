import { test, expect } from '@playwright/test'

for (const ratio of [1, 2]) {
  test('solid line windows preserve ordered strokes, hits and pixels at DPR ' + ratio, async ({ page }) => {
    await page.goto('/docs/latest/geometry/')
    const results = await page.evaluate(async ratio => {
      const { createKJDrawSDK } = await import('/packages/kjdraw-sdk/src/index.js')
      const { KJCanvasRenderer } = await import('/packages/kjdraw-sdk/src/canvas-renderer.js')
      const doc = createKJDrawSDK().createDocument()
      let selected
      await doc.transact('line window', tx => {
        for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) {
          const start = [x * 10, y * 10, 0]
          const end = [x * 10 + 6, y * 10 + 3, 0]
          const line = tx.createEntity('LINE', x % 2 ? { start: end, end: start } : { start, end })
          if (x === 50 && y === 50) selected = line.id
        }
        // Keep the dense view smaller than the indexed extent.
        tx.createEntity('LINE', { start: [7000, 7000, 0], end: [7010, 7005, 0] })
        // Coincident and vertical strokes force flushes inside a homogeneous window.
        tx.createEntity('LINE', { start: [500, 500, 0], end: [506, 503, 0] })
        tx.createEntity('LINE', { start: [501, 497, 0], end: [501, 510, 0] })
      })
      function make() {
        const canvas = document.createElement('canvas')
        canvas.style.width = '540px'
        canvas.style.height = '420px'
        document.body.append(canvas)
        const r = new KJCanvasRenderer(canvas, { document: doc, grid: false, pixelRatio: ratio })
        r.resize(540, 420)
        return r
      }
      const fast = make(), reference = make()
      // Overridden transforms must use the general path. Keep the same map.
      reference.worldToScreen = reference.worldToScreen.bind(reference)
      const rows = []
      function frame(tag, x = 500, y = 500, scale = 1.71) {
        const paint = r => {
          Object.assign(r.camera, { centerX: x, centerY: y, scale })
          const report = r.render()
          const hit = r.hitTest(r.worldToScreen([503, 501.5]), 1)?.entity.id
          return { report, hit, pixels: r.canvas.toDataURL() }
        }
        const a = paint(fast), b = paint(reference)
        rows.push({ tag, rendered: a.report.rendered, same: a.pixels === b.pixels &&
          a.hit === b.hit && JSON.stringify(a.report) === JSON.stringify(b.report) })
      }
      frame('cold')
      frame('pan', 501.125, 498.5)
      frame('zoom', 499.75, 500.625, 1.85)
      frame('dense', 500, 500, .357)
      frame('dense pan', 506.25, 503.125, .357)
      frame('new window', 210, 230)
      frame('return')
      fast.setSelection([selected])
      reference.setSelection([selected])
      frame('selection')
      fast.setSelection([])
      reference.setSelection([])
      frame('deselection')
      await doc.transact('new position', tx => tx.updateObject(selected, { payload: { end: [502, 497, 0] } }))
      frame('revision')
      await doc.transact('mixed', tx => {
        tx.updateObject(selected, { payload: { trueColor: 0xff3100, transparency: 70 } })
        tx.createEntity('CIRCLE', { center: [501, 499, 0], radius: 5 })
      })
      frame('mixed')
      await doc.undo()
      frame('undo')
      fast.dispose()
      reference.dispose()
      return rows
    }, ratio)
    expect(results.every(r => r.rendered >= 512)).toBe(true)
    expect(results.filter(r => !r.same)).toEqual([])
  })
}
