import test from 'node:test'
import assert from 'node:assert/strict'
import { KJDocument } from '../packages/kjdraw-sdk/src/document.js'
import {
  applyDraftingExtra,
  previewDraftingExtra,
  precisionCandidates,
  getDraftingSnaps,
  setDraftingSnaps,
  draftingCoordinate,
  draftingSnap,
} from '../packages/kjdraw-sdk/src/drafting-extras.js'

const near = (x, y, tol = 1e-8) => assert.ok(Math.abs(x - y) < tol, `${x} ≠ ${y}`)
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const same = (a, b) => near(distance(a, b), 0)
async function scene() {
  const doc = KJDocument.create()
  await doc.transact('Synthetic', (tx) => {
    const line = (id, start, end, p = {}) => tx.createEntity('LINE', { start, end, ...p }, { id })
    line('A', [0, 0], [12, 0], { color: 5, lineweight: 25 })
    line('B', [12, 0], [12, 2])
    line('C', [12, 2], [14, 2])
    line('D', [12, 2], [12, 4])
    line('X', [5, -3], [5, 3])
    line('hidden', [12, 0], [20, 0], { visible: false })
    for (const [id, center] of [
      ['a1', [0, 10]],
      ['a2', [10, 10]],
      ['a3', [5, 18]],
    ])
      tx.createEntity('CIRCLE', { center, radius: 1 }, { id })
    tx.createEntity(
      'ARC',
      { center: [0, 0], startAngle: 0, endAngle: Math.PI / 2, radius: 2 },
      { id: 'arc' },
    )
    const layer = tx.upsertTableRecord('layers', { name: 'Locked', payload: { locked: true } })
    line('protected', [12, 0], [12, -1], { layerId: layer.id })
    if (doc.spaces.paperSpaceIds[0])
      tx.createEntity(
        'POINT',
        { position: [0, 0] },
        { id: 'paper', ownerId: doc.spaces.paperSpaceIds[0] },
      )
  })
  return doc
}
test('12–13 · previews stop at forks, optionally flood branches and respect space, visibility and locks', async () => {
  const d = await scene(),
    p = previewDraftingExtra(d, { tool: 12, ids: ['A'] })
  assert.deepEqual(p.selection, ['A', 'B'])
  assert.deepEqual(p.branches, ['C', 'D'])
  assert.deepEqual(previewDraftingExtra(d, { tool: 12, ids: ['A', 'C'] }).selection, [
    'A',
    'B',
    'C',
  ])
  assert.deepEqual(previewDraftingExtra(d, { tool: 12, ids: ['A'], allBranches: true }).selection, [
    'A',
    'B',
    'C',
    'D',
  ])
  const inverse = previewDraftingExtra(d, { tool: 13, ids: ['A'] }).selection
  assert.deepEqual(inverse, ['B', 'C', 'D', 'X', 'a1', 'a2', 'a3', 'arc'])
  assert.throws(() => previewDraftingExtra(d, { tool: 12, ids: ['protected'] }))
})
test('14–17 · layer overrides, intersection, distance and division snap, locked Cartesian and polar origin', async () => {
  const d = await scene(),
    id = d.getObject('A').payload.layerId
  const snap = (p, opts = {}) => draftingSnap(p, { document: d, radius: 0.12, ...opts })
  setDraftingSnaps(d, { layers: { [id]: ['intersection'] } })
  assert.equal(snap([5, 0]).mode, 'intersection')
  assert.equal(snap([0, 0]), undefined)
  setDraftingSnaps(d, { layers: { [id]: [] } })
  assert.equal(snap([5, 0]), undefined)
  setDraftingSnaps(d, { layers: {}, distance: 2, divisions: 3, origin: [8, 2] })
  assert.equal(snap([2.05, 0], { entityIds: ['A'] }).role, 'distance-start')
  assert.equal(snap([9.95, 0]).role, 'distance-end')
  assert.equal(snap([4, 0]).role, 'division')
  assert.equal(snap([-0.5, 10 + Math.sqrt(3) / 2], { entityIds: ['a1'] }).role, 'division')
  assert.equal(snap([4, 0], { excludeEntityIds: ['A'] }), undefined)
  same(snap([Math.sqrt(3), 1]).point, [Math.sqrt(3), 1])
  assert.equal(draftingCoordinate(d, '@2,3'), '10,5')
  assert.equal(draftingCoordinate(d, '@2<90'), '8,4')
  setDraftingSnaps(d, { origin: null })
  assert.equal(draftingCoordinate(d, '@2,3'), '@2,3')
  assert.deepEqual(getDraftingSnaps(KJDocument.create()), {})
  assert.throws(() => setDraftingSnaps(d, { divisions: 0 }))
})
test('18–19 · paint multiple targets and align with optional uniform scale. Stale and protected edits roll back', async () => {
  const d = await scene(),
    v = d.revision
  await applyDraftingExtra(d, { tool: 18, ids: ['A', 'B', 'C'] }, v)
  assert.equal(d.getObject('B').payload.color, 5)
  assert.equal(d.getObject('C').payload.lineweight, 25)
  await assert.rejects(applyDraftingExtra(d, { tool: 18, ids: ['X', 'B'] }, v))
  await assert.rejects(
    applyDraftingExtra(d, { tool: 18, ids: ['X', 'B', 'protected'] }, d.revision),
  )
  assert.equal(d.getObject('B').payload.color, 5)
  const input = {
    tool: 19,
    ids: ['A'],
    points: [
      [0, 0],
      [2, 3],
      [12, 0],
      [2, 27],
    ],
  }
  same(previewDraftingExtra(d, input).change[0].spec.payload.end, [2, 15])
  await applyDraftingExtra(d, { ...input, scale: true }, d.revision)
  same(d.getObject('A').payload.end, [2, 27])
  await d.undo()
  same(d.getObject('A').payload.end, [12, 0])
})
test('20–22 · ticks and splits, single undo move/rotation, independent orbit and spin', async () => {
  const d = await scene(),
    input = { tool: 20, ids: ['A', 'a1'], count: 3, length: 1 }
  const p = previewDraftingExtra(d, input)
  assert.equal(p.create.length, 5)
  assert.equal(d.revision, p.revision)
  const created = await applyDraftingExtra(d, { ...input, split: true }, p.revision)
  assert.equal(created.length, 11)
  assert.equal(d.getObject('A'), null)
  assert.equal(created.filter((id) => d.getObject(id).type === 'ARC').length, 3)
  await d.undo()
  const rev = d.revision
  await applyDraftingExtra(
    d,
    {
      tool: 21,
      ids: ['A'],
      points: [
        [0, 0],
        [10, 5],
      ],
      angle: 90,
    },
    rev,
  )
  same(d.getObject('A').payload.end, [10, 17])
  assert.equal(d.revision, rev + 1)
  await d.undo()
  const [id] = await applyDraftingExtra(
    d,
    { tool: 22, ids: ['A'], points: [[0, 0]], angle: 90, spin: 0, count: 1 },
    d.revision,
  )
  same(d.getObject(id).payload.start, [-6, 6])
  same(d.getObject(id).payload.end, [6, 6])
  assert.equal(d.validate().valid, true)
})
test('24–30 · every candidate is geometrically valid, including all eight circle tangencies', async () => {
  const d = await scene(),
    solutions = (tool, ids, options = {}) =>
      previewDraftingExtra(d, { tool, ids, ...options }).alternatives.map((e) => e.payload)
  const rays = solutions(24, ['A', 'B'], { length: 8 })
  assert.equal(rays.length, 4)
  for (const ray of rays) near(distance(ray.start, ray.end), 8)
  const tangents = solutions(25, ['a1', 'a2'])
  assert.equal(tangents.length, 4)
  for (const { start: a, end: b } of tangents) {
    near(distance(a, [0, 10]), 1)
    near(distance(b, [10, 10]), 1)
    near(a[0] * (b[0] - a[0]) + (a[1] - 10) * (b[1] - a[1]), 0)
  }
  const perpendicular = solutions(26, ['A', 'a1'])
  assert.equal(perpendicular.length, 2)
  for (const l of perpendicular) {
    near(l.start[0], l.end[0])
    near(Math.abs(l.end[0]), 1)
  }
  const fixed = solutions(27, [], {
    points: [
      [0, 0],
      [6, 0],
    ],
    radius: 5,
  })
  assert.equal(fixed.length, 2)
  near(fixed[0].center[1], -4)
  const apollonius = solutions(28, ['a1', 'a2', 'a3'])
  assert.equal(apollonius.length, 8)
  for (const o of apollonius)
    for (const p of [
      [0, 10],
      [10, 10],
      [5, 18],
    ])
      near(Math.abs(distance(o.center, p) - o.radius), 1)
  const through = solutions(29, ['a1', 'a2'], { points: [[6, 17]] })
  assert.equal(through.length, 4)
  for (const o of through) near(distance(o.center, [6, 17]), o.radius)
  const [id] = await applyDraftingExtra(d, { tool: 30, ids: ['A'], points: [[14, 2]] }, d.revision)
  same(d.getObject(id).payload.center, [12, 2])
  same(d.getObject('A').payload.end, [12, 0])
  assert.throws(() => solutions(30, ['A'], { points: [[20, 0]] }))
})
test('31 · focal distance, four-point solution and incircle projected into a convex quadrilateral', () => {
  for (const [ellipse, points] of [
    [
      'focus',
      [
        [-4, 0],
        [4, 0],
        [0, 3],
      ],
    ],
    [
      'four',
      [
        [5, 0],
        [0, 3],
        [-5, 0],
        [0, -3],
      ],
    ],
    [
      'inscribed',
      [
        [-5, -3],
        [5, -3],
        [5, 3],
        [-5, 3],
      ],
    ],
  ]) {
    const e = precisionCandidates({ tool: 31, ellipse, points })[0].payload
    near(e.ratio, 0.6)
    same(e.center, [0, 0])
    near(Math.hypot(...e.majorAxis), 5)
  }
  const points = [
    [1, 0],
    [11, -1],
    [8, 6],
    [0, 4],
  ]
  const {
    center,
    majorAxis: [a, b],
    ratio,
  } = precisionCandidates({ tool: 31, ellipse: 'inscribed', points })[0].payload
  points.forEach(([x, y], i) => {
    const [u, v] = points[(i + 1) % 4],
      nx = y - v,
      ny = u - x
    near(
      Math.abs(nx * (center[0] - x) + ny * (center[1] - y)),
      Math.hypot(nx * a + ny * b, ratio * (ny * a - nx * b)),
    )
  })
})
test('32–34 · editable stroke, sampled curves and involute gear. Reject invalid expressions and unbounded work', async () => {
  const d = await scene()
  const inputs = [
    {
      tool: 32,
      points: [
        [0, 0],
        [1, 1],
        [2, 1],
      ],
    },
    { tool: 33, x: '2*cos(t)', y: '2*sin(t)', from: 0, to: Math.PI, step: Math.PI / 2 },
    { tool: 33, y: '-x^2+3', from: 0, to: 2, step: 1 },
    { tool: 34, points: [[0, 0]], count: 20, module: 2 },
  ]
  const payloads = []
  for (const input of inputs) {
    const [id] = await applyDraftingExtra(d, input, d.revision)
    assert.equal(d.getObject(id).type, 'LWPOLYLINE')
    payloads.push(d.getObject(id).payload)
  }
  assert.equal(payloads[0].vertices.length, 3)
  same(payloads[1].vertices[1].point, [0, 2])
  same(payloads[2].vertices[2].point, [2, -1])
  const radii = payloads[3].vertices.map((v) => Math.hypot(...v.point))
  near(Math.max(...radii), 22)
  near(Math.min(...radii), 17.5)
  assert.equal(payloads[3].closed, true)
  for (const y of ['1/0', 'sqrt(-1)', 'globalThis', 'x; 2', 'Math.sin(t)', 'cos('])
    assert.throws(() => precisionCandidates({ tool: 33, y }))
  assert.throws(() => precisionCandidates({ tool: 33, step: 1e-12 }))
  assert.equal(d.validate().valid, true)
})

test('34 · optional SPURGEAR command registers, commits once, validates and unloads', async () => {
  const { createKJDrawSDK } = await import('../packages/kjdraw-sdk/src/sdk.js')
  const { registerSpurGearPlugin } = await import('../packages/kjdraw-sdk/src/drafting-extras.js')
  const sdk = createKJDrawSDK(),
    doc = sdk.createDocument(),
    plugin = registerSpurGearPlugin(sdk)
  const args = { center: [20, 40], module: 2, teeth: 20 }
  const result = await sdk.executeCommand('SPURGEAR', args, { document: doc })
  assert.equal(result.type, 'LWPOLYLINE')
  assert.equal(doc.revision, 1)
  await assert.rejects(sdk.executeCommand('SPURGEAR', { ...args, module: -1 }, { document: doc }))
  await doc.undo()
  assert.equal(doc.listEntities().length, 0)
  plugin.dispose()
  await assert.rejects(sdk.executeCommand('SPURGEAR', args, { document: doc }))
})
