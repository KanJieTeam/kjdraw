import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  KJDocument,
  createDesignRelations,
  readDesignRelations,
  updateDesignRelations,
  dimensionDriveDefinition,
} from '../packages/kjdraw-sdk/src/index.js'

const revise = (doc, changes) => doc.transact('Update', (tx) => updateDesignRelations(doc, tx, 'test', changes))
const bind = (doc, deps) =>
  doc.transact('Bind', (tx) =>
    createDesignRelations(
      doc,
      tx,
      'Test',
      dimensionDriveDefinition(doc, {
        driverId: 'driver',
        dependents: deps.map(([id, relationship]) => ({ id, relationship })),
      }),
      'test',
    ),
  )
const circle = (tx, id, x, y, radius) => tx.createEntity('CIRCLE', { center: [x, y, 0], radius }, { id })
const line = (tx, id, a, b) => tx.createEntity('LINE', { start: [...a, 0], end: [...b, 0] }, { id })

test('length drives oblique parallel and perpendicular segments and an aligned dimension across reopen', async () => {
  const doc = KJDocument.create()
  await doc.transact('Fixture', (tx) => {
    line(tx, 'driver', [1, 2], [4, 6])
    line(tx, 'parallel', [0, 3], [-6, -5])
    line(tx, 'perp', [0, 0], [-4, 3])
    tx.createEntity(
      'DIMENSION',
      {
        dimensionType: 'ALIGNED',
        definitionPoints: [
          [5, 7, 0],
          [1, 2, 0],
          [4, 6, 0],
        ],
      },
      { id: 'dim' },
    )
  })
  await bind(doc, [
    ['parallel', 'parallel'],
    ['perp', 'perpendicular'],
    ['dim', 'alignedDimension'],
  ])
  const loaded = KJDocument.open(doc.serialize())
  await revise(loaded, { length: 10 })
  assert.deepEqual(loaded.getObject('driver').payload.end, [7, 10, 0])
  assert.deepEqual(loaded.getObject('parallel').payload.end, [-12, -13, 0])
  assert.deepEqual(loaded.getObject('perp').payload.end, [-8, 6, 0])
  assert.equal(loaded.getObject('dim').payload.measurement, 10)
  assert.deepEqual(readDesignRelations(loaded)[0].driftedEntityIds, [])
  await loaded.undo()
  assert.deepEqual(loaded.getObject('driver').payload.end, [4, 6, 0])
  await loaded.redo()
  assert.equal(loaded.getObject('dim').payload.measurement, 10)
})

test('radius drives both sides of tangency, concentric clearance and rollback on ring collapse', async () => {
  const doc = KJDocument.create()
  await doc.transact('Fixture', (tx) => {
    circle(tx, 'driver', 2, 3, 5)
    circle(tx, 'inner', 2, 3, 2)
    circle(tx, 'outer', 2, 10, 2)
    line(tx, 'a', [-5, -2], [6, -2])
    line(tx, 'b', [7, 20], [7, -1])
  })
  await bind(doc, [
    ['inner', 'concentric'],
    ['outer', 'externalTangent'],
    ['a', 'lineTangent'],
    ['b', 'lineTangent'],
  ])
  await revise(doc, { radius: 7 })
  assert.equal(doc.getObject('inner').payload.radius, 4)
  assert.deepEqual(doc.getObject('outer').payload.center, [2, 12, 0])
  assert.deepEqual(doc.getObject('a').payload.start, [-5, -4, 0])
  assert.deepEqual(doc.getObject('b').payload.end, [9, -1, 0])
  const saved = doc.serialize()
  await assert.rejects(revise(doc, { radius: 3 }))
  assert.equal(doc.serialize(), saved)
  await doc.transact('Manual edit', (tx) => tx.updateObject('a', { payload: { end: [9, -4, 0] } }))
  await assert.rejects(revise(doc, { radius: 8 }), /conflict/)
  assert.equal(doc.getObject('driver').payload.radius, 7)
})

test('reject conflicting directions, duplicate bindings and tangency outside the segment', async () => {
  const doc = KJDocument.create()
  await doc.transact('Fixture', (tx) => {
    circle(tx, 'driver', 0, 0, 5)
    line(tx, 'outside', [1, 5], [2, 5])
    line(tx, 'skew', [0, 0], [2, 2])
  })
  const definition = (id, other, relationship) =>
    dimensionDriveDefinition(doc, { driverId: id, dependents: [{ id: other, relationship }] })
  assert.throws(() => definition('driver', 'outside', 'lineTangent'), /outside/)
  assert.throws(() => definition('driver', 'driver', 'concentric'), /duplicate/)
  assert.throws(() => definition('outside', 'skew', 'parallel'), /conflict/)
})

test('never approve a length change lost when writing back to a large model coordinate', async () => {
  const doc = KJDocument.create({ units: 'millimeter' })
  await doc.transact('Fixture', (tx) => line(tx, 'driver', [1e10, 1e10], [1e10 + 1, 1e10]))
  await bind(doc, [])
  const original = doc.serialize()
  await assert.rejects(revise(doc, { length: 1.0000001 }), /precision/)
  assert.equal(doc.serialize(), original)
  await revise(doc, { length: 1.125 })
  assert.equal(doc.getObject('driver').payload.end[0] - 1e10, 1.125)
})

test('a tiny circle cannot bind a line through its centre as a tangent', async () => {
  const doc = KJDocument.create()
  await doc.transact('Fixture', (tx) => {
    circle(tx, 'driver', 0, 0, 1e-9)
    line(tx, 'cross', [-1, 0], [1, 0])
  })
  assert.throws(
    () =>
      dimensionDriveDefinition(doc, {
        driverId: 'driver',
        min: 1e-10,
        dependents: [{ id: 'cross', relationship: 'lineTangent' }],
      }),
    /constraint/,
  )
})

test('oblique constraints preserve length ratios for both directions at survey coordinates', async () => {
  for (const scale of [1e-3, 1, 1e4])
    for (const sign of [-1, 1]) {
      const doc = KJDocument.create()
      const o = scale < 1 ? 0 : 65000000
      await doc.transact('Survey', (tx) => {
        line(tx, 'driver', [o, o], [o + 3 * scale, o + 4 * scale])
        line(tx, 'perp', [o, o], [o - 8 * sign * scale, o + 6 * sign * scale])
      })
      await bind(doc, [['perp', 'perpendicular']])
      const d = KJDocument.open(doc.serialize())
      for (const ratio of [0.5, 1, 2, 0.75, 4]) {
        await revise(d, { length: ratio * 5 * scale })
        const [x, y] = d.getObject('perp').payload.end
        assert.ok(Math.abs(x - o + ratio * 8 * sign * scale) < 1e-8)
        assert.ok(Math.abs(y - o - ratio * 6 * sign * scale) < 1e-8)
      }
      d.snapshot = () => assert.fail('inspection should not copy the entire drawing')
      assert.equal(readDesignRelations(d)[0].driftedEntityIds.length, 0)
    }
})
