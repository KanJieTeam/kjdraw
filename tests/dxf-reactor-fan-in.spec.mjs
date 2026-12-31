import test from 'node:test'
import assert from 'node:assert/strict'
import { createKJDrawSDK } from '../packages/kjdraw-sdk/src/sdk.js'
import { KJTransaction } from '../packages/kjdraw-sdk/src/transaction.js'

// Each edge both references the same HATCH reactor and appears in its
// associative source loop. No clocks or machine-specific thresholds.
function fanIn(n) {
  const pairs = [
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$ACADVER',
    1,
    'AC1032',
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'ENTITIES',
  ]
  const pts = Array.from({ length: n }, (_, i) => [
    Math.cos((2 * Math.PI * i) / n),
    Math.sin((2 * Math.PI * i) / n),
  ])
  const handles = pts.map((_, i) => (0x1000 + i).toString(16).toUpperCase())
  for (const [i, [x, y]] of pts.entries()) {
    const [u, v] = pts[(i + 1) % n]
    pairs.push(
      0,
      'LINE',
      5,
      handles[i],
      102,
      '{ACAD_REACTORS',
      330,
      'FADE',
      102,
      '}',
      100,
      'AcDbEntity',
      8,
      '0',
      100,
      'AcDbLine',
      10,
      x,
      20,
      y,
      30,
      0,
      11,
      u,
      21,
      v,
      31,
      0,
    )
  }
  pairs.push(
    0,
    'HATCH',
    5,
    'FADE',
    100,
    'AcDbEntity',
    8,
    '0',
    410,
    'Model',
    100,
    'AcDbHatch',
    10,
    0,
    20,
    0,
    30,
    0,
    210,
    0,
    220,
    0,
    230,
    1,
    2,
    'SOLID',
    70,
    1,
    71,
    1,
    91,
    1,
    92,
    3,
    72,
    0,
    73,
    1,
    93,
    n,
  )
  for (const [x, y] of pts) pairs.push(10, x, 20, y)
  pairs.push(97, n)
  for (const handle of handles) pairs.push(330, handle)
  pairs.push(75, 0, 76, 1, 98, 0, 0, 'ENDSEC', 0, 'EOF', '')
  return pairs.join('\r\n')
}

test('DXF import resolves reactor fan-in without a full target copy per edge', async (t) => {
  const original = KJTransaction.prototype.getObject
  let clones = 0
  t.mock.method(KJTransaction.prototype, 'getObject', function (id) {
    const object = original.call(this, id)
    if (object?.type === 'HATCH') clones++
    return object
  })
  const n = 128
  const doc = await createKJDrawSDK().readDocument(fanIn(n), { format: 'DXF' })
  const rows = doc.listEntities({ ownerId: doc.modelSpaceId })
  const hatch = rows.find((x) => x.type === 'HATCH')
  const lines = rows.filter((x) => x.type === 'LINE')
  assert.equal(lines.length, n)
  for (const line of lines) assert.deepEqual(line.payload.dxfReactorIds, [hatch.id])
  assert.deepEqual(
    hatch.payload.boundaryLoops[0].sourceBoundaryIds,
    lines.map((x) => x.id),
  )
  assert.ok(clones <= 2, 'unexpected detached copies of the shared HATCH: ' + clones)
})
test('missing DXF reactor and boundary handles remain unresolved alongside valid edges', async () => {
  const text = fanIn(5)
    .replace('330\r\nFADE\r\n', '330\r\nDEAD\r\n')
    .replace('330\r\n1000\r\n', '330\r\nBEEF\r\n')
  const doc = await createKJDrawSDK().readDocument(text, { format: 'DXF' })
  const rows = doc.listEntities({ ownerId: doc.modelSpaceId })
  const hatch = rows.find((x) => x.type === 'HATCH')
  const lines = rows.filter((x) => x.type === 'LINE')
  assert.deepEqual(lines[0].payload.unresolvedDxfReactorHandles, ['DEAD'])
  assert.deepEqual(lines[0].payload.dxfReactorIds, [])
  assert.deepEqual(hatch.payload.unresolvedHatchBoundaryHandles, ['BEEF'])
  assert.deepEqual(hatch.payload.boundaryLoops[0].sourceBoundaryIds, [
    '',
    ...lines.slice(1).map((x) => x.id),
  ])
  for (const line of lines.slice(1)) assert.deepEqual(line.payload.dxfReactorIds, [hatch.id])
})
