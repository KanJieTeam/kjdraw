import { test, expect } from '@playwright/test'

for (const ratio of [1, 2]) {
  test.describe('draft overlay DPR ' + ratio, () => {
    test.use({ deviceScaleFactor: ratio })
    test('line hover paints a point, then a segment without repainting the scene', async ({ page }) => {
      await page.goto('/docs/latest/geometry/')
      const result = await page.evaluate(async () => {
        const { createKJDrawSDK } = await import('/packages/kjdraw-sdk/src/index.js')
        const { mountKJDrawWorkbench } = await import('/packages/kjdraw-sdk/src/workbench.js')
        const sdk = createKJDrawSDK()
        const doc = sdk.createDocument()
        await doc.transact('reference geometry', tx => {
          tx.createEntity('LINE', { start: [0, 0, 0], end: [10, 10, 0] })
        })
        const root = document.createElement('div')
        root.style.cssText = 'width:900px;height:560px'
        document.body.replaceChildren(root)
        const wb = mountKJDrawWorkbench(root, { sdk, document: doc, showLayers: false, showInspector: false, grid: false })
        await wb.ready
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
        await frame()
        const renderer = wb.renderer
        renderer.resize()
        Object.assign(renderer.camera, { centerX: 50, centerY: 50, scale: 5 })
        renderer.render()
        wb.setTool('line')
        await frame()
        const base = renderer.canvas, overlay = wb.root.querySelector('canvas[data-overlay]')
        const ctx = overlay.getContext('2d')
        const rect = base.getBoundingClientRect(), scale = base.width / rect.width
        const center = renderer.worldToScreen([50, 50])
        function move(type, x) {
          base.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse', pointerId: 1,
            clientX: rect.left + center[0] + x, clientY: rect.top + center[1], button: 0 }))
        }
        function ink(x) {
          const xs = Math.round((center[0] + x) * scale), ys = Math.round(center[1] * scale)
          return ctx.getImageData(xs - 4, ys - 4, 9, 9).data.some((v, i) => i % 4 === 3 && v)
        }
        let renders = 0
        const render = renderer.render.bind(renderer)
        renderer.render = (...args) => { renders++; return render(...args) }
        const before = base.toDataURL()
        move('pointermove', -55)
        const first = ink(-55)
        move('pointermove', 55)
        const moved = !ink(-55) && ink(55)
        move('pointerdown', 55)
        move('pointerup', 55)
        await frame()
        await frame()
        move('pointermove', -55)
        const segment = ink(0)
        const hover = { first, moved, segment, renders, scale, unchanged: before === base.toDataURL() }
        wb.setTool('select')
        const cleared = !ink(0) && !ink(-55) && !ink(55)

        // A failed preview must not redirect future renderer calls or reset
        // the supplied transform. A normal preview still targets the scene.
        ctx.setTransform(2, 0, 0, 3, 4, 5)
        const initial = ctx.getTransform().toString()
        let failed = false
        try {
          renderer.drawPreview([{ type: 'POINT', payload: { invalid: () => {} } }], '#fff', [0, 0], [], ctx)
        } catch { failed = true }
        const preserved = initial === ctx.getTransform().toString()
        const clean = base.toDataURL()
        renderer.drawPreview([{ type: 'LINE', payload: { start: [45, 50, 0], end: [55, 50, 0] } }])
        const restored = base.toDataURL() !== clean && !ink(0)
        wb.dispose()
        return { ...hover, cleared, failed, preserved, restored }
      })
      expect(result.scale).toBeCloseTo(ratio, 1)
      expect(result).toMatchObject({ first: true, moved: true, segment: true, renders: 0,
        unchanged: true, cleared: true, failed: true, preserved: true, restored: true })
    })
  })
}
