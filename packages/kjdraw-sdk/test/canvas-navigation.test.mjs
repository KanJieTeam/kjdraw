import assert from 'node:assert/strict'
import test from 'node:test'
import { KJCanvasRenderer } from '../src/canvas-renderer.js'
import { findSnapCandidates } from '../src/snapping.js'
import { navigation } from '../src/canvas-navigation.js'
import { KJDocument } from '../src/document.js'

function surface() {
  const images = [], lines = [], metrics = []
  const context = {
    setTransform() {}, fillRect() {}, save() {}, restore() {}, setLineDash() {}, transform() {},
    beginPath() {}, moveTo() {}, lineTo(x, y) { lines.push([x, y]) }, stroke() {},
    clearRect() { lines.length = 0 }, fillText() {},
    measureText(s) { metrics.push(s); return { width: s.length * 4, actualBoundingBoxAscent: 8 } },
    drawImage(...args) { images.push(args) },
  }
  const canvas = {
    getBoundingClientRect: () => ({ width: 600, height: 400 }),
    width: 600, height: 400, getContext: () => context,
    ownerDocument: { createElement: () => surface().canvas },
  }
  context.canvas = canvas
  return { canvas, images, lines, metrics }
}

async function fixture(n) {
  const doc = KJDocument.create()
  let line, insert
  await doc.transact('build', tx => {
    const block = tx.upsertTableRecord('blockRecords', { type: 'BLOCK_RECORD', name: 'example', payload: { basePoint: [0, 0, 0] } })
    line = tx.createEntity('LINE', { start: [0, 0, 0], end: [1, 0, 0] }, { ownerId: block.id })
    insert = tx.createEntity('INSERT', { blockRecordId: block.id, position: [10, 0, 0] })
    tx.createEntity('INSERT', { blockRecordId: block.id, position: [20, 0, 0] })
    for (const text of ['one','two']) tx.createEntity('TEXT', { text, position: [5, 5, 0], height: 1 })
    for (let i = 0; i < n; i++) tx.createEntity('LINE', { start: [0, 1, 0], end: [3, 1, 0] })
  })
  const state = surface()
  const renderer = new KJCanvasRenderer(state.canvas, { document: doc, grid: false, pixelRatio: 1 })
  Object.assign(renderer.camera, { scale: 1, centerX: 0, centerY: 0 })
  return { ...state, renderer, line, insert, doc }
}

test('projection caches isolate block instances and invalidate child edits, moves, undo and font metrics', async () => {
  const { renderer, doc, line, insert, lines, metrics } = await fixture(1000)
  const endpoints = () => lines.slice(0, 2).map(p => p[0])
  metrics.length = 0
  renderer.render()
  assert.deepEqual(endpoints(), [311, 321])
  renderer.panBy(10, 0)
  assert.deepEqual(endpoints(), [321, 331])
  assert.deepEqual(metrics, ['H', 'H'])
  await doc.transact('move', tx => tx.updateObject(insert.id, { payload: { position: [30, 0, 0] } }))
  assert.deepEqual(endpoints(), [341, 331])
  await doc.transact('definition', tx => tx.updateObject(line.id, { payload: { end: [5, 0, 0] } }))
  assert.deepEqual(endpoints(), [345, 335])
  await doc.undo()
  assert.deepEqual(endpoints(), [341, 331])
  renderer.dispose()
})

test('workbench motion samples the original expanded surface and settles to vectors', async () => {
  const { renderer, images, doc, line } = await fixture(8200)
  renderer.render()
  const motion = navigation.get(renderer)
  let settled = 0
  const preview = () => motion.draw(() => { settled++ })
  preview()
  renderer.panBy(4, 2, { render: false })
  preview()
  assert.equal(images.length, 2)
  assert.equal(images[0][0], images[1][0])
  assert.equal(images[1][1] - images[0][1], -4)
  assert.equal(images[1][2] - images[0][2], -2)
  renderer.panBy(4000, 0, { render: false })
  preview()
  assert.equal(images[2][1], images[0][1])
  motion.finish()
  assert.equal(settled, 1)
  assert.equal(renderer.report.rendered, 0)
  renderer.panBy(-4000, 0)
  preview()
  await doc.transact('replace geometry', tx => tx.updateObject(line.id, { payload: { end: [12, 0, 0] } }))
  assert.equal(renderer.report.navigationPreview, undefined)
  motion.finish()
  assert.equal(settled, 1)
  preview()
  await new Promise(resolve => setTimeout(resolve, 130))
  assert.equal(settled, 2)
  assert.equal(renderer.report.navigationPreview, undefined)
  preview()
  renderer.dispose()
  motion.finish()
  assert.equal(settled, 2)
})

test('workbench reuses a fit overview for fast travel, refreshing after edits and view changes', async () => {
  const { renderer, images, doc, line } = await fixture(8200)
  const motion = navigation.get(renderer)
  motion.enable()
  renderer.fit()
  const initial = { ...renderer.camera }
  const draw = () => motion.draw(() => {})
  for (let step = 1; step <= 3; step++) {
    renderer.panBy(-330, 0, { render: false })
    draw()
    assert.deepEqual(images.at(-1).slice(1), [-330 * step, 0, 600, 400])
    assert.equal(images.at(-1)[0], images[0][0])
  }
  motion.finish()
  assert.equal(renderer.report.rendered, 0)
  Object.assign(renderer.camera, initial)
  renderer.render()
  renderer.zoomAt(16, [300, 200], { render: false })
  draw()
  assert.deepEqual(images.at(-1).slice(1), [-4500, -3000, 9600, 6400])
  renderer.setTheme('light')
  renderer.fit()
  draw()
  assert.notEqual(images.at(-1)[0], images[0][0])
  const prior = images.at(-1)[0]
  await doc.transact('insert child', tx => tx.updateObject(line.id, { payload: { end: [14, 7, 0] } }))
  draw()
  assert.notEqual(images.at(-1)[0], prior)
  renderer.dispose()
})

test('a prepared mixed scene has exact snap bounds ready for the first pointer query', async () => {
  const { renderer, doc } = await fixture(4100)
  const list = doc.listEntities.bind(doc)
  const original = list({ ownerId: doc.spaces.modelSpaceId })
  const options = { modes: ['insertion'], radius: 0.01 }
  const expected = findSnapCandidates(doc, [20, 0], options)
  assert.equal(expected.length, 1)
  let reads = 0
  const indexed = Object.freeze(original.map(entity => {
    if (entity.type !== 'LINE') return entity
    return { ...entity, payload: {
      ...entity.payload, get start() { reads++; return entity.payload.start },
    } }
  }))
  doc.listEntities = args => args?.ownerId === doc.spaces.modelSpaceId ? indexed : list(args)
  await renderer.prepareDocument(doc)
  reads = 0
  assert.deepEqual(findSnapCandidates(doc, [20, 0], options), expected)
  assert.equal(reads, 0, 'first snap must not have to initialize the distant lines')
  renderer.dispose()
})
