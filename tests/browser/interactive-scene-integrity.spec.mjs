import { test, expect } from '@playwright/test'

test('interactive scene matches narrow paints and full-scan picks across camera and history changes', async ({ page }) => {
  await page.goto('/docs/latest/geometry/')
  const result = await page.evaluate(async () => {
    const { createKJDrawSDK } = await import('/packages/kjdraw-sdk/src/sdk.js')
    const { KJCanvasRenderer } = await import('/packages/kjdraw-sdk/src/canvas-renderer.js')
    const { prepareSnapIndex, findSnapCandidates } = await import('/packages/kjdraw-sdk/src/snapping.js')
    const { sceneCursor } = await import('/packages/kjdraw-sdk/src/snap-scene.js')
    const sdk = createKJDrawSDK()
    let doc = sdk.createDocument({ units: 'millimeter' })
    const width = 768, height = 448
    let seed = 87169
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
    const probes = []
    await doc.transact('Mixed indexed scene', tx => {
      const layerId = doc.getTable('layers').currentId
      const add = (id, type, payload) => tx.createEntity(type, { layerId, ...payload }, { id })
      for (let j = 0; j < 24; j++) for (let i = 0; i < 46; i++) {
        const x = 18 + 16 * i, y = 50 + j * 16
        const id = 'cell-' + i + '-' + j
        const type = j % 5 ? 0 : Math.floor(random() * 4)
        const style = { color: j % 6 + 1, lineweight: j % 3 === 2 ? 50 : 25 }
        if (!type) {
          const end = [x + 10, y + (random() < .5 ? 0 : 6)]
          add(id, 'LINE', { ...style, start: [x, y], end })
        } else if (type === 1) add(id, 'CIRCLE', { ...style, center: [x, y], radius: 5 })
        else if (type === 2) add(id, 'ARC', { ...style, center: [x, y], radius: 5, startAngle: 0, endAngle: 2.4 })
        else add(id, 'LWPOLYLINE', { ...style, vertices: [{ point: [x, y] }, { point: [x + 4, y - 3] }, { point: [x + 9, y + 6] }] })
        if (random() < .018) probes.push([x + (type === 1 || type === 2 ? 5 : 0), y])
      }
      const start = [30, 20], end = [125, 20]
      add('bottom', 'LINE', { start, end, color: 1, lineweight: 100 })
      add('top', 'LINE', { start, end, color: 5, transparency: .35 })
      add('crossing', 'LINE', { start: [80, 6], end: [80, 34], color: 4 })
      add('hidden', 'LINE', { start: [145, 20], end: [165, 20], visible: false })
      add('editable', 'LINE', { start: [192, 20], end: [255, 20], color: 3 })
    })
    const all = () => doc.listEntities({ ownerId: doc.spaces.modelSpaceId })
    const scan = { get spaces() { return doc.spaces }, getTable: k => doc.getTable(k), listEntities: () => [...all()] }
    document.body.replaceChildren()
    const make = sceneProvider => {
      const canvas = document.createElement('canvas')
      canvas.style.cssText = 'width:768px;height:448px'
      document.body.append(canvas)
      canvas.getContext('2d', { willReadFrequently: true })
      return new KJCanvasRenderer(canvas, { grid: false, showLineweights: true, pixelRatio: 1, sceneProvider })
    }
    let strip = []
    const actual = make(), reference = make({ listEntities: () => strip, hitCandidates: all })
    const check = (ok, label) => { if (!ok) throw new Error(label) }
    const each = action => { action(actual); action(reference) }
    await actual.prepareDocument(doc)
    check(await prepareSnapIndex(doc), 'expected an indexed snap scene')
    each(renderer => {
      renderer.setDocument(doc, { fit: false })
      Object.assign(renderer.camera, { centerX: width / 2, centerY: height / 2, scale: 1 })
      renderer.render()
    })
    const pixels = () => actual.context.getImageData(0, 0, width, height).data
    const frames = []
    function compare(label) {
      // Keep the camera, backing pixels and paint order identical. Each reference
      // paint has <512 entities and no spatial index. Restrict only the columns
      // we read back, leaving a generous halo for antialiasing and thick lines.
      const image = pixels()
      Object.assign(reference.camera, actual.camera)
      let maxDiff = 0, errors = 0, maxBatch = 0
      for (let left = 0; left < width; left += 128) {
        const lo = actual.screenToWorld([left - 12, 0])[0], hi = actual.screenToWorld([left + 140, 0])[0]
        strip = all().filter(({ payload: p }) => {
          if (p.center) return p.center[0] - p.radius <= hi && p.center[0] + p.radius >= lo
          const xs = p.vertices ? p.vertices.map(v => v.point[0]) : [p.start[0], p.end[0]]
          return Math.min(...xs) <= hi && Math.max(...xs) >= lo
        })
        maxBatch = Math.max(maxBatch, strip.length)
        reference.render()
        const target = reference.context.getImageData(left, 0, 128, height).data
        for (let y = 0; y < height; y++) for (let j = 0; j < 128 * 4; j++) {
          const diff = Math.abs(image[4 * (y * width + left) + j] - target[4 * y * 128 + j])
          // A single stroke with disjoint subpaths and individual strokes
          // use different antialiasing in Chromium (up to 15/255 here).
          if (diff > 24) errors++
          maxDiff = Math.max(diff, maxDiff)
        }
      }
      check(maxBatch < 512, label + ' reference oversized')
      check(!actual.report.unsupported && actual.report.total === all().length, label + ' scene accounting')
      const options = { modes: ['endpoint', 'midpoint', 'center', 'intersection'], radius: 2, maxIntersectionPairs: 64 }
      const samples = [[30,20],[80,20],[155,20],[192,20],[255,20],[340,20],[830,20],...probes]
      let hits = 0, snaps = 0
      for (const xy of samples) {
        const screen = actual.worldToScreen(xy)
        if (screen[0] >= 0 && screen[0] < width && screen[1] >= 0 && screen[1] < height) {
          const picked = r => r.hitTest(screen, 2)?.entity.id
          check(picked(actual) === picked(reference), label + ' hit ' + xy)
          if (picked(actual)) hits++
        }
        const found = findSnapCandidates(doc, xy, options)
        const expected = JSON.stringify(findSnapCandidates(scan, xy, options))
        check(JSON.stringify(found) === expected, label + ' snap ' + xy)
        const scene = findSnapCandidates(doc, sceneCursor(xy, actual), options)
        check(JSON.stringify(scene) === expected, label + ' scene snap ' + xy)
        if (found.length) snaps++
      }
      frames.push({ label, errors, maxDiff, maxBatch, hits, snaps, rendered: actual.report.rendered })
      return image
    }
    const first = compare('initial')
    check(actual.report.hidden === 1 && actual.report.rendered > 1000, 'initial visibility')
    const hit = xy => actual.hitTest(actual.worldToScreen(xy), 1)?.entity.id
    check(!hit([155,20]) && hit([210,20]) === 'editable', 'hidden and visible probes')
    each(r => r.setSelection(['top', 'editable', 'cell-13-7']))
    const selected = compare('selection')
    check(first.some((c, i) => c !== selected[i]), 'selection paint is missing')
    each(r => r.zoomAt(2, [180, 410]).panBy(-73, -12))
    compare('zoom-pan')
    await doc.transact('Move within index', tx => tx.updateObject('editable', { payload: { start: [340, 20], end: [403, 20] } }))
    compare('move')
    check(!hit([210,20]) && hit([370,20]) === 'editable', 'moved pick')
    await doc.transact('Move past original extent', tx => tx.updateObject('editable', { payload: { start: [830, 20], end: [893, 20] } }))
    compare('vacated')
    each(r => r.panBy(-980, 0))
    compare('outside')
    check(hit([850,20]) === 'editable', 'out-of-extent pick')
    await doc.undo()
    compare('undo-outside')
    check(!hit([850,20]), 'stale out-of-extent pick')
    each(r => r.panBy(980, 0))
    compare('undo-inside')
    await doc.undo()
    compare('restored')
    each(r => r.panBy(73, 12).zoomAt(.5, [180, 410]))
    const restored = compare('original-camera')
    check(restored.every((c, i) => c === selected[i]), 'undo left stale pixels in the selected frame')
    await doc.redo()
    compare('redo')
    check(!hit([210,20]) && hit([370,20]) === 'editable', 'redo pick')
    // A compact line-only cluster inside a much larger extent exercises
    // the shared snap scene and repeated pan windows. Keep the reference
    // strips independent of the renderer's spatial cells.
    each(r => r.setDocument(null))
    sdk.closeDocument(doc.id)
    doc = sdk.createDocument({ units: 'millimeter' })
    await doc.transact('Uniform stroke cluster', tx => {
      const layerId = doc.getTable('layers').currentId
      const add = (id, x, y) => tx.createEntity('LINE', { layerId, start: [x, y], end: [x + 9, y + 6] }, { id })
      for (let j = 0; j < 24; j++) for (let i = 0; i < 46; i++) add('item-' + i + '-' + j, 18 + i * 16, 50 + j * 16)
      add('far', 12000, 12000)
      add('marker', 192, 20)
    })
    strip = []
    await actual.prepareDocument(doc)
    each(r => r.setDocument(doc, { fit: false }))
    check(actual.canSnapScene(doc, doc.spaces.modelSpaceId), 'line scene missing')
    const cluster = compare('line cluster')
    each(r => r.panBy(-16, 6))
    compare('line cluster pan')
    await doc.transact('Move marker and change stroke', tx => tx.updateObject('marker', {
      payload: { start: [340, 20], end: [349, 26], color: 1, lineweight: 100 },
    }))
    compare('style edit')
    check(!hit([192, 20]) && hit([340, 20]) === 'marker', 'cached window retained stale geometry')
    await doc.undo()
    each(r => r.panBy(16, -6))
    const reloaded = compare('undo style')
    check(reloaded.every((c, i) => c === cluster[i]), 'undo left stale pixels in the line window')
    each(r => r.dispose())
    sdk.closeDocument(doc.id)
    return frames
  })
  expect(result[0].hits).toBeGreaterThan(8)
  expect(result[0].snaps).toBeGreaterThan(8)
  expect(result.filter(f => f.errors)).toEqual([])
})
