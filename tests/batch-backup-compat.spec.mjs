import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  KJDocument,
  createEntityBatch,
  prepareKjpPackage,
  createKjpPackage,
  openKjpPackage,
} from '../packages/kjdraw-sdk/src/index.js'

const circle = (id) => ({ type: 'CIRCLE', payload: { center: [0, 0, 0], radius: 3 }, options: { id } })
const apply = (document, entities, replaceIds = []) =>
  document.transact('Batch', (transaction) => createEntityBatch({ document, transaction }, { entities, replaceIds }))

test('batch replacement is one reversible edit and leaves unrelated entities alone', async () => {
  const doc = KJDocument.create()
  await apply(doc, [circle('a'), circle('b')])
  const b = doc.getObject('b')
  assert.ok(b)
  await apply(doc, [circle('c')], ['a'])
  assert.deepEqual(doc.getObject('b'), b)
  assert.deepEqual(
    doc
      .listEntities()
      .map((e) => e.id)
      .sort(),
    ['b', 'c'],
  )
  assert.equal(await doc.undo(), true)
  assert.deepEqual(
    doc
      .listEntities()
      .map((e) => e.id)
      .sort(),
    ['a', 'b'],
  )
  assert.equal(await doc.redo(), true)
  assert.deepEqual(
    doc
      .listEntities()
      .map((e) => e.id)
      .sort(),
    ['b', 'c'],
  )
})

test('malformed batch, invalid targets and a late error roll back all replacements', async () => {
  const doc = KJDocument.create()
  await apply(doc, [circle('a')])
  const saved = doc.serialize()
  for (const ids of [['a', 'gone'], ['a', 'a'], [null], 'a', null]) {
    await assert.rejects(apply(doc, [circle('b')], ids))
    assert.equal(doc.serialize(), saved)
  }
  await assert.rejects(apply(doc, [circle('b'), circle('b')], ['a']))
  assert.equal(doc.serialize(), saved)
})

test('KJP plan streams replayable bounded chunks identical to the one-shot archive', async () => {
  const doc = KJDocument.create()
  await apply(doc, [circle('a')])
  const data = new Uint8Array(2097160).fill(27)
  const opts = {
    projectId: 'demo',
    drawings: [doc],
    modifiedAt: '2026-01-01T00:00:00.000Z',
    assets: new Map([['photo', data]]),
    metadata: { title: 'A' },
  }
  const expected = await createKjpPackage(opts)
  const pending = prepareKjpPackage(opts)
  data.fill(91)
  opts.metadata.title = 'B'
  await apply(doc, [circle('b')])
  const plan = await pending
  assert.equal(plan.byteLength, expected.length)
  for (let i = 0; i < 2; i++) {
    const bytes = new Uint8Array(plan.byteLength)
    let offset = 0
    for await (const chunk of plan.chunks()) {
      assert.ok(chunk.length > 0 && chunk.length <= 1048576)
      bytes.set(chunk, offset)
      offset += chunk.length
      chunk.fill(0)
    }
    assert.equal(offset, expected.length)
    assert.ok(Buffer.from(bytes).equals(expected))
    const opened = await openKjpPackage(bytes)
    assert.equal(opened.activeDocument.revision, 1)
    assert.equal(opened.manifest.metadata.title, 'A')
    assert.equal(opened.entries.get('assets/photo')[0], 27)
  }
})

async function collectPlan(plan) {
  const bytes = new Uint8Array(plan.byteLength)
  let offset = 0
  for await (const chunk of plan.chunks()) {
    assert.equal(chunk.byteLength, Math.min(1024 * 1024, plan.byteLength - offset))
    assert.equal(chunk.buffer.byteLength, chunk.byteLength)
    const owned = structuredClone(chunk, { transfer: [chunk.buffer] })
    bytes.set(owned, offset)
    offset += owned.length
  }
  assert.equal(offset, plan.byteLength)
  return bytes
}

function stageMember({ metadata, batches }) {
  const member = JSON.parse(metadata)
  for (const page of batches) Object.assign(member.objects, JSON.parse(page))
  return new Blob([JSON.stringify(member)])
}

test('staged KJP retains all original revisions across concurrent writes and transferable streams', async () => {
  const first = KJDocument.create({ documentId: 'first' })
  const second = KJDocument.create({ documentId: 'second' })
  await apply(
    first,
    Array.from({ length: 530 }, (_, i) => circle('c' + i)),
  )
  const before = first.serialize()
  const assets = { file: new Uint8Array(1048576).fill(37) }
  const opts = { projectId: 'staged', drawings: [first, second], assets, activeDrawing: 'second' }
  let calls = 0
  const plan = await prepareKjpPackage(opts, {
    async stageDrawing(source) {
      if (++calls === 1) {
        assets.file.fill(1)
        await apply(first, [circle('changed')])
        await apply(second, [circle('changed')])
      }
      return stageMember(source)
    },
  })
  assert.equal(calls, 2)
  assert.equal(plan.manifest.activeDrawing, 'second')
  plan.manifest.drawings[0].id = 'modified'
  const [left, right] = await Promise.all([collectPlan(plan), collectPlan(plan)])
  assert.ok(Buffer.from(left).equals(right))
  const opened = await openKjpPackage(left)
  assert.deepEqual(opened.manifest, plan.manifest)
  assert.equal(opened.drawings.get('first').serialize(), before)
  assert.equal(opened.activeDocument.revision, 0)
  assert.equal(opened.entries.get('assets/file')[0], 37)
})

test('KJP staging faults and interrupted writes leave the saved revision usable', async () => {
  const doc = KJDocument.create({ documentId: 'save' })
  const opts = { projectId: 'save', drawings: [doc] }
  const committed = await createKjpPackage(opts)
  await apply(doc, [circle('next')])
  await assert.rejects(prepareKjpPackage(opts, { stageDrawing: async () => new Blob() }), /Incomplete staged/)
  await assert.rejects(
    prepareKjpPackage(opts, {
      async stageDrawing(source) {
        const content = new Uint8Array(await stageMember(source).arrayBuffer())
        content[content.length - 1] ^= 1
        return new Blob([content])
      },
    }),
    /Invalid staged/,
  )
  const staging = new AbortController()
  await assert.rejects(
    prepareKjpPackage(opts, {
      signal: staging.signal,
      async stageDrawing(source) {
        const member = stageMember(source)
        staging.abort()
        return member
      },
    }),
    { name: 'AbortError' },
  )
  const controller = new AbortController()
  const plan = await prepareKjpPackage(
    { ...opts, assets: { extra: new Uint8Array(2097152) } },
    { signal: controller.signal },
  )
  const stream = plan.chunks()[Symbol.asyncIterator]()
  assert.equal((await stream.next()).done, false)
  controller.abort()
  await assert.rejects(stream.next(), { name: 'AbortError' })
  await assert.rejects(prepareKjpPackage(opts, { signal: controller.signal }), { name: 'AbortError' })
  assert.equal((await openKjpPackage(committed)).activeDocument.revision, 0)
  const retry = await openKjpPackage(await collectPlan(await prepareKjpPackage(opts)))
  assert.equal(retry.activeDocument.revision, 1)
})

test('a KJP snapshot owns byte views, rejects mismatched document IDs and reopens independently of Buffer mutation', async () => {
  const doc = KJDocument.create({ documentId: 'input' })
  const raw = Buffer.from('XX' + doc.serialize() + 'YY')
  const assets = Buffer.from([1, 2, 3, 4])
  const opts = {
    projectId: 'views',
    drawings: new Map([['input', raw.subarray(2, -2)]]),
    assets: { view: new DataView(assets.buffer, assets.byteOffset + 1, 2) },
  }
  const pending = prepareKjpPackage(opts)
  raw.fill(0)
  assets.fill(0)
  const archive = Buffer.from(await collectPlan(await pending))
  const opening = openKjpPackage(archive)
  archive.fill(0)
  const opened = await opening
  assert.equal(opened.activeDocument.serialize(), doc.serialize())
  assert.deepEqual([...opened.entries.get('assets/view')], [2, 3])
  await assert.rejects(prepareKjpPackage({ projectId: 'bad', drawings: { alias: doc } }), /drawing id/)
  await assert.rejects(
    createKjpPackage({ projectId: 'bad', drawings: [doc], assets: { ['a'.repeat(65536)]: 'x' } }),
    /ZIP entry name/,
  )
})

test('batch replacement protects hidden, locked, frozen, non-editable and design-owned entities atomically', async () => {
  for (const property of ['locked', 'frozen', 'visible', 'editable', 'design']) {
    const d = KJDocument.create()
    const specs = [circle('editable'), circle('protected')]
    if (property !== 'design') specs[1].payload[property] = ['locked', 'frozen'].includes(property)
    await apply(d, specs)
    if (property === 'design') {
      const { dimensionDriveDefinition, createDesignRelations } = await import('../packages/kjdraw-sdk/src/index.js')
      await d.transact('Bind', (tx) =>
        createDesignRelations(d, tx, 'Keep', dimensionDriveDefinition(d, { driverId: 'protected' })),
      )
    }
    const before = d.serialize()
    await assert.rejects(apply(d, [circle('new')], ['editable', 'protected']), undefined, property)
    assert.equal(d.serialize(), before)
  }
})

test('replacement checks the actual owning document even for a second copy at the same revision', async () => {
  const doc = KJDocument.create()
  await apply(doc, [circle('target')])
  const copy = KJDocument.open(doc.serialize())
  const before = copy.serialize()
  await assert.rejects(copy.transact('Wrong owner', transaction =>
    createEntityBatch({ document: doc, transaction }, { entities: [circle('new')], replaceIds: ['target'] })))
  assert.equal(copy.serialize(), before)
})

test('replacement cannot bypass a layer lock added earlier in the same transaction', async () => {
  const doc = KJDocument.create()
  await apply(doc, [circle('target')])
  const before = doc.serialize()
  const layerId = doc.getTable('layers').currentId
  await assert.rejects(doc.transact('Lock and replace', transaction => {
    transaction.updateObject(layerId, { payload: { locked: true } })
    createEntityBatch({ document: doc, transaction }, { entities: [circle('new')], replaceIds: ['target'] })
  }))
  assert.equal(doc.serialize(), before)
})
