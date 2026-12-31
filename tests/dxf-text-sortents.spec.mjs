import test from 'node:test'
import assert from 'node:assert/strict'
import { applyDXFTextPatch, previewDXFTextPatch } from '../packages/kjdraw-sdk/src/dxf-preserve.js'

const edits = [{ handle: '7A', expectedText: 'before', text: 'after' }]
const table = [0, 'SORTENTSTABLE', 5, 'F0', 330, 'E1', 100, 'AcDbSortentsTable', 330, 'E2']
function drawing(objects, extra = [], value = 'before') {
  return new TextEncoder().encode(
    [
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
      0,
      'TEXT',
      5,
      '7A',
      100,
      'AcDbEntity',
      8,
      '0',
      100,
      'AcDbText',
      10,
      0,
      20,
      0,
      40,
      2,
      1,
      value,
      100,
      'AcDbText',
      ...extra,
      0,
      'ENDSEC',
      0,
      'SECTION',
      2,
      'OBJECTS',
      ...objects,
      0,
      'ENDSEC',
      0,
      'EOF',
      '',
    ].join('\r\n'),
  )
}

test('DXF patches preserve repeated sort keys in SORTENTSTABLE', async () => {
  const objects = [
    ...table,
    331,
    '0',
    5,
    '7A',
    331,
    'A2',
    5,
    '0',
    331,
    'A1',
    5,
    '007a',
    331,
    '7A',
    999,
    'sort order',
    5,
    '7A',
  ]
  const bytes = drawing(objects)
  const plan = await previewDXFTextPatch(bytes, edits)
  const output = await applyDXFTextPatch(bytes, plan)
  assert.deepEqual(output, drawing(objects, [], 'after'))
  assert.deepEqual(bytes, drawing(objects))
})

test('DXF patches still refuse real handle collisions in entities and sorting objects', async () => {
  for (const [objects, extra] of [
    [[0, 'SORTENTSTABLE', 5, '7a', 100, 'AcDbSortentsTable', 331, 'AB', 5, 'CA']],
    [[...table, 331, 'AA', 5, '9A', 5, '7A']],
    [[...table, 331, 'AB', 5, 'AA', 0, 'DICTIONARY', 5, '007A']],
    [[...table, 331, 'AB', 0, 'DICTIONARY', 5, '7A']],
    [
      [...table, 331, 'AB', 5, '7A'],
      [0, 'LINE', 5, '007A'],
    ],
    [[0, 'OTHER', 5, 'F1', 100, 'AcDbSortentsTable', 331, 'AB', 5, '7A']],
    [[0, 'SORTENTSTABLE', 5, 'F1', 100, 'OtherClass', 331, 'AB', 5, '7A']],
    [[0, 'SORTENTSTABLE', 100, 'AcDbSortentsTable', 331, 'AB', 5, '7A']],
    [[...table, 5, '7A']],
  ])
    await assert.rejects(
      previewDXFTextPatch(drawing(objects, extra), edits),
      /ambiguous object handle/,
    )
})
test('zero object handles and malformed sorting references remain invalid', async () => {
  await assert.rejects(
    previewDXFTextPatch(
      drawing([0, 'SORTENTSTABLE', 5, '0', 100, 'AcDbSortentsTable', 331, 'AB', 5, '7A']),
      edits,
    ),
    /zero handle/,
  )
  await assert.rejects(
    previewDXFTextPatch(drawing([...table, 331, 'not-a-handle', 5, '7A']), edits),
    /invalid sort reference/,
  )
  await assert.rejects(
    previewDXFTextPatch(drawing([...table, 331, 'AB', 5, 'not-a-handle']), edits),
    /invalid sort key/,
  )
})
