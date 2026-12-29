import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createKJDrawSDK, prepareSnapIndex, findSnapCandidates, KJ_DEFAULT_SNAP_MODES } from '../packages/kjdraw-sdk/src/index.js'

// An uncached, mutable list exercises the original full scan on the same
// records. Keep the intersection pair budget and sort tie order observable.
function scan(doc, cursor, options) {
  return findSnapCandidates({
    spaces: doc.spaces,
    getTable: k => doc.getTable(k),
    listEntities: query => [...doc.listEntities(query)],
  }, cursor, options)
}

async function drawing(count) {
  const doc = createKJDrawSDK().createDocument()
  const ids = await doc.transact('Draw references', tx => {
    const line = (start, end) => tx.createEntity('LINE', { start, end }).id
    const a = line([-2, 0], [2, 0])
    for (let i = 0; i < count; i++) line([i + 200, 700], [i + 203, 704])
    const b = line([0, -2], [0, 2])
    const c = line([-2, -2], [2, 2])
    const d = line([-1e6, 1], [1e6, 1])
    return [a, b, c, d]
  })
  return { doc, ids }
}

for (const n of [0, 307]) test('include/exclude order and intersection budgets, filler count ' + n, async () => {
  const { doc, ids } = await drawing(n)
  const [a, b, c] = ids
  const point = [0, 0]
  const opts = { radius: .1, modes: ['intersection'], maxIntersectionPairs: 1, entityIds: [c, b, a] }
  const query = extra => findSnapCandidates(doc, point, { ...opts, ...extra })
  assert.deepEqual(query({})[0].entityIds, [a, b])
  assert.deepEqual(query({ excludeEntityIds: [b] })[0].entityIds, [a, c])
  assert.deepEqual(query({ excludeEntityIds: [a, c] }), [])
  assert.deepEqual(query({ entityIds: [] }), [])
  for (const excludeEntityIds of [[], [b, b], [a, b]]) {
    const o = { ...opts, excludeEntityIds, modes: KJ_DEFAULT_SNAP_MODES, referencePoint: [1, 1] }
    assert.deepEqual(findSnapCandidates(doc, point, o), scan(doc, point, o))
  }
})

test('line bounds follow update, undo, redo, insertion and erase on the same document', async () => {
  const { doc, ids: [a] } = await drawing(360)
  const at = x => findSnapCandidates(doc, [x, 0], { radius: .01, modes: ['midpoint'] }).map(r => r.entityIds[0])
  assert.ok(at(0).includes(a))
  await doc.transact('Move', tx => tx.updateObject(a, { payload: { start: [498, 0], end: [502, 0] } }))
  assert.ok(!at(0).includes(a))
  assert.deepEqual(at(500), [a])
  await doc.undo()
  assert.ok(at(0).includes(a))
  assert.deepEqual(at(500), [])
  await doc.redo()
  assert.deepEqual(at(500), [a])
  const next = await doc.transact('Add', tx => tx.createEntity('LINE', { start: [499, 0], end: [501, 0] }).id)
  assert.deepEqual(at(500), [a, next])
  await doc.transact('Erase', tx => tx.eraseObject(a))
  assert.deepEqual(at(500), [next])
})

test('unbounded and curved entities, perpendicular extension margin and exact aperture ties survive the shortlist', async () => {
  const { doc } = await drawing(263)
  await doc.transact('Mixed support', tx => {
    tx.createEntity('RAY', { origin: [-100, 0], direction: [1, 0] })
    tx.createEntity('XLINE', { origin: [0, 100], direction: [0, 1] })
    tx.createEntity('CIRCLE', { center: [0, 0], radius: 2 })
    tx.createEntity('ARC', { center: [0, 0], radius: 1, startAngle: 0, endAngle: Math.PI })
    tx.createEntity('LWPOLYLINE', { vertices: [{ point: [-2, 0], bulge: 1 }, { point: [2, 0] }] })
  })
  for (const [cursor, radius] of [
    [[0, 0], 1], [[.2, 1.5], .8], [[2, 0], .05], [[20, 0], .1], [[0, -80], .01],
    [[0, 2], .1], [[201, 701], 4], [[-1, -1], .01],
  ]) {
    const options = { radius, referencePoint: [5, 1], maxIntersectionPairs: 8 }
    const snaps = findSnapCandidates(doc, cursor, options)
    assert.ok(snaps.length)
    assert.deepEqual(snaps, scan(doc, cursor, options))
  }
  const cursor = [1e6 + 1e-6, 1]
  const options = { radius: 1e-8, referencePoint: [cursor[0], 0], modes: ['perpendicular'] }
  assert.equal(findSnapCandidates(doc, cursor, options)[0].mode, 'perpendicular')
  assert.deepEqual(findSnapCandidates(doc, cursor, options), scan(doc, cursor, options))
})

test('mixed indexed drawings agree with the ordered full scan for both signs of major bulge and large offsets', async () => {
  const doc = createKJDrawSDK().createDocument()
  await doc.transact('Mixed drawing', tx => {
    for (let i = 0; i < 65; i++) {
      const x = i === 64 ? 2 ** 40 : i * 50, y = -x
      tx.createEntity('LINE', { start: [x - 8, y + 3], end: [x + 8, y - 3] })
      tx.createEntity('CIRCLE', { center: [x, y], radius: 6 })
      tx.createEntity('ARC', { center: [x, y], radius: 5, startAngle: .3, endAngle: 4, clockwise: i % 2 === 0 })
      tx.createEntity('LWPOLYLINE', { vertices: [
        { point: [x - 4, y], bulge: i % 2 ? -2 : 2 },
        { point: [x + 4, y], bulge: .000001 }, { point: [x + 6, y + 1] },
      ] })
    }
    tx.createEntity('LINE', { start: [1e110, -1e110], end: [1e110, 1e110] })
  })
  for (const x of [0, 50, 2 ** 40]) {
    const farArc = [x, -x + (x === 50 ? 8 : -8)]
    const tips = findSnapCandidates(doc, farArc, { radius: .001, modes: ['midpoint'] })
    assert.equal(tips.length, 1)
    for (const cursor of [farArc, [x + 5, -x + .5], [x, -x], [x - 4, -x]]) {
      const options = { radius: 3, modes: KJ_DEFAULT_SNAP_MODES, referencePoint: [x + 12, -x + 4], maxIntersectionPairs: 3 }
      assert.deepEqual(findSnapCandidates(doc, cursor, options), scan(doc, cursor, options))
    }
  }
  const cursor = [1e110, 0], options = { radius: 1e-12, modes: ['nearest'] }
  assert.deepEqual(findSnapCandidates(doc, cursor, options), scan(doc, cursor, options))
})

test('cooperative preparation, cancellation and immediate queries agree with a full scan', async () => {
  const { doc } = await drawing(4097)
  const options = { radius: 3, modes: KJ_DEFAULT_SNAP_MODES }
  const cursor = [0, 0]
  const aborted = new AbortController()
  aborted.abort()
  await assert.rejects(prepareSnapIndex(doc, { signal: aborted.signal }), { name: 'AbortError' })
  const pending = prepareSnapIndex(doc)
  assert.deepEqual(findSnapCandidates(doc, cursor, options), scan(doc, cursor, options))
  assert.equal(await pending, true)
  assert.equal(await prepareSnapIndex(doc), true)
  const empty = createKJDrawSDK().createDocument()
  assert.equal(await prepareSnapIndex(empty), false)
})
