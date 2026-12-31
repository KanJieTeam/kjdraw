import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KJDocument,
  createDXFFileAdapter,
  reviewBaseRevision,
  transferReviewNotes,
} from '../packages/kjdraw-sdk/src/index.js'

async function pair({ duplicates = 0, occupied = false } = {}) {
  const docs = []
  for (const current of [false, true]) {
    const doc = KJDocument.create({ units: 'millimeter' })
    const xy = ([x, y]) => (current ? [38000000 - 2 * y, 4000000 + 2 * x, 0] : [x, y, 0])
    await doc.transact('Independent plan', (tx) => {
      const add = (id, type, p) =>
        tx.createEntity(type, p, { id: (current ? 'new-' : 'old-') + id })
      const lines = [
        [
          [0, 0],
          [25, 0],
        ],
        [
          [25, 0],
          [25, 19],
        ],
        [
          [25, 19],
          [3, 19],
        ],
        [
          [3, 19],
          [3, 17],
        ],
        [
          [0, 9],
          [0, 0],
        ],
      ]
      for (const [i, [a, b]] of lines.entries())
        add(i, 'LINE', { start: xy(current ? b : a), end: xy(current ? a : b) })
      add('pipe', 'CIRCLE', { center: xy([10, 10]), radius: current ? 4 : 2 })
      add('curve', 'ARC', {
        center: xy([8, 8]),
        radius: current ? 2 : 1,
        startAngle: current ? Math.PI / 2 : 0,
        endAngle: current ? Math.PI : Math.PI / 2,
      })
      add('run', 'LWPOLYLINE', {
        closed: false,
        vertices: [
          [1, 2],
          [3, 4],
          [9, 9],
        ].map((v, i) => ({ point: xy(v), bulge: i === 0 ? 0.5 : 0 })),
      })
      for (let i = 0; i < duplicates; i++)
        add('copy' + i, 'LINE', { start: xy([0, 0]), end: xy([25, 0]) })
      add('revision', 'CIRCLE', { center: xy(current ? [7, 9] : [6, 9]), radius: current ? 4 : 2 })
      if (!current || occupied)
        add('label', 'TEXT', { text: '检查位置', height: 2, rotation: 0, position: xy([11, 4]) })
    })
    docs.push(doc)
  }
  return docs
}
const plan = (a, b) => reviewBaseRevision(a, b, { noteIds: ['old-label'] })
const approved = { approved: true, ids: ['old-label'] }
test('independent IDs, reversed lines, true arcs and bulges survive rotation, scaling and large offsets', async () => {
  const [a, b] = await pair()
  const r = plan(a, b)
  assert.equal(r.status, 'review')
  assert.equal(r.support, 8)
  assert.deepEqual(r.removed, ['old-revision'])
  assert.deepEqual(r.added, ['new-revision'])
  assert.deepEqual(r.notes[0].position, [37999992, 4000022, 0])
  assert.equal(r.notes[0].height, 4)
  assert.ok(Math.abs(r.notes[0].rotation - Math.PI / 2) < 1e-10)
  assert.ok(Object.isFrozen(r.notes[0].position))
})
test('only reviewed text is appended; original, one-step undo, redo and DXF reopen', async () => {
  const [a, b] = await pair(),
    r = plan(a, b),
    f = a.fingerprint(),
    rev = b.revision,
    records = b.listEntities()
  const [id] = await transferReviewNotes(b, r, approved)
  assert.equal(b.revision, rev + 1)
  assert.equal(a.fingerprint(), f)
  for (const e of records) assert.deepEqual(e, b.getObject(e.id))
  assert.equal(b.getObject(id).payload.text, '检查位置')
  const layerId = b.getObject(id).payload.layerId
  assert.equal(b.getObject(layerId).name, 'KJ_REVIEW')
  assert.ok(await b.undo())
  assert.equal(b.getObject(id) == null, true)
  assert.equal(b.getObject(layerId) == null, true)
  assert.ok(await b.redo())
  const adapter = createDXFFileAdapter(),
    copy = await adapter.read(await adapter.write(b, { version: '2018' }))
  const [label] = copy.listEntities({ type: 'TEXT' })
  assert.equal(label.payload.text, '检查位置')
  assert.equal(copy.getObject(label.payload.layerId).name, 'KJ_REVIEW')
  assert.deepEqual(label.payload.position.slice(0, 2), [37999992, 4000022])
  assert.equal(copy.listEntities().length, records.length + 1)
})
test('forged, stale, wrong document, unchecked or repeated approval fails closed', async () => {
  const [a, b] = await pair(),
    r = plan(a, b),
    rev = b.revision
  await assert.rejects(transferReviewNotes(b, { ...r }, approved))
  await assert.rejects(transferReviewNotes(b.fork(), r, approved))
  for (const options of [
    { ...approved, approved: false },
    { ...approved, ids: [] },
    { ...approved, ids: ['old-label', 'old-label'] },
    { ...approved, ids: ['old-run'] },
  ])
    await assert.rejects(transferReviewNotes(b, r, options))
  const control = new AbortController()
  control.abort()
  await assert.rejects(transferReviewNotes(b, r, { ...approved, signal: control.signal }))
  await a.transact('Changed source', (tx) =>
    tx.updateObject('old-label', { payload: { text: 'other' } }),
  )
  await assert.rejects(transferReviewNotes(b, r, approved), /changed/)
  assert.equal(b.revision, rev)
  const replacement = plan(a, b)
  await transferReviewNotes(b, replacement, approved)
  await assert.rejects(transferReviewNotes(b, replacement, approved))
})
test('coincident records remain a group, and occupied label anchors cannot be copied', async () => {
  const [a, b] = await pair({ duplicates: 3, occupied: true }),
    r = plan(a, b)
  assert.equal(r.clusters.length, 1)
  assert.equal(r.clusters[0].old.length, 4)
  assert.deepEqual(r.skipped, [{ id: 'old-label', reason: 'occupied' }])
  await assert.rejects(transferReviewNotes(b, r, approved))
})
test('overlap count mismatch does not invent identity', async () => {
  const [a, b] = await pair({ duplicates: 2 })
  await b.transact('Erase', (tx) => tx.eraseObject('new-copy1'))
  const r = plan(a, b)
  assert.equal(r.uncertain.length, 1)
  assert.equal(r.uncertain[0].net, -1)
  assert.deepEqual(r.removed, ['old-revision'])
})
test('rotational ambiguity is refused, explicit controls disambiguate', async () => {
  const a = KJDocument.create()
  await a.transact('Square', (tx) => {
    const vertices = [
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ]
    vertices.forEach((v, i) =>
      tx.createEntity('LINE', { start: [...v, 0], end: [...vertices[(i + 1) % 4], 0] }),
    )
  })
  assert.equal(reviewBaseRevision(a, a.fork()).status, 'ambiguous')
  const segment = [
    [0, 0],
    [20, 0],
  ]
  assert.equal(reviewBaseRevision(a, a.fork(), { controls: [segment, segment] }).status, 'review')
  assert.throws(() =>
    reviewBaseRevision(a, a, {
      controls: [
        segment,
        [
          [0, 0],
          [0, 0],
        ],
      ],
    }),
  )
  assert.throws(() => reviewBaseRevision(a, a, { tolerance: 0 }))
  assert.equal(reviewBaseRevision(a, KJDocument.create()).status, 'insufficient')
})
test('concentric round-only drawings lack a rotation reference', async () => {
  const a = KJDocument.create()
  await a.transact('Rings', (tx) =>
    [1, 2, 3, 4].forEach((radius) => tx.createEntity('CIRCLE', { center: [3, 5, 0], radius })),
  )
  assert.equal(reviewBaseRevision(a, a.fork()).status, 'insufficient')
})
