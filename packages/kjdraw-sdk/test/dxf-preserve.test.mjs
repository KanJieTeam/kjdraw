import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { createDXFFileAdapter } from '../src/dxf-adapter.js'
import { applyDXFTextPatch, previewDXFTextPatch } from '../src/dxf-preserve.js'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const text = (handle, content) => '  0\nTEXT\n  5\n' + handle + '\n100\nAcDbEntity\n  8\n0\n100\nAcDbText\n 10\n2.5\n 20\n4\n 40\n1\n  1\n' + content + '\n100\nAcDbText\n 73\n0\n'
const header = '  0\nSECTION\n  2\nHEADER\n  9\n$ACADVER\n  1\nAC1032\n  9\n$HANDSEED\n  5\nFF\n  0\nENDSEC\n'
const first = text('00A', 'OLD ')
const second = text('B', '重复')
const middle = '  0\nLINE\n  5\nC\n  8\n0\n 10\n1\n 20\n1\n 11\n2\n 21\n3\n'
const wrap = contents => header + '  0\nSECTION\n  2\nENTITIES\n' + contents + '  0\nENDSEC\n  0\nEOF'
const edit = { handle: 'a', expectedText: 'OLD ', text: '一号' }
const edits = [{ handle: '00b', expectedText: '重复', text: ' NEW  ' }, edit]
const file = Buffer.from(wrap(first + middle + second))

test('variable length UTF-8 edits preserve all other bytes and reopen through the ordinary SDK adapter', async () => {
  const original = Buffer.from(file)
  const plan = await previewDXFTextPatch(file, edits)
  assert.deepEqual(plan.edits.map(e => e.handle), ['B', 'A'])
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.edits) && Object.isFrozen(plan.edits[0]))
  const result = await applyDXFTextPatch(file, JSON.parse(JSON.stringify(plan)))
  assert.equal(plan.sourceSha256, sha(file))
  assert.equal(plan.outputSha256, sha(result))
  assert.equal(plan.sourceBytes, file.length)
  assert.equal(plan.outputBytes, result.length)
  assert.deepEqual(file, original)
  assert.equal(Buffer.from(result).toString(), wrap(text('00A', '一号') + middle + text('B', ' NEW  ')))
  const adapter = createDXFFileAdapter()
  const reopened = await adapter.read(result)
  const entities = reopened.listEntities()
  assert.deepEqual(entities.map(e => e.type), ['TEXT', 'LINE', 'TEXT'])
  assert.equal(entities[0].payload.text, '一号')
  assert.equal(entities[2].payload.text, ' NEW  ')
  assert.deepEqual(entities[1].payload.end, [2, 3, 0])
})

test('duplicate text, opaque records, BOM, mixed newlines and DXF comments remain byte-identical', async () => {
  const prefix = '\ufeff999\r\nOLD \r\n'
  const tail = '  0\nVENDOR_ELEMENT\n  5\nFE\n  1\nOLD \n310\n010203FF\n999\nSECTION\n'
  const build = value => Buffer.from(prefix + wrap(text('10', 'OLD ') + text('00A', value).replaceAll('\n', '\r\n') + tail) + '\r\n')
  const bytes = build('OLD ')
  const plan = await previewDXFTextPatch(bytes, [edit])
  assert.deepEqual(Buffer.from(await applyDXFTextPatch(bytes, plan)), build('一号'))
})

test('legacy byte streams accept ASCII-only edits without transcoding unrelated bytes', async () => {
  const legacy = Buffer.from(wrap(first + '999\n\xff\x94\n').replace('AC1032', 'AC1015'), 'latin1')
  const next = { ...edit, text: 'new' }
  const plan = await previewDXFTextPatch(legacy, [next])
  assert.deepEqual(Buffer.from(await applyDXFTextPatch(legacy, plan)), Buffer.from(legacy.toString('latin1').replace('OLD ', 'new'), 'latin1'))
  await assert.rejects(previewDXFTextPatch(legacy, [edit]), /ASCII/)
  await assert.rejects(previewDXFTextPatch(Buffer.from(wrap(first + '999\n\xff\n'), 'latin1'), [edit]), /UTF-8/)
})

test('a stale source or altered preview cannot be applied, even when target text still matches', async () => {
  const plan = await previewDXFTextPatch(file, edits)
  const changed = Buffer.from(wrap(first + middle.replace('2\n 21', '4\n 21') + second))
  await assert.rejects(applyDXFTextPatch(changed, plan), /source changed/)
  for (const changes of [{ edits: [edit] }, { version: 'AC1021' }, { outputSha256: '' }, { outputBytes: 1 }]) {
    await assert.rejects(applyDXFTextPatch(file, { ...plan, ...changes }), /preview mismatch/)
  }
  const mutable = Buffer.from(file)
  const instructions = [{ ...edit }]
  const pending = previewDXFTextPatch(mutable, instructions)
  mutable.fill(0)
  instructions[0].text = 'other'
  const receipt = await pending
  assert.equal(receipt.sourceSha256, sha(file))
  assert.equal(receipt.edits[0].text, '一号')
})

test('ambiguous or unsupported records fail closed', async () => {
  for (const source of [
    wrap(first + text('A', 'OLD ')),
    wrap(first + middle.replace('C\n', 'a\n')),
    wrap(first).replace('ENTITIES', 'BLOCKS'),
    wrap(first).replace('TEXT', 'MTEXT'),
    wrap(first).replace('TEXT', 'ATTRIB'),
    wrap(first).replace('AcDbText', 'AcDbAttribute'),
    wrap(first).replace('OLD ', 'OLD \n1\nOLD '),
    wrap(first).replace('OLD ', 'OLD \n102\n{ACAD_XDICTIONARY\n360\nFC\n102\n}'),
    wrap(first).replace('OLD ', 'OLD \n5\nBC'),
    wrap(first).replace('AC1032', 'AC1009'),
    wrap(first).replace('AC1032', 'AC1032\n9\n$ACADVER\n1\nAC1015'),
    wrap(first).replace('EOF', 'ENDSEC'),
    wrap(first) + '\n5\nA',
    wrap(first).replace('OLD ', 'OLD \0'),
    wrap(first).replace('OLD ', 'OLD \r1'),
    'AutoCAD Binary DXF\r\n\x1a\0',
  ]) await assert.rejects(previewDXFTextPatch(Buffer.from(source), [edit]), { code: 'KJDOCUMENT_INVALID' })
})

test('batch binding rejects stale values, duplicate aliases, text escapes and structural injection', async () => {
  const bad = ['OLD ', '', '  ', 'x\n0\nENDSEC', 'x\ry', 'x\0', '\ud800', '%%d', '\\U+0020', '%<field>%', '甲'.repeat(86)]
  for (const request of [
    [], [edit, { ...edit, handle: '000A' }], [{ ...edit, handle: 'FF' }], [{ ...edit, handle: '0' }],
    [edit, { ...edits[0], expectedText: 'stale' }], [{ ...edit, expectedText: 'OLD' }],
    ...bad.map(value => [{ ...edit, text: value }]),
  ]) await assert.rejects(previewDXFTextPatch(file, request), { code: 'KJDOCUMENT_INVALID' })
})
