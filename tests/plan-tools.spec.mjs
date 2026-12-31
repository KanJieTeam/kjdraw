import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJDocument } from '../packages/kjdraw-sdk/src/document.js'
import {
  inspectPlanNetwork,
  inspectPlanFaces,
  inspectPlanLayers,
  previewPlanEdit,
  applyPlanEdit,
  tracePlanPaths,
} from '../packages/kjdraw-sdk/src/plan-tools-topology.js'
import { solvePlanConstraints } from '../packages/kjdraw-sdk/src/plan-tools-solve.js'
import {
  setPlanArray,
  setPlanConstraints,
  readPlanModel,
  syncPlanTools,
} from '../packages/kjdraw-sdk/src/plan-tools-constraints.js'
import { KJTransaction } from '../packages/kjdraw-sdk/src/transaction.js'
import {
  forkRegistry,
  envelope,
  replacementIds,
} from '../packages/kjdraw-sdk/src/object-registry.js'

const drawing = async (fn) => {
  const doc = KJDocument.create()
  await doc.transact('Synthetic fixture', fn)
  return doc
}
const line = (tx, id, start, end) => tx.createEntity('LINE', { start, end }, { id })
const point = (tx, id, position, layerId) =>
  tx.createEntity('POINT', { position, ...(layerId ? { layerId } : {}) }, { id })
const circle = (tx, id, radius, layerId) =>
  tx.createEntity('CIRCLE', { center: [2, 0], radius, ...(layerId ? { layerId } : {}) }, { id })
const box = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
]
const face = (tx, id, vertices, layerId) =>
  tx.createEntity('LWPOLYLINE', { vertices, closed: true, ...(layerId ? { layerId } : {}) }, { id })
const layer = (tx) => tx.upsertTableRecord('layers', { name: 'B', payload: {} }).id
const near = (x, n) => assert.ok(Math.abs(x - n) < 1e-7, x + ' ≈ ' + n)
const length = (p) => Math.hypot(p.start[0] - p.end[0], p.start[1] - p.end[1])
const constraint = (id, kind, entities, value) => ({
  id,
  kind,
  entities,
  ...(value == null ? {} : { value }),
})

test('ordinary single-line edits retain the sparse registry, including unrelated names and active constraints', async () => {
  const doc = await drawing((tx) => {
    line(tx, 'line', [0, 0], [2, 2])
    circle(tx, 'a', 2)
    circle(tx, 'b', 2)
  })
  const verify = () => {
    const before = doc.toJSON()
    const draft = forkRegistry(before, envelope(before))
    const tx = new KJTransaction(draft)
    tx.updateObject('line', { payload: { end: [3, 3, 0] } })
    assert.deepEqual(replacementIds(before, draft), ['line'])
    syncPlanTools(tx, before)
    assert.deepEqual(replacementIds(before, draft), ['line'])
    assert.ok(Object.getOwnPropertyDescriptor(draft, 'objects').get)
    assert.deepEqual(before.objects.line.payload.end, [2, 2, 0])
  }
  verify()
  await doc.transact('Foreign dictionary', (tx) => {
    const key = tx.createObject({
      kind: 'custom',
      type: 'OTHER',
      ownerId: doc.namedObjectsDictionaryId,
    })
    tx.addDictionaryEntry(doc.namedObjectsDictionaryId, 'KJDRAW_PLAN_RELATIONS', key.id)
  })
  verify()
  await doc.undo()
  await doc.transact('Bind other objects', (tx) =>
    setPlanConstraints(tx, [constraint('eq', 'equalRadius', ['a', 'b'])]),
  )
  verify()
})

test('35 · nodes at crossings, pseudo node, overshoot and near miss have distinct witnesses', async () => {
  const doc = await drawing((tx) => {
    line(tx, 'main', [0, 0], [5, 0])
    line(tx, 'continuation', [5, 0], [10, 0])
    line(tx, 'stub', [2, -1], [2, 0.04])
    line(tx, 'short', [8, -1], [8, -0.03])
  })
  const issues = await inspectPlanNetwork(doc.listEntities(), { tolerance: 0.05 })
  assert.deepEqual(issues.find((i) => i.kind === 'pseudo').location, [5, 0])
  assert.deepEqual(issues.find((i) => i.kind === 'overshoot').ids, ['stub'])
  assert.deepEqual(issues.find((i) => i.kind === 'undershoot').location, [8, -0.03])
  assert.equal(issues.filter((i) => i.kind === 'dangle').length, 4)
})

test('36 · tolerance for exterior gaps, exact overlap area, closed void and layer scope', async () => {
  const doc = await drawing((tx) => {
    face(tx, 'a', box(0, 0, 10, 10))
    face(tx, 'b', box(10.05, 0, 10, 10))
    face(tx, 'c', box(18, 0, 10, 10).reverse())
    face(tx, 'other', box(1, 1, 2, 2), layer(tx))
  })
  const layerId = doc.getObject('a').payload.layerId
  const issues = await inspectPlanFaces(doc.listEntities(), { layerId, tolerance: 0.1 })
  near(issues.find((i) => i.kind === 'gap').distance, 0.05)
  near(issues.find((i) => i.kind === 'overlap').area, 20.5)
  assert.equal((await inspectPlanFaces(doc.listEntities(), { layerId, tolerance: 0.01 })).length, 1)
  const frame = await drawing((tx) => {
    face(tx, 'l', box(0, 0, 1, 3))
    face(tx, 'r', box(2, 0, 1, 3))
    face(tx, 'u', box(1, 2, 1, 1))
    face(tx, 'd', box(1, 0, 1, 1))
  })
  const hole = await inspectPlanFaces(frame.listEntities(), { tolerance: 0 })
  assert.equal(hole[0].area, 1)
  assert.equal(hole[0].kind, 'gap')
})

test('37 · strict one-point containment and cross-layer exclusion', async () => {
  const doc = await drawing((tx) => {
    const b = layer(tx)
    face(tx, 'a', box(0, 0, 3, 3))
    face(tx, 'c', box(3, 0, 3, 3))
    point(tx, 'p', [1, 1], b)
    point(tx, 'edge', [3, 1], b)
    face(tx, 'other', box(1, 1, 1, 1), b)
  })
  const scope = {
    layerId: doc.getObject('a').payload.layerId,
    otherLayerId: doc.getObject('p').payload.layerId,
  }
  const contains = await inspectPlanLayers(doc.listEntities(), { ...scope, rule: 'onePoint' })
  assert.deepEqual(
    contains.map((i) => i.ids),
    [['c']],
  )
  const excluded = await inspectPlanLayers(doc.listEntities(), { ...scope, rule: 'exclusive' })
  assert.equal(excluded.length, 1)
  assert.equal(excluded[0].area, 1)
})

test('38 · common-edge preview, atomic apply, undo, stale/forged and inverted edits', async () => {
  const doc = await drawing((tx) => {
    face(tx, 'a', box(0, 0, 5, 5))
    face(tx, 'b', box(5, 0, 5, 5))
  })
  const edit = { kind: 'moveEdge', id: 'a', edge: 1, delta: [1, 0] }
  const p = await previewPlanEdit(doc, edit)
  assert.deepEqual(p.issues, [])
  assert.equal(doc.getObject('a').payload.vertices[1].point[0], 5)
  await assert.rejects(applyPlanEdit(doc, structuredClone(p)), /live preview/)
  await applyPlanEdit(doc, p)
  assert.equal(doc.getObject('b').payload.vertices[0].point[0], 6)
  assert.equal(doc.getObject('a').payload.vertices[1].point[0], 6)
  await assert.rejects(applyPlanEdit(doc, p))
  await doc.undo()
  assert.equal(doc.getObject('b').payload.vertices[0].point[0], 5)
  await assert.rejects(previewPlanEdit(doc, { ...edit, delta: [6, 0] }), /invert/)
})

test('39 · endpoint picks split segments, fork choices lead to two native routes', async () => {
  const doc = await drawing((tx) => {
    face(tx, 'loop', box(0, 0, 4, 2))
    line(tx, 'in', [-2, 0], [0, 0])
    line(tx, 'out', [4, 0], [6, 0])
  })
  const routes = await tracePlanPaths(doc.listEntities(), [-1, 0.01], [5, 0])
  assert.deepEqual(
    routes.map((r) => r.length),
    [6, 10],
  )
  assert.equal(routes[1].branches.length, 2)
  const p = await previewPlanEdit(doc, { kind: 'trace', start: [-1, 0], end: [5, 0], candidate: 1 })
  const [id] = await applyPlanEdit(doc, p)
  assert.equal(doc.getObject(id).payload.closed, false)
  assert.equal(doc.getObject(id).payload.vertices.length, 6)
})

test('40 · subtract reversed overlapping masks from a sketch, islands and interior holes', async () => {
  const doc = await drawing((tx) => {
    face(tx, 'a', box(2, -1, 1, 6))
    face(tx, 'b', box(2.5, -1, 1, 6).reverse())
    face(tx, 'ignored', box(0, 0, 5, 5), layer(tx))
  })
  const layerId = doc.getObject('a').payload.layerId
  const p = await previewPlanEdit(doc, { kind: 'avoid', points: box(0, 0, 5, 4) }, { layerId })
  assert.equal(p.create.length, 2)
  assert.equal(doc.listEntities().length, 3)
  assert.equal((await applyPlanEdit(doc, p)).length, 2)
  const holes = await drawing((tx) => face(tx, 'inner', box(1, 1, 2, 2)))
  const hp = await previewPlanEdit(holes, { kind: 'avoid', points: box(0, 0, 4, 4) })
  assert.equal(hp.create[0].holes.length, 1)
  const [id] = await applyPlanEdit(holes, hp)
  assert.equal(holes.getObject(id).payload.boundaryLoops.length, 2)
})

test('41 · simultaneous joins, length, orthogonality and pinned reference', async () => {
  const doc = await drawing((tx) => {
    line(tx, 'a', [0, 0], [3, 0])
    line(tx, 'b', [4, 1], [4, 5])
  })
  const list = [
    constraint('base', 'fix', ['a']),
    constraint('joint', 'join', ['a', 'b']),
    constraint('angle', 'perpendicular', ['a', 'b']),
    constraint('len', 'equalLength', ['a', 'b']),
  ]
  await doc.transact('Bind', (tx) => setPlanConstraints(tx, list))
  const b = doc.getObject('b').payload
  near(b.start[0], 3)
  near(b.start[1], 0)
  near(b.end[0], 3)
  near(b.end[1], 3)
})

test('42 · bidirectional grip changes, equal angle, symmetry, equal radius and reopen', async () => {
  const doc = await drawing((tx) => {
    line(tx, 'a', [0, 0], [3, 0])
    line(tx, 'b', [0, 0], [0, 6])
    line(tx, 'c', [0, 0], [4, 0])
    line(tx, 'd', [0, 0], [1, 3])
    point(tx, 'p', [2, 3])
    point(tx, 'q', [4, -1])
    circle(tx, 'r', 2)
    circle(tx, 's', 4)
  })
  const list = [
    constraint('eq', 'equalLength', ['a', 'b']),
    constraint('angles', 'equalAngle', ['a', 'b', 'c', 'd']),
    constraint('axis', 'fix', ['c']),
    constraint('mirror', 'symmetric', ['p', 'q', 'c']),
    constraint('rad', 'equalRadius', ['r', 's']),
  ]
  await doc.transact('Bind', (tx) => setPlanConstraints(tx, list))
  const restored = KJDocument.open(doc.serialize())
  assert.equal(readPlanModel(restored).constraints.length, 5)
  const get = (id) => restored.getObject(id).payload
  const angle = (p) => Math.atan2(p.end[1] - p.start[1], p.end[0] - p.start[0])
  near(angle(get('b')) - angle(get('a')), angle(get('d')) - angle(get('c')))
  near(get('p').position[0], get('q').position[0])
  near(get('p').position[1], -get('q').position[1])
  await restored.transact('Drag A', (tx) => {
    tx.updateObject('a', { payload: { start: [0, 0], end: [8, 0] } })
    tx.updateObject('r', { payload: { radius: 7 } })
  })
  near(length(get('b')), 8)
  near(get('s').radius, 7)
  await restored.transact('Drag B', (tx) => {
    tx.updateObject('b', { payload: { start: [0, 0], end: [0, 6] } })
    tx.updateObject('s', { payload: { radius: 5 } })
  })
  near(length(get('a')), 6)
  near(get('r').radius, 5)
  await restored.undo()
  near(length(get('a')), 8)
})

test('43 · independent equations excluded from conflict core, rank detects redundancy and rollback', async () => {
  const doc = await drawing((tx) => {
    line(tx, 'a', [0, 0], [3, 0])
    line(tx, 'b', [0, 0], [0, 6])
  })
  const list = [
    constraint('A', 'length', ['a'], 3),
    constraint('B', 'length', ['a'], 7),
    constraint('C', 'length', ['b'], 4),
  ]
  const result = solvePlanConstraints(doc.listEntities(), list)
  assert.deepEqual(result.conflicts, ['A', 'B'])
  assert.deepEqual(result.release, ['A', 'B'])
  const before = doc.serialize()
  await assert.rejects(
    doc.transact('Conflict', (tx) => setPlanConstraints(tx, list)),
    /A, B/,
  )
  assert.equal(doc.serialize(), before)
  const ok = solvePlanConstraints(doc.listEntities(), [list[0], { ...list[1], value: 3 }, list[2]])
  assert.deepEqual(ok.redundant, ['B'])
})

test('44 · array resizing, stable IDs, source changes after reopen, polar replacement and detach', async () => {
  const doc = await drawing((tx) => circle(tx, 'a', 1))
  const rect = { kind: 'rectangular', source: 'a', rows: 2, columns: 3, dx: 5, dy: 8 }
  await doc.transact('Array', (tx) => setPlanArray(tx, 'grid', rect))
  const restored = KJDocument.open(doc.serialize())
  const ids = readPlanModel(restored).arrays[0].instances
  assert.equal(ids.length, 5)
  await restored.transact('Resize', (tx) =>
    setPlanArray(tx, 'grid', { ...rect, columns: 2, dx: 3 }),
  )
  assert.deepEqual(readPlanModel(restored).arrays[0].instances, ids.slice(0, 3))
  assert.deepEqual(restored.getObject(ids[0]).payload.center, [5, 0, 0])
  await restored.transact('Source', (tx) => tx.updateObject('a', { payload: { radius: 4 } }))
  assert.equal(restored.getObject(ids[2]).payload.radius, 4)
  await restored.transact('Rotate', (tx) =>
    setPlanArray(tx, 'grid', {
      kind: 'polar',
      source: 'a',
      center: [0, 0],
      stepDegrees: 90,
      count: 4,
    }),
  )
  assert.deepEqual(restored.getObject(ids[0]).payload.center, [0, 2, 0])
  await assert.rejects(
    restored.transact('Copy', (tx) => tx.updateObject(ids[0], { payload: { radius: 5 } })),
    /detach/,
  )
  await restored.transact('Detach', (tx) => setPlanArray(tx, 'grid', null))
  assert.equal(restored.listEntities().length, 4)
})

test('fixed anchors, locked dependencies and erasing a live reference cannot partially mutate a model', async () => {
  const doc = await drawing((tx) => {
    circle(tx, 'source', 2)
    circle(tx, 'peer', 2, layer(tx))
    point(tx, 'anchor', [0, 0])
  })
  const eq = constraint('eq', 'equalRadius', ['source', 'peer'])
  const bind = [eq, constraint('fixed', 'fix', ['anchor'])]
  await doc.transact('Bind', (tx) => setPlanConstraints(tx, bind))
  const layerId = doc.getObject('peer').payload.layerId
  await doc.transact('Lock', (tx) => tx.updateObject(layerId, { payload: { locked: true } }))
  const before = doc.serialize()
  await assert.rejects(
    doc.transact('Move anchor', (tx) =>
      tx.updateObject('anchor', { payload: { position: [4, 5] } }),
    ),
    /fixed/,
  )
  await assert.rejects(
    doc.transact('Drive', (tx) => tx.updateObject('source', { payload: { radius: 8 } })),
    /locked/,
  )
  await assert.rejects(
    doc.transact('Erase', (tx) => tx.eraseObject('source')),
    /editable/,
  )
  assert.equal(doc.serialize(), before)
  const bad = solvePlanConstraints(doc.listEntities(), [
    constraint('r', 'radius', ['peer'], 5),
    constraint('held', 'fix', ['peer']),
    constraint('unrelated', 'fix', ['source']),
  ])
  assert.deepEqual(bad.conflicts, ['r', 'held'])
  assert.deepEqual(bad.release, ['r', 'held'])
})

test('constrained master updates its array through the original undoable transaction', async () => {
  const doc = await drawing((tx) => {
    circle(tx, 'a', 2)
    circle(tx, 'b', 2)
  })
  await doc.transact('Bind', (tx) =>
    setPlanConstraints(tx, [constraint('eq', 'equalRadius', ['a', 'b'])]),
  )
  await doc.transact('Array', (tx) =>
    setPlanArray(tx, 'grid', {
      kind: 'rectangular',
      source: 'b',
      rows: 1,
      columns: 3,
      dx: 7,
      dy: 0,
    }),
  )
  const peers = readPlanModel(doc).arrays[0].instances
  await doc.transact('Edit', (tx) => tx.updateObject('a', { payload: { radius: 6 } }))
  for (const id of ['b', ...peers]) near(doc.getObject(id).payload.radius, 6)
  await doc.undo()
  for (const id of ['b', ...peers]) near(doc.getObject(id).payload.radius, 2)
})
