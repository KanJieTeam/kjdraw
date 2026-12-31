import test from 'node:test'
import assert from 'node:assert/strict'
import { createDXFFileAdapter } from '../packages/kjdraw-sdk/src/dxf-adapter.js'
import { multiLeaderPreview } from '../packages/kjdraw-sdk/src/geometry/multileader-preview.js'
import {
  displayedEntityBounds,
  hitTestDisplayedEntity,
  selectEntitiesInBox,
} from '../packages/kjdraw-sdk/src/selection-geometry.js'

const dxf = createDXFFileAdapter()
const group = (...values) => values.join('\n') + '\n'
const text = group(
  300,
  'CONTEXT_DATA{',
  40,
  1,
  41,
  2,
  140,
  1,
  145,
  0.5,
  290,
  1,
  304,
  '\\A1;Test\\PNote',
  11,
  0,
  21,
  0,
  31,
  1,
  12,
  14,
  22,
  8,
  32,
  0,
  13,
  1,
  23,
  0,
  33,
  0,
  42,
  0,
  43,
  0,
  45,
  1,
  171,
  1,
  172,
  5,
  292,
  0,
  173,
  0,
  296,
  0,
)
const leader = group(
  302,
  'LEADER{',
  290,
  1,
  291,
  1,
  10,
  10,
  20,
  3,
  30,
  0,
  11,
  1,
  21,
  0,
  31,
  0,
  40,
  3,
  304,
  'LEADER_LINE{',
  10,
  0,
  20,
  0,
  30,
  0,
  91,
  1,
  305,
  '}',
  271,
  0,
  303,
  '}',
)
const end = group(301, '}', 170, 1, 291, 1, 173, 5, 95, 5)
const none = group(
  0,
  'SECTION',
  2,
  'TABLES',
  0,
  'TABLE',
  2,
  'BLOCK_RECORD',
  70,
  1,
  0,
  'BLOCK_RECORD',
  5,
  'EE',
  2,
  '_NONE',
  0,
  'ENDTAB',
  0,
  'ENDSEC',
  0,
  'SECTION',
  2,
  'BLOCKS',
  0,
  'BLOCK',
  5,
  'EF',
  330,
  'EE',
  2,
  '_NONE',
  70,
  0,
  10,
  0,
  20,
  0,
  30,
  0,
  0,
  'ENDBLK',
  0,
  'ENDSEC',
)
function file(context, blocks = '') {
  return (
    group(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1032', 0, 'ENDSEC') +
    blocks +
    group(
      0,
      'SECTION',
      2,
      'ENTITIES',
      0,
      'MULTILEADER',
      5,
      'AC',
      8,
      '0',
      100,
      'AcDbMLeader',
      270,
      2,
    ) +
    context +
    group(1001, 'TESTAPP', 1000, 'kept', 0, 'ENDSEC', 0, 'EOF')
  )
}

test('MULTILEADER transient paths, arrow, dogleg, text and bounds retain raw DXF context including XDATA', async () => {
  const input = text + leader + end
  const doc = await dxf.read(file(input), {})
  const entity = doc.listEntities()[0],
    initial = doc.serialize(),
    parts = multiLeaderPreview(entity)
  assert.deepEqual(
    parts.map((r) => r.type),
    ['TRACE', 'LINE', 'LINE', 'LINE', 'MTEXT'],
  )
  assert.deepEqual(parts[2].payload.end, [13, 3, 0])
  assert.equal(parts[4].payload.text, '\\A1;Test\\PNote')
  assert.deepEqual(displayedEntityBounds(doc, entity), [0, 0, 18.8, 8])
  assert.equal(hitTestDisplayedEntity(doc, entity, [15, 7], 0.01), true)
  assert.equal(hitTestDisplayedEntity(doc, entity, [12, 3], 0.01), true)
  assert.deepEqual(selectEntitiesInBox(doc, [-1, -1], [20, 10]), [entity.id])
  assert.equal(doc.serialize(), initial)
  const out = await dxf.write(doc, {})
  assert.ok(out.replaceAll('\r', '').includes(input + group(1001, 'TESTAPP', 1000, 'kept')))
  assert.equal((await dxf.read(out, {})).listEntities()[0].type, 'PROXY_ENTITY')
})

test('MULTILEADER _NONE resolves only an empty block and retains original arrow handle after DXF round-trip', async () => {
  const context = text + leader + end + group(342, 'EE')
  const first = await dxf.read(file(context, none), {})
  const ascii = await dxf.write(first, {})
  const second = await dxf.read(ascii, {})
  for (const doc of [first, second]) {
    const entity = doc.listEntities()[0]
    assert.equal(entity.payload.dxfMLeaderNoArrow, true)
    assert.equal(
      multiLeaderPreview(entity).some((r) => r.type === 'TRACE'),
      false,
    )
    assert.equal(entity.payload.rawTags.find((t) => t.code === 342).value, 'EE')
  }
  for (const blocks of [
    '',
    none.replaceAll('_NONE', 'CUSTOM'),
    none.replace('0\nENDBLK', group(0, 'LINE', 8, '0', 10, 0, 20, 0, 11, 1, 21, 1) + '0\nENDBLK'),
  ]) {
    const doc = await dxf.read(file(context, blocks), {})
    assert.equal(multiLeaderPreview(doc.listEntities({ type: 'PROXY_ENTITY' })[0]), null)
  }
})

test('MULTILEADER multiple leaders share one label; reject nonplanar, malformed and unsupported contexts', async () => {
  const m = await dxf.read(file(text + leader + leader + end), {})
  const parts = multiLeaderPreview(m.listEntities()[0])
  assert.equal(parts.filter((p) => p.type === 'TRACE').length, 2)
  assert.equal(parts.filter((p) => p.type === 'MTEXT').length, 1)
  for (const source of [
    text.replace('31\n1', '31\n-1') + leader + end,
    text + leader.replace('305\n}', '305\n?') + end,
    text + leader + end.replace('170\n1', '170\n2'),
    text.replace('296\n0', '296\n1') + leader + end,
    text + leader.replace('10\n0', '10\nNaN') + end,
    text + end,
  ]) {
    const doc = await dxf.read(file(source), {})
    const entity = doc.listEntities()[0]
    assert.equal(multiLeaderPreview(entity), null)
    assert.equal(displayedEntityBounds(doc, entity), null)
    assert.equal(hitTestDisplayedEntity(doc, entity, [12, 3], 0.5), false)
  }
})
