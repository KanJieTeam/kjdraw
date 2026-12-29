import assert from 'node:assert/strict'
import test from 'node:test'
import { createKJDrawSDK, KJAgentToolSession } from '../src/index.js'
import { createAgentGeometryPreview } from '../src/agent-preview.js'
import { getKJDrawChatCapabilityForRequest, getKJDrawChatToolNamesForRequest } from '../../../apps/playground/agent-chat.js'

async function fixture() {
  const sdk = createKJDrawSDK()
  const document = sdk.createDocument({ units: 'millimeter' })
  await document.transact('Draw', tx => {
    tx.createEntity('LINE', { start: [0, 0, 0], end: [10, 0, 0] }, { id: 'first' })
    tx.createEntity('TEXT', { position: [0, 0], height: 1, text: 'Last label' }, { id: 'last' })
  })
  document.snapshot = () => assert.fail('Full document snapshot requested')
  const session = new KJAgentToolSession(sdk, document)
  return { session, document, expectedRevision: document.revision }
}

test('chat policy, session and paged reads resolve live records without cloning or enumerating the drawing', async () => {
  const { session, document, expectedRevision } = await fixture()
  document.listEntities = () => assert.fail('Unexpected enumeration')
  assert.equal(getKJDrawChatCapabilityForRequest(document, 'Read only'), null)
  assert.ok(getKJDrawChatToolNamesForRequest(document, 'Read only').includes('cad_query_drawing'))
  assert.equal(session.units, 'millimeter')
  const first = await session.call('cad_read_drawing', {})
  assert.deepEqual(first.value.entities.map(e => e.id), ['first', 'last'])
  const layouts = await session.call('cad_read_layouts', { expectedRevision, offset: 0, limit: 2, maxBytes: 8192 })
  assert.ok(layouts.value.layouts.length)
  const query = { expectedRevision, filters: {}, offset: 0, layerOffset: 0, limit: 1, maxLayers: 0, maxBytes: 4096 }
  const page = await session.call('cad_query_drawing', query)
  assert.equal(page.value.nextOffset, 1)
  const next = await session.call('cad_query_drawing', { ...query, offset: page.value.nextOffset })
  assert.equal(next.value.entities[0].id, 'last')
  assert.equal(next.value.nextOffset, null)
  const ids = ['constructor', '__proto__', 'last']
  const byId = await session.call('cad_query_drawing', { ...query, filters: { ids } })
  assert.equal(byId.value.entities[0].id, 'last')
  assert.equal(byId.value.nextOffset, null)
  assert.equal((await session.call('cad_query_drawing', { ...query, expectedRevision: expectedRevision - 1 })).ok, false)
})

test('native HATCH and text budgets are local to their tools and never yield partial matches', async () => {
  const { session, document, expectedRevision } = await fixture()
  const list = document.listEntities.bind(document)
  const records = list()
  // The desktop opt-in test loads an actual million-entity DXF. Repeated references
  // here isolate the independent upper bounds without a million-object allocation.
  let overflow = false
  document.listEntities = filter => {
    assert.ok(filter, 'No unfiltered enumeration')
    if (filter.type === 'HATCH') return overflow ? new Array(250001) : list(filter)
    assert.equal(filter.ownerId, document.spaces.modelSpaceId)
    return overflow ? new Array(100001).fill(records[1]) : [...new Array(250001).fill(records[0]), records[1]]
  }
  const text = () => session.call('cad_find_text', { expectedRevision, search: 'label' })
  const hatch = () => session.call('cad_read_hatch_patterns', { expectedRevision, search: 'SOLID' })
  assert.equal((await text()).value.matches[0].id, 'last')
  assert.equal((await hatch()).value.patterns[0].name, 'SOLID')
  overflow = true
  assert.match((await text()).error.message, /100000/)
  assert.match((await hatch()).error.message, /250000/)
  assert.equal((await session.call('cad_read_drawing', {})).ok, true)
})

test('MOVE previews use only changed records and leave the source drawing untouched', async () => {
  const { document, expectedRevision } = await fixture()
  const fork = document.fork.bind(document)
  const protect = drawing => {
    const entities = drawing.listEntities.bind(drawing), objects = drawing.listObjects.bind(drawing)
    drawing.snapshot = () => assert.fail('Unexpected full snapshot')
    drawing.listEntities = filter => {
      assert.ok(filter, 'No full entity enumeration')
      return entities(filter)
    }
    drawing.listObjects = filter => {
      assert.ok(filter, 'No full object enumeration')
      return objects(filter)
    }
    return drawing
  }
  protect(document)
  document.fork = () => protect(fork())
  const preview = await createAgentGeometryPreview(document, 'MOVE', { ids: ['first'], dx: -4, dy: 3 })
  assert.deepEqual(preview.before.map(e => e.id), ['first'])
  assert.deepEqual(preview.after.map(e => e.id), ['first'])
  assert.deepEqual(preview.before[0].payload.start, [0, 0, 0])
  assert.deepEqual(preview.after[0].payload.start, [-4, 3, 0])
  assert.equal(preview.revision, expectedRevision)
  assert.equal(document.revision, expectedRevision)
  assert.deepEqual(document.getObject('first').payload.start, [0, 0, 0])
  await assert.rejects(createAgentGeometryPreview(document, 'MOVE', { ids: ['first'], dx: 1, dy: 1 }, { maxPreviewBytes: 1 }), /output limit/)
})

test('a preview fails closed if its source version identity was lost even at the same revision', async () => {
  const { document } = await fixture()
  const fork = document.fork.bind(document)
  const other = document.constructor.open(document.toJSON())
  assert.equal(other.revision, document.revision)
  assert.equal(other.id, document.id)
  let calls = 0
  document.fork = () => ++calls === 1 ? other : fork()
  await assert.rejects(createAgentGeometryPreview(document, 'MOVE', { ids: ['first'], dx: 1, dy: 2 }), /Drawing changed/)
})

test('MOVE includes dependent dimension edits and charges them against the 64-change budget', async () => {
  const { document } = await fixture()
  const addDimensions = (from, to) => document.transact('Dimensions', tx => {
    for (let i = from; i < to; i++) tx.createEntity('DIMENSION', {
      dimensionType: 'ALIGNED', definitionPoints: [[5, -3, 0], [0, 0, 0], [10, 0, 0]],
      dimensionAssociations: [
        { definitionPointIndex: 1, entityId: 'first', feature: 'start' },
        { definitionPointIndex: 2, entityId: 'first', feature: 'end' },
      ],
    }, { id: 'dimension-' + i })
  })
  const move = () => createAgentGeometryPreview(document, 'MOVE', { ids: ['first'], dx: 2, dy: 3 })
  await addDimensions(0, 1)
  const preview = await move()
  assert.deepEqual(preview.before.map(e => e.id), ['first', 'dimension-0'])
  assert.deepEqual(preview.after.map(e => e.id), ['first', 'dimension-0'])
  assert.deepEqual(preview.after[1].payload.definitionPoints[1], [2, 3, 0])
  await addDimensions(1, 64)
  await assert.rejects(move(), /changed-entity limit/)
  assert.deepEqual(document.getObject('first').payload.start, [0, 0, 0])
})
