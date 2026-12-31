import test from 'node:test'
import assert from 'node:assert/strict'
import { KJDocument } from '../packages/kjdraw-sdk/src/index.js'

async function fixture() {
  const d = KJDocument.create()
  await d.transact('Starter', (tx) => {
    tx.createEntity(
      'LINE',
      { start: [1, 2, 0], end: [2, 3, 0], extra: { values: [1] }, raw: ['large'] },
      { id: 'a' },
    )
    tx.createEntity('CIRCLE', { center: [20, 20, 0], radius: 5 }, { id: 'b' })
    tx.createEntity('LINE', { start: [4, 5, 0], end: [5, 6, 0] }, { id: 'c' })
  })
  await d.transact('Hide', (tx) => {
    tx.eraseObject('c')
  })
  return d
}

test('model space, selected fields and ordered copies never fetch a full snapshot', async () => {
  const d = await fixture()
  const ownerId = d.spaces.modelSpaceId
  d.snapshot = () => assert.fail('cloned the document')
  assert.equal(d.modelSpaceId, ownerId)
  assert.equal(d.getObjectType('a'), 'LINE')
  assert.equal(d.getObjectType('c'), null)
  assert.equal(d.getObjectType('constructor'), null)
  assert.deepEqual(d.listEntityIds({ ownerId, type: 'line', includeErased: true }), ['a', 'c'])
  assert.deepEqual(d.listEntityIds({ ownerId: 'not-a-space' }), [])
  assert.deepEqual(d.listEntityIds({ ownerId }), ['a', 'b'])
  const fields = d.listEntityPayloadFields(['extra', 'missing'], { ownerId, includeId: true })
  assert.deepEqual(fields, [{ id: 'a', fields: { extra: { values: [1] } } }])
  assert.deepEqual(d.listEntityPayloadFields(['radius']), [{ radius: 5 }])
  assert.throws(() => fields[0].fields.extra.values.push(3), TypeError)
  const ids = ['b', 'a', 'b', 'c', d.namedObjectsDictionaryId, 'missing']
  const copies = d.copyEntitiesById(ids, { omitPayloadFields: ['raw'] })
  assert.deepEqual(
    copies.map((e) => e.id),
    ['b', 'a', 'b'],
  )
  assert.ok(!Object.hasOwn(copies[1].payload, 'raw'))
  copies[1].payload.extra.values.push(2)
  copies[0].payload.radius = 7
  assert.equal(copies[2].payload.radius, 5)
  assert.deepEqual(d.getObject('a').payload.extra.values, [1])
  assert.deepEqual(d.getObject('a').payload.raw, ['large'])
  assert.deepEqual(d.copyEntities({ type: 'circle' }), [copies[2]])
})

test('progressive export pins one revision, reports exact progress and supports cancellation', async () => {
  const d = await fixture()
  const trace = []
  const omitted = ['raw']
  const rows = await d.copyEntitiesProgressively(
    { batchSize: 1, omitPayloadFields: omitted },
    async (count, total) => {
      trace.push([count, total])
      if (count === 1) {
        omitted.push('radius')
        await d.transact('Concurrent', (tx) => tx.updateObject('b', { payload: { radius: 9 } }))
      }
    },
  )
  assert.deepEqual(trace, [
    [1, 2],
    [2, 2],
  ])
  assert.equal(rows[1].payload.radius, 5)
  assert.equal(d.getObject('b').payload.radius, 9)
  const ac = new AbortController()
  await assert.rejects(
    d.copyEntitiesProgressively({ batchSize: 1, signal: ac.signal }, () => ac.abort()),
    { name: 'AbortError' },
  )
  await assert.rejects(d.copyEntitiesProgressively({ signal: ac.signal }), { name: 'AbortError' })
  await assert.rejects(d.copyEntitiesProgressively({ batchSize: 0 }))
  await assert.rejects(
    d.copyEntitiesProgressively({}, () => {
      throw new Error('host stopped')
    }),
    /host stopped/,
  )
  assert.deepEqual(await d.copyEntitiesProgressively(), d.copyEntities())
})
