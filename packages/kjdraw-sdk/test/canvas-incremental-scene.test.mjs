import assert from 'node:assert/strict'
import test from 'node:test'
import { KJCanvasRenderer } from '../src/canvas-renderer.js'
import { KJDocument } from '../src/document.js'

function surface() {
  const strokes = [], stack = []
  const ctx = {
    frames: 0, lineWidth: 1, globalAlpha: 1, strokeStyle: '#000', dash: [],
    setTransform() {}, fillRect() {},
    clearRect() { this.frames++; strokes.length = 0 },
    save() { stack.push([this.lineWidth, this.globalAlpha, this.strokeStyle, this.dash]) },
    restore() { [this.lineWidth, this.globalAlpha, this.strokeStyle, this.dash] = stack.pop() },
    setLineDash(values) { this.dash = [...values] },
    beginPath() { this.path = [] },
    moveTo(...point) { this.path.push(point) },
    lineTo(...point) { this.path.push(point) },
    arc(...data) { this.path.push(data) },
    stroke() { strokes.push([this.path, this.lineWidth, this.globalAlpha, this.strokeStyle, this.dash]) },
  }
  const canvas = { width: 600, height: 400, getContext: () => ctx, getBoundingClientRect: () => ({ width: 600, height: 400 }) }
  return { renderer: new KJCanvasRenderer(canvas, { grid: false, pixelRatio: 1, showLineweights: true }), strokes, stack, ctx }
}

test('fit on attach paints once, including transparent overlaps and independent style changes', async () => {
  const doc = KJDocument.create()
  await doc.transact('Styles', tx => {
    for (let i = 0; i < 4; i++) tx.createEntity('LINE', {
      start: [0,0], end: [10,10], color: 1, transparency: i < 2 ? .5 : .25, lineweight: i < 3 ? 25 : 50,
    }, { id: 'line-' + i })
    tx.createEntity('CIRCLE', { center: [20,10], radius: 5, trueColor: 0x112233 })
    tx.createEntity('LINE', { start: [-100,-100], end: [50,0], visible: false })
  })
  const { renderer, ctx, strokes, stack } = surface()
  const frames = ctx.frames
  renderer.setDocument(doc, { fit: true })
  assert.equal(ctx.frames, frames + 1)
  assert.equal(renderer.camera.centerX, 12.5)
  assert.equal(renderer.camera.centerY, 7.5)
  assert.equal(strokes.length, 5)
  assert.deepEqual(strokes[0], strokes[1])
  assert.deepEqual(strokes.map(s => s[2]), [.5, .5, .75, .75, 1])
  assert.deepEqual(strokes.map(s => s[3]), ['#ff0000', '#ff0000', '#ff0000', '#ff0000', '#112233'])
  assert.equal(strokes[3][1], 2 * strokes[2][1])
  renderer.setSelection(['line-1'])
  assert.equal(strokes[1][1], 2)
  assert.equal(strokes[2][3], '#ff0000')
  assert.equal(stack.length, 0)
  renderer.dispose()
})

test('local changes update buckets, global candidates and ordering without enumerating the scene again', async () => {
  const doc = KJDocument.create()
  const at = x => ({ start: [x,0], end: [x + 1,0] })
  await doc.transact('Grid', tx => {
    tx.createEntity('LINE', at(0), { id: 'moving' })
    tx.createEntity('LINE', at(20), { id: 'fixed' })
    tx.createEntity('CIRCLE', { center: [0,4], radius: 1 }, { id: 'ring' })
    for (let i = 0; i < 2500; i++) {
      const x = i % 50, y = Math.floor(i / 50) + 10
      tx.createEntity('LINE', { start: [x,y], end: [x + .5,y] })
    }
  })
  const { renderer, strokes } = surface()
  const list = doc.listEntities.bind(doc)
  let enumerations = 0
  doc.listEntities = options => { enumerations++; return list(options) }
  renderer.setDocument(doc, { fit: true })
  const original = structuredClone(renderer.camera)
  const query = (x, y) => renderer.hitTest(renderer.worldToScreen([x, y]), .1)?.entity.id
  const move = x => doc.transact('Move', tx => {
    tx.updateObject('moving', { payload: at(x) })
    tx.updateObject('ring', { payload: { center: [x,4] } })
  })
  const inspect = x => {
    Object.assign(renderer.camera, { centerX: x, centerY: 2, scale: 50 })
    renderer.render()
    assert.equal(query(x + .5, 0), 'moving')
    assert.equal(query(x + 1, 4), 'ring')
    assert.equal(renderer.report.rendered, x === 20 ? 3 : 2)
    assert.equal(strokes.length, renderer.report.rendered)
    const ids = renderer.selectBox(renderer.worldToScreen([x - .2, -1]), renderer.worldToScreen([x + 1.2, 1]))
    assert.deepEqual(ids, x === 20 ? ['moving', 'fixed'] : ['moving'])
  }
  inspect(0)
  await move(20)
  inspect(20)
  assert.equal(query(.5, 0), undefined)
  await move(10000)
  inspect(10000)
  Object.assign(renderer.camera, original)
  renderer.render()
  assert.equal(renderer.report.culled, 2)
  await doc.undo()
  inspect(20)
  await doc.redo()
  inspect(10000)
  await move(0)
  inspect(0)
  assert.equal(enumerations, 1)
  await doc.transact('Erase', tx => tx.eraseObject('moving'))
  assert.equal(query(.5, 0), undefined)
  assert.equal(renderer.report.total, 2502)
  assert.equal(enumerations, 2)
  renderer.dispose()
})

test('preparing a scene leaves the live drawing alone, reuses one index and rejects stale revisions', async () => {
  const { renderer, ctx } = surface()
  const first = KJDocument.create(), second = KJDocument.create()
  await second.transact('line', tx => tx.createEntity('LINE', { start: [0, 0], end: [10, 10] }))
  renderer.setDocument(first)
  const frames = ctx.frames
  const list = second.listEntities.bind(second)
  let calls = 0
  second.listEntities = options => { calls++; return list(options) }
  await assert.rejects(renderer.prepareDocument(second, { signal: AbortSignal.abort() }), /abort/i)
  await renderer.prepareDocument(second)
  assert.equal(renderer.document, first)
  assert.equal(ctx.frames, frames)
  assert.equal(calls, 1)
  renderer.setDocument(second, { fit: true })
  assert.equal(ctx.frames, frames + 1)
  assert.equal(calls, 1)
  assert.equal(renderer.report.rendered, 1)
  renderer.setDocument(first)
  await renderer.prepareDocument(second)
  await second.transact('add', tx => tx.createEntity('CIRCLE', { center: [12, 5], radius: 2 }))
  renderer.setDocument(second, { fit: true })
  assert.equal(renderer.report.rendered, 2)
  renderer.dispose()
})

test('solid line runs only share a stroke when disjoint and preserve ordered primitives', async () => {
  const doc = KJDocument.create()
  await doc.transact('Rows of separated lines', tx => {
    for (let i = 0; i < 600; i++) {
      const x = i % 30 * 15, y = Math.floor(i / 30) * 10
      tx.createEntity('LINE', { start: [x, y], end: [x + 4, y + 3], color: 2 }, { id: 'segment-' + i })
    }
    for (let i = 0; i < 2; i++) tx.createEntity('LINE', { start: [5, 5], end: [15, 15], transparency: .5 })
  })
  const { renderer, ctx, strokes, stack } = surface()
  renderer.setDocument(doc, { fit: true })
  const reference = strokes.flatMap(([points]) => points)
  assert.equal(strokes.length, 602)
  Object.assign(ctx, { lineCap: 'butt', globalCompositeOperation: 'source-over' })
  const result = renderer.render()
  assert.equal(result.rendered, 602)
  assert.ok(strokes.length < 60)
  assert.deepEqual(strokes.flatMap(([points]) => points), reference)
  assert.deepEqual(strokes.slice(-2).map(s => [s[0].length, s[2]]), [[2, .5], [2, .5]])
  renderer.setSelection(['segment-17'])
  assert.equal(strokes.filter(s => s[1] === 2 && s[0].length === 2).length, 1)
  assert.equal(stack.length, 0)
  renderer.dispose()
})

test('DXF source positions are hints, including repeated and stale indices after edits', async () => {
  const doc = KJDocument.create(), { renderer } = surface()
  const at = x => ({ start: [x, 0], end: [x + 2, 0] })
  await doc.transact('import', tx => {
    for (const [i, entityIndex] of [0, 0, 2, 9000, -1, '5', 1.5].entries()) {
      tx.createEntity('LINE', at(i * 10), { id: 'line-' + i, source: { format: 'DXF', entityIndex } })
    }
  })
  const list = doc.listEntities.bind(doc)
  let scans = 0
  doc.listEntities = options => { scans++; return list(options) }
  await renderer.prepareDocument(doc)
  renderer.setDocument(doc, { fit: true })
  const hit = x => renderer.hitTest(renderer.worldToScreen([x + 1, 0]), .1)?.entity.id
  for (let i = 0; i < 7; ++i) assert.equal(hit(i * 10), 'line-' + i)
  await doc.transact('move', tx => {
    tx.updateObject('line-0', { payload: at(5) })
    tx.updateObject('line-1', { payload: at(15) })
  })
  assert.equal(hit(5), 'line-0')
  assert.equal(hit(15), 'line-1')
  assert.equal(hit(0), undefined)
  assert.equal(hit(10), undefined)
  assert.equal(scans, 1)
  await doc.transact('erase', tx => tx.eraseObject('line-0'))
  assert.equal(hit(5), undefined)
  assert.equal(hit(15), 'line-1')
  await doc.transact('shifted', tx => tx.updateObject('line-2', { payload: at(25) }))
  assert.equal(hit(25), 'line-2')
  assert.equal(hit(20), undefined)
  await doc.undo()
  assert.equal(hit(20), 'line-2')
  renderer.dispose()
})

test('a prepared scene matches direct attach for subpixel DXF lines and fallback bounds', async () => {
  const doc = KJDocument.create()
  await doc.transact('import', tx => {
    for (let i = 0; i < 1024; i++) {
      tx.createEntity('LINE', { start: [i, i], end: [i + .01, i] }, {
        source: { format: 'DXF', entityIndex: i % 2 ? 0 : i },
      })
    }
  })
  const { renderer } = surface()
  renderer.setDocument(doc, { fit: true })
  const direct = renderer.report
  assert.equal(direct.overviewEntities, 1024)
  renderer.setDocument(null)
  await renderer.prepareDocument(doc)
  renderer.setDocument(doc, { fit: true })
  assert.deepEqual(renderer.report, direct)
  renderer.dispose()
})
