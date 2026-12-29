import { test } from 'node:test'
import assert from 'node:assert/strict'
import { KJCanvasRenderer } from '../packages/kjdraw-sdk/src/canvas-renderer.js'
import { createKJDrawSDK, KJ_DEFAULT_SNAP_MODES, KJ_SNAP_MODES } from '../packages/kjdraw-sdk/src/index.js'
import { sceneCursor } from '../packages/kjdraw-sdk/src/snap-scene.js'

function surface() {
  const ctx = {
    setTransform() {}, clearRect() {}, fillRect() {}, save() {}, restore() {}, setLineDash() {},
    beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, stroke() {}, closePath() {}, fill() {},
  }
  const canvas = { width: 640, height: 480, getContext: () => ctx, getBoundingClientRect: () => ({ width: 640, height: 480 }) }
  return new KJCanvasRenderer(canvas, { grid: false, pixelRatio: 1 })
}

async function setup() {
  const sdk = createKJDrawSDK()
  const doc = sdk.createDocument()
  const ids = await doc.transact('Draw snap references', tx => {
    const line = (start, end, visible = true) => tx.createEntity('LINE', { start, end, visible }).id
    const a = line([-2, 0], [2, 0])
    for (let i = 0; i < 384; i++) line([100 + i, 500], [101 + i, 504])
    const b = line([0, -2], [0, 2])
    const c = line([-2, -2], [2, 2])
    const hidden = line([0, 0], [2, 2], false)
    return [a, b, c, hidden]
  })
  const renderer = surface()
  await renderer.prepareDocument(doc)
  renderer.setDocument(doc, { fit: true })
  const list = doc.listEntities.bind(doc)
  let scans = 0
  doc.listEntities = q => { scans++; return list(q) }
  const space = doc.spaces.modelSpaceId
  const compare = (point, options, expected = true) => {
    const before = scans
    const result = sdk.snap(sceneCursor(point, renderer), options)
    assert.equal(scans - before, expected ? 0 : 1, 'document-wide list retrieval count')
    assert.deepEqual(result, sdk.snap(point, options))
    return result
  }
  return { sdk, doc, renderer, space, compare, ids, scans: () => scans }
}

test('first workbench snap reuses a prepared line scene, with unchanged visibility, order and pair budget', async t => {
  const { renderer, doc, space, compare, ids: [a, b, c, hidden] } = await setup()
  t.after(() => renderer.dispose())
  assert(renderer.canSnapScene(doc, space))
  const hits = compare([0, 0], { radius: .2, modes: KJ_DEFAULT_SNAP_MODES })
  assert(hits.every(hit => !hit.entityIds.includes(hidden)))
  for (const mode of KJ_SNAP_MODES) {
    compare([0, 0], { radius: 2, modes: [mode], referencePoint: [1, 1], maxIntersectionPairs: 2 })
  }
  const opts = { radius: .1, modes: ['intersection'], entityIds: [c, b, a], maxIntersectionPairs: 1 }
  assert.deepEqual(compare([0, 0], opts)[0].entityIds, [a, b])
  assert.deepEqual(compare([0, 0], { ...opts, excludeEntityIds: [b] })[0].entityIds, [a, c])
  assert.deepEqual(compare([-5000, -5000], opts), [])
})

test('moving a line beyond indexed extents, undo and redo preserve exact local candidates', async t => {
  const { renderer, doc, compare, ids: [a] } = await setup()
  t.after(() => renderer.dispose())
  const opts = { radius: .1, modes: ['midpoint'], entityIds: [a] }
  assert.equal(compare([0, 0], opts).length, 1)
  await doc.transact('Move', tx => tx.updateObject(a, { payload: { start: [998, 0], end: [1002, 0] } }))
  assert.equal(compare([0, 0], opts).length, 0)
  assert.equal(compare([1000, 0], opts).length, 1)
  await doc.undo()
  assert.equal(compare([0, 0], opts).length, 1)
  await doc.redo()
  assert.equal(compare([1000, 0], opts).length, 1)
  const far = [1e6 + 1e-6, 0]
  await doc.transact('Stretch', tx => tx.updateObject(a, { payload: { start: [-1e6, 0], end: [1e6, 0] } }))
  assert.equal(compare(far, { radius: 1e-8, modes: ['perpendicular'], referencePoint: [far[0], 1] }).length, 1)
})

test('foreign, custom, mixed and unbounded queries fall back and an SDK call cannot reuse a consumed scene cursor', async t => {
  const { sdk, doc, renderer, space, compare, scans } = await setup()
  t.after(() => renderer.dispose())
  const opts = { radius: .1, modes: ['midpoint'] }
  const once = sceneCursor([0, 0], renderer)
  const expected = sdk.snap(once, opts)
  assert.equal(scans(), 0)
  assert.deepEqual(sdk.snap(once, opts), expected)
  assert.equal(scans(), 1)
  compare([0, 0], { modes: ['endpoint'] }, false)
  compare([0, 0], { ...opts, spaceId: 'other' }, false)
  renderer.setSceneProvider({ listEntities: () => [] })
  assert(!renderer.canSnapScene(doc, space))
  compare([0, 0], opts, false)
  renderer.setSceneProvider(null)
  await doc.transact('Add circle', tx => tx.createEntity('CIRCLE', { center: [2, 0], radius: 2 }))
  assert(!renderer.canSnapScene(doc, space))
  assert.equal(compare([2, 0], { ...opts, modes: ['center'] }, false).length, 1)
})

test('large spatial windows deduplicate global and crossing lines in document order after edits', async t => {
  const sdk = createKJDrawSDK(), doc = sdk.createDocument()
  const key = await doc.transact('Crossing cells', tx => {
    let key
    // Interleave far-apart positions so bucket order differs from document order.
    for (let i = 0; i < 10001; i++) {
      const x = i * 37 % 100, y = Math.floor(i / 100)
      const line = tx.createEntity('LINE', i === 47 ? { start: [0, 0], end: [100, 100] }
        : { start: [x, y], end: [x + 6, y + 3] })
      if (i === 47) key = line.id
    }
    return key
  })
  const renderer = surface()
  t.after(() => renderer.dispose())
  renderer.setDocument(doc, { fit: true })
  const space = doc.spaces.modelSpaceId
  function check() {
    const all = doc.listEntities({ ownerId: space })
    for (const [x, y, size] of [[17, 50, 22], [46, 55, 6], [22, 21, 41], [1, 3, 80], [-30, -32, 6]]) {
      const expected = all.filter(({ payload: { start, end } }) =>
        end[0] >= x && end[1] >= y && start[0] <= x + size && start[1] <= y + size)
      const found = renderer.snapCandidates(doc, space, [x, y, x + size, y + size])
      assert.deepEqual(found.map(e => e.id), expected.map(e => e.id))
    }
  }
  check()
  await doc.transact('Move diagonal outside extent', tx =>
    tx.updateObject(key, { payload: { start: [-30, -30], end: [-25, -25] } }))
  renderer.render()
  check()
  await doc.undo()
  renderer.render()
  check()
})
