import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KJValidationError, exportPlanarContourApproximation, verifyPlanarContourApproximationFile,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const { request } = roundingCases()[0]
const units = 'meter'

function* mutations(data, framed) {
  const newline = data.includes('\r\n') ? '\r\n' : '\n'
  const body = data.trimEnd()
  const lines = body.split(newline)
  assert.equal(lines.length % 2, 0)
  const tags = Array.from({ length: lines.length / 2 }, (_, i) => [Number(lines[2 * i]), lines[2 * i + 1]])
  const edit = (at, count, ...items) => tags.toSpliced(at, count, ...items).flat().join(newline) + data.slice(body.length)
  const is = (code, value) => tag => tag[0] === code && tag[1] === value
  assert.equal(edit(0, 0), data)

  // Keep XY pairs intact so a reader that ignores the delimiter still sees the original points.
  assert.equal(tags.filter(is(0, 'LWPOLYLINE')).length, 2)
  assert.equal(tags.filter(is(0, 'INSERT')).length, framed ? 1 : 0)
  for (const type of ['LWPOLYLINE', 'INSERT']) {
    const start = tags.findLastIndex(is(0, type))
    if (start < 0) continue
    const point = tags.findIndex(([code], i) => i > start && (code === 0 || code === 10))
    assert.equal(tags[point][0], 10)
    assert.equal(tags[point + 1][0], 20)
    yield [type + ' group 101 before coordinates', edit(point, 0, [101, 'Embedded Object'])]
    yield [type + ' group 1001 before coordinates', edit(point, 0, [1001, 'ACAD'])]
    yield [type + ' group 102 enclosing coordinates',
      edit(point, 2, [102, '{KJD'], tags[point], tags[point + 1], [102, '}'])]
  }

  const unitsAt = tags.findIndex(is(9, '$INSUNITS'))
  assert.ok(unitsAt >= 0)
  assert.deepEqual(tags[unitsAt + 1], [70, '6'])
  yield ['second group 70 under one $INSUNITS', edit(unitsAt + 2, 0, [70, '4'])]

  // Copy the empty space definition with new handles, preserving the original owner.
  const blocks = tags.findIndex(is(2, 'BLOCKS'))
  const name = tags.findIndex((tag, i) => i > blocks && is(2, '*MODEL_SPACE')(tag))
  const start = tags.findLastIndex((tag, i) => i < name && is(0, 'BLOCK')(tag))
  const end = tags.findIndex((tag, i) => i > name && is(0, 'ENDBLK')(tag))
  const next = tags.findIndex(([code], i) => i > end && code === 0)
  assert.ok(blocks >= 0 && start > blocks && end > name && next > end)
  const model = tags.slice(start, next)
  const owner = model.find(([code]) => code === 330)
  assert.ok(owner)
  for (const handle of ['FF01', 'FF02', 'FF03']) assert.ok(!tags.some(is(5, handle)))
  assert.equal(model.filter(([code]) => code === 5).length, 2)
  const copy = model.map((tag, i) => tag[0] === 5 ? [5, start + i < end ? 'FF01' : 'FF02'] : tag)
  yield ['duplicate *MODEL_SPACE block with distinct handles', edit(next, 0, ...copy)]

  for (const section of ['TABLES', 'OBJECTS']) {
    const at = tags.findIndex(is(2, section))
    assert.deepEqual(tags[at - 1], [0, 'SECTION'])
    yield ['orphan LINE in ' + section, edit(at + 1, 0,
      [0, 'LINE'], [5, 'FF03'], owner, [100, 'AcDbEntity'], [8, '0'],
      [100, 'AcDbLine'], [10, '1'], [20, '2'], [11, '3'], [21, '4'])]
  }
}

for (const profile of ['world', 'frame']) {
  test(profile + ' DXF rejects ambiguous delimiters and misplaced records', async t => {
    const framed = profile === 'frame'
    const save = framed ? exportPlanarContourFrame : exportPlanarContourApproximation
    const file = await save(request, 'DXF', units)
    assert.equal(file.status, 'verified_checked', file.reason)
    const read = data => framed ? readPlanarContourFrame(data, 'DXF', units)
      : verifyPlanarContourApproximationFile(request, data, 'DXF', units)

    await t.test('original DXF replays the exported proof', async () => {
      const actual = await read(file.data)
      if (framed) assert.deepEqual(await verifyPlanarContourFrame(request, actual), file.frame)
      else assert.deepEqual(actual, file.geometry)
    })
    for (const [name, changed] of mutations(file.data, framed)) await t.test(name, async () => {
      assert.notEqual(changed, file.data)
      await assert.rejects(read(changed), KJValidationError)
    })
  })
}
