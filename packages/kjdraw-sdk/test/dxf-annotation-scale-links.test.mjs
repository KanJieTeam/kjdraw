import test from 'node:test'
import assert from 'node:assert/strict'
import { createDXFFileAdapter } from '../src/index.js'
import { DXF_VIEWPORT_METADATA_KEY } from '../src/dxf-viewport-metadata.js'

const tags = (...values) => values.join('\n') + '\n'
function source(count = 1) {
  const scales = Array.from({ length: count }, (_, i) => (0x1000 + i).toString(16).toUpperCase())
  const group = tags(102, '{ACAD_REACTORS', 330, 'A0', 102, '}')
  return tags(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1032', 0, 'ENDSEC',
    0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 5, 'E1', 2, 'DETAIL', 70, 0, 10, 0, 20, 0, 30, 0,
    0, 'ENDBLK', 5, 'E2', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES',
    0, 'POLYLINE', 5, '10', 8, '0', 66, 1, 70, 0, 0, 'VERTEX', 5, '11') + group +
    tags(330, '10', 100, 'AcDbEntity', 8, '0', 100, 'AcDbVertex', 100, 'AcDb2dVertex', 10, 2, 20, 5, 30, 0,
      0, 'VERTEX', 5, '12', 330, '10', 8, '0', 10, 3, 20, 5, 30, 0,
      0, 'SEQEND', 5, '13', 330, '10', 8, '0',
      0, 'DIMENSION', 5, '14') + group +
    tags(102, '{ACAD_XDICTIONARY', 360, 'A1', 102, '}', 8, '0', 2, 'DETAIL', 70, 1, 10, 0, 20, 2,
      13, 2, 23, 5, 14, 3, 24, 5, 0, 'ENDSEC', 0, 'SECTION', 2, 'OBJECTS',
      0, 'DICTIONARY', 5, '80', 330, 0, 100, 'AcDbDictionary', 281, 1, 3, 'ACAD_SCALELIST', 350, 'B0',
      0, 'DICTIONARY', 5, 'B0', 330, '80', 100, 'AcDbDictionary', 281, 1) +
    scales.map(h => tags(3, 'S' + h, 350, h)).join('') +
    scales.map(h => tags(0, 'SCALE', 5, h, 330, 'B0', 100, 'AcDbScale', 70, 0, 300, 'S' + h, 140, 1, 141, 2, 290, 0, 1001, 'DEMO', 1000, 'Drawing scale')).join('') +
    tags(0, 'DICTIONARY', 5, 'A1', 330, '14', 100, 'AcDbDictionary', 281, 1,
      3, 'ACAD_DIMASSOC', 360, 'A0', 3, 'CONTEXT', 350, 'B1',
      0, 'DIMASSOC', 5, 'A0', 330, 'A1', 100, 'AcDbDimAssoc', 330, '14', 90, 1, 70, 0, 71, 0,
      1, 'AcDbOsnapPointRef', 72, 1, 331, '11', 73, 1, 91, 0, 40, 0, 10, 2, 20, 5, 30, 0, 75, 0,
      0, 'ACDB_ALDIMOBJECTCONTEXTDATA_CLASS', 5, 'B1', 102, '{ACAD_REACTORS', 330, 'A1', 102, '}', 330, 'A1',
      100, 'AcDbObjectContextData', 70, 4, 290, 1, 100, 'AcDbAnnotScaleObjectContextData', 340, scales[0],
      100, 'AcDbDimensionObjectContextData', 2, 'DETAIL', 100, 'AcDbAlignedDimensionObjectContextData',
      11, 0, 21, 0, 31, 0, 0, 'ENDSEC', 0, 'EOF')
}

test('linked POLYLINE child, dimension context class and scale application survive unrelated editing', async () => {
  const adapter = createDXFFileAdapter()
  const doc = await adapter.read(source())
  await doc.transact('Add unrelated line', tx => tx.createEntity('LINE', { start: [1,2,0], end: [1,5,0] }))
  const dxf = adapter.write(doc).replaceAll('\r\n', '\n')
  assert.ok(dxf.includes(tags(0, 'CLASS', 1, 'ACDB_ALDIMOBJECTCONTEXTDATA_CLASS')))
  assert.ok(dxf.includes(tags(100, 'AcDbRegAppTableRecord', 2, 'DEMO')))
  assert.ok(dxf.includes(tags(0, 'VERTEX', 5, '11', 102, '{ACAD_REACTORS', 330, 'A0', 102, '}', 330, '10')))
  assert.equal(dxf.split(tags(102, '{ACAD_XDICTIONARY', 360, 'A1', 102, '}')).length, 2)
  const reopened = await adapter.read(dxf)
  const metadata = reopened.snapshot().opaquePayloads[DXF_VIEWPORT_METADATA_KEY]
  assert.equal(metadata.linkedVertices.length, 1)
  assert.equal(metadata.records.length, 5)
  assert.equal(reopened.listEntities({ type: 'LINE', ownerId: reopened.spaces.modelSpaceId }).length, 1)
})

test('scale-list budget only accepts an intact registered dictionary and its own scales', async () => {
  const adapter = createDXFFileAdapter()
  const doc = await adapter.read(source(4100))
  assert.ok(adapter.write(doc).includes('ACAD_SCALELIST'))
  const metadata = structuredClone(doc.snapshot().opaquePayloads[DXF_VIEWPORT_METADATA_KEY])
  metadata.rootEntries[0].name = 'OTHER'
  await doc.transact('Invalidate scale list', tx => tx.putOpaquePayload(DXF_VIEWPORT_METADATA_KEY, metadata))
  assert.throws(() => adapter.write(doc), /budget/)
})

test('opaque vertex redirection, incorrect context type and SCALE handle XDATA remain blocked', async () => {
  const adapter = createDXFFileAdapter()
  for (const mutate of [
    metadata => { metadata.linkedVertices[0].index = 1 },
    metadata => { metadata.linkedVertices[0].tags.find(t => t.code === 10).value = '9' },
    metadata => { metadata.records.find(r => r.type.endsWith('_CLASS')).tags.find(t => t.code === 340).value = 'A1' },
    metadata => { metadata.records.find(r => r.type === 'SCALE').tags.push({ code: 1005, value: '11' }) },
  ]) {
    const doc = await adapter.read(source())
    const metadata = structuredClone(doc.snapshot().opaquePayloads[DXF_VIEWPORT_METADATA_KEY])
    mutate(metadata)
    await doc.transact('Invalidate opaque link', tx => tx.putOpaquePayload(DXF_VIEWPORT_METADATA_KEY, metadata))
    assert.throws(() => adapter.write(doc), /metadata|VERTEX|XDATA/)
  }
})
