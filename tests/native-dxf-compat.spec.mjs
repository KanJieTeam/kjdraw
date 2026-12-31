import test from 'node:test'
import assert from 'node:assert/strict'
import { locateNativeDxfObjects, nativeMultiLeaderErasePlans, eraseNativeMultiLeaders } from '../packages/kjdraw-sdk/src/native-dxf-compat.js'
import { createKJDrawSDK } from '../packages/kjdraw-sdk/src/sdk.js'

const tags = (...items) => items.join('\r\n') + '\r\n'
const section = (name, body) => tags('  0', 'SECTION', 2, name) + body + tags(0, 'ENDSEC')
const eof = tags(0, 'EOF')

test('native OBJECTS range round-trips original UTF-16 offsets, values and large handles', async () => {
  const head = '\ufeff' + section('HEADER', tags(9, '$PROJECTNAME', 1, '展馆🌍')) + section('ENTITIES', '')
  const payload = tags(999, 'keep', 0, 'XRECORD', ' +105 ', 'F000000000000023', 1, 'ENDSEC', 1000, '0', 1000, 'EOF')
  const source = head + section('OBJECTS', payload) + eof
  const span = await locateNativeDxfObjects(source, { reserveHandles: true, projection: true })
  assert.equal(span.maxHandle, 0xf000000000000023n)
  assert.equal(source.slice(span.start, span.end), payload)
  assert.deepEqual(span.tags, [])
  const empty = source.slice(0, span.start) + source.slice(span.end)
  const placeholder = await locateNativeDxfObjects(empty)
  assert.equal(placeholder.start, placeholder.end)
  assert.equal(empty.slice(0, placeholder.start) + payload + empty.slice(placeholder.end), source)
  assert.equal(await locateNativeDxfObjects(head + eof), null)
})

test('OBJECTS projection keeps filter edges, never turns private dictionary data into a vacant dictionary', async () => {
  const d = tags(0, 'DICTIONARY', 5, 'E1', 330, 'F3')
  const read = body => locateNativeDxfObjects(section('OBJECTS', body) + eof, { projection: true })
  assert.equal((await read(d)).tags.length, 3)
  const occupied = d + tags(3, 'VendorData', 350, 'E2')
  assert.deepEqual((await read(occupied)).tags, [])
  const result = await read(occupied + tags(3, 'ACAD_FILTER', 360, 'E3', 0, 'SPATIAL_FILTER', 5, 'E3'))
  assert.deepEqual(result.tags.map(t => t.value), ['DICTIONARY', 'E1', 'F3', 'ACAD_FILTER', 'E3', 'SPATIAL_FILTER', 'E3'])
})

test('native range read rejects malformed, duplicated or cancelled inputs', async () => {
  const s = section('OBJECTS', tags(0, 'XRECORD', 5, '10'))
  for (const text of [s, s + s + eof, s + eof + 'garbage', s.replace('XRECORD', 'X\0Y') + eof]) {
    await assert.rejects(locateNativeDxfObjects(text))
  }
  await assert.rejects(locateNativeDxfObjects(s.replace('\r\n5\r\n', '\r\n?\r\n') + eof), /Invalid DXF group code at line/)
  await assert.rejects(locateNativeDxfObjects(s + eof, { signal: AbortSignal.abort() }), { name: 'AbortError' })
})

test('the SDK writer produces a reusable native OBJECTS span', async () => {
  const sdk = createKJDrawSDK()
  const doc = sdk.createDocument()
  const source = await sdk.fileAdapters.write(doc, { format: 'DXF', version: '2018' })
  const first = await locateNativeDxfObjects(source, { reserveHandles: true })
  assert.ok(first)
  const skeleton = source.slice(0, first.start) + source.slice(first.end)
  const second = await locateNativeDxfObjects(skeleton)
  assert.equal(second.end, first.start)
  assert.equal(second.start, first.start)
  sdk.closeDocument(doc.id)
})

const tables = section('TABLES', tags(0, 'BLOCK_RECORD', 5, 'C2', 2, '*MODEL_SPACE', 0, 'LAYER', 5, 'C5', 2, 'Notes', 70, 0))
const arrow = id => tags(0, 'MLEADER', 5, id, 330, 'C2', 100, 'AcDbEntity', 8, 'Notes', 340, 'AE', 304, '🡺')
const other = tags(0, 'LINE', 5, '2A', 10, 0, 20, 0, 11, 42, 21, 12)
const style = (...ids) => tags(0, 'MLEADERSTYLE', 5, 'AE', 102, '{ACAD_REACTORS', 330, 'F0', ...ids.flatMap(id => [330, id]), 102, '}', 330, 'F0')
const sheet = (entities, objects) => tables + section('ENTITIES', entities) + section('OBJECTS', objects) + eof
const original = sheet(arrow('B2') + other + arrow('B3'), style('B2', 'B3'))
const keys = s => [...nativeMultiLeaderErasePlans(s).keys()]

test('only requested leaders and their style reactor entries change for CR/LF/CRLF sources', () => {
  for (const newline of ['\n', '\r', '\r\n']) {
    const convert = s => s.replaceAll('\r\n', newline)
    const source = convert(original)
    assert.deepEqual(keys(source), ['B2', 'B3'])
    assert.equal(eraseNativeMultiLeaders(source, new Set(['b3'])), convert(sheet(arrow('B2') + other, style('B2'))))
    assert.equal(eraseNativeMultiLeaders(source, ['B2', 'B3']), convert(sheet(other, style())))
    assert.equal(eraseNativeMultiLeaders(source, []), source)
    for (const invalid of [['B2', 'C5'], ['b2', '0B2'], 'B3']) assert.throws(() => eraseNativeMultiLeaders(source, invalid))
  }
})

test('recognized context dictionaries are removed together and external references veto erasure', () => {
  const dictionary = (id, owner, ...links) => tags(0, 'DICTIONARY', 5, id, 330, owner, ...links)
  const root = dictionary('D1', 'B2', 3, 'AcDbContextDataManager', 360, 'D2')
  const context = dictionary('D2', 'D1', 3, 'ACDB_ANNOTATIONSCALES', 350, 'D3')
  const scale = dictionary('D3', 'D2')
  const records = root + context + scale
  const leader = arrow('B2').replace('MLEADER', 'MULTILEADER') + tags(102, '{ACAD_XDICTIONARY', 360, 'D1', 102, '}')
  const dx = sheet(other + leader, style('B2') + records)
  assert.equal(eraseNativeMultiLeaders(dx, ['B2']), sheet(other, style()))
  for (const change of [
    dx.replace('ACDB_ANNOTATIONSCALES', 'UNKNOWN'), dx.replace(root, ''),
    dx.replace(records, records + tags(0, 'DICTIONARY', 5, 'EE', 350, 'D3')),
    dx.replace(records, records + tags(0, 'XRECORD', 5, 'E1', 1005, '0d1')),
    dx.replace(records, records + tags(0, 'GROUP', 5, 'FE', 340, 'B2')),
    dx.replace(context, context + tags(3, 'data', 350, 'F1')),
  ]) {
    assert.deepEqual(keys(change), [])
    assert.throws(() => eraseNativeMultiLeaders(change, ['B2']))
  }
})

test('paper, locked, ambiguous, invalid and reused handles are never offered', () => {
  for (const change of [
    original.replace(tags(70, 0), tags(70, 4)), original.replace(tags(70, 0), tags(70, 16)),
    original.replaceAll('Notes', 'X|Notes'), original.replace(arrow('B2'), arrow('B2') + tags(410, 'Sheet 1')),
    original.replace(arrow('B2'), arrow('B2') + tags(67, 1)), original.replace(arrow('B2'), arrow('B2').replace('C2', 'FF')),
    original.replace(other, other + tags(0, 'POINT', 5, '0b2')), original.replace('MLEADERSTYLE', 'XRECORD'),
    original.replace(style('B2', 'B3'), style('B2', 'B2', 'B3')), original + 'unfinished',
  ]) {
    assert.ok(!keys(change).includes('B2'))
    assert.throws(() => eraseNativeMultiLeaders(change, ['B2']))
  }
})

test('erasing preserves independent comments and rejects malformed style and foreign references', () => {
  const comment = tags(999, 'Record boundary')
  const source = original.replace(arrow('B2'), arrow('B2') + comment)
  assert.equal(eraseNativeMultiLeaders(source, ['B2']), sheet(comment + other + arrow('B3'), style('B3')))
  for (const invalid of [
    source.replace('ACAD_REACTORS', 'APPLICATION'), source.replace(other, other + tags(330, '0xB2')),
    source.replace(tags(70, 0), tags(70, 2147483648)),
    source.replace(arrow('B2'), arrow('B2') + tags(8, 'Notes')),
  ]) assert.deepEqual(keys(invalid).filter(id => id === 'B2'), [])
})

test('a cancelled large locate stops before reading the rest of the stream', async () => {
  const controller = new AbortController()
  const raw = section('ENTITIES', tags(0, 'LINE', 10, 1, 20, 2, 11, 3, 21, 4).repeat(42000)) + section('OBJECTS', '') + eof
  const pending = locateNativeDxfObjects(raw, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})

test('content text style and leader style are distinct 340 links, while ambiguous styles remain protected', () => {
  const tableRecords = tags(0, 'STYLE', 5, 'BC', 2, 'Normal', 0, 'DIMSTYLE', 105, 'BE', 5, 'Closed arrow')
  const source = original.replace(tables, section('TABLES', tableRecords + tables.slice(tags('  0', 'SECTION', 2, 'TABLES').length, -tags(0, 'ENDSEC').length)))
  const content = arrow('B2').replace(tags(340, 'AE'), tags(340, 'BC', 340, 'AE'))
  const valid = source.replace(arrow('B2'), content)
  assert.deepEqual(keys(valid), ['B2', 'B3'])
  assert.equal(eraseNativeMultiLeaders(valid, ['B2']), source.replace(arrow('B2'), '').replace(style('B2', 'B3'), style('B3')))
  for (const id of ['AE', 'C5', 'FC']) assert.ok(!keys(valid.replace(tags(340, 'BC'), tags(340, id))).includes('B2'))
})
