import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KJValidationError, exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

// Match group codes only on code lines. Use the last matching tag so the
// second polyline and its closing segment are checked even if the first is valid.
function editTag(data, type, code, { value, after = [] }) {
  const newline = data.includes('\r\n') ? '\r\n' : '\n'
  const lines = data.split(newline)
  let record, index = -1
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const group = Number(lines[i])
    if (group === 0) record = lines[i + 1].trim()
    if (record === type && group === code) index = i
  }
  assert.notEqual(index, -1, `Missing ${type} group ${code}`)
  if (value !== undefined) lines[index + 1] = String(value)
  lines.splice(index + 2, 0, ...after.flat().map(String))
  return lines.join(newline)
}

const insert = (...after) => ['INSERT', 43, { after }]
const lastVertex = (...after) => ['LWPOLYLINE', 20, { after }]
const upright = [[210, 0], [220, 0], [230, 1]]
const reversed = [[210, 0], [220, 0], [230, -1]]
const tilted = [[210, 0], [220, 1], [230, 0]]

const cases = [
  ['trailing space in block name', 'BLOCK', 2, { value: 'PLANAR_FRAME ' }],
  ['trailing space in insert name', 'INSERT', 2, { value: 'PLANAR_FRAME ' }],
  ['split polyline subclass', ...lastVertex([100,'AcDbPolyline'])],
  ['unexpected following entities on a lightweight polyline', ...lastVertex([66,1])],
  ['wrong model space owner', 'INSERT', 330, { value: 'FFFF' }],
  ['paper layout', ...insert([410, 'Layout1'])],
  ['wrong block owner', 'LWPOLYLINE', 330, { value: 'FFFF' }],
  ['noninteger vertex count', 'LWPOLYLINE', 90, { value: '4.0' }],
  ['conflicting block name', 'BLOCK', 3, { value: 'OTHER' }],
  ['external reference', 'BLOCK', 1, { value: 'other.dxf' }],
  ['wrong block units', 'BLOCK_RECORD', 70, { value: 4 }],
  ['layout instead of block', 'BLOCK_RECORD', 281, { after: [[340,'FFFF']] }],
  ['duplicate null layout handles', 'BLOCK_RECORD', 281, { after: [[340,0],[340,0]] }],
  ['two columns', ...insert([70, 2], [71, 1], [44, 10], [45, 0])],
  ['three rows', ...insert([70, 1], [71, 3], [44, 0], [45, 12])],
  ['column count alone', ...insert([70, 2])],
  ['row count alone', ...insert([71, 3])],
  ['rotation in degrees', ...insert([50, 1])],
  // Conversion to radians rounds this nonzero binary64 angle to zero.
  ['rotation lost in radians', ...insert([50, Number.MIN_VALUE])],
  ['rotation lost in decimal parsing', ...insert([50, '1e-400'])],
  ['conflicting rotation tags', ...insert([50, 0], [50, 90])],
  ['one-ulp scale change', 'INSERT', 41, { value: 1 + Number.EPSILON }],
  ['scale rounded to unity', 'INSERT', 42, { value: '1.00000000000000001' }],
  ['negative scale deviation lost in parsing', 'INSERT', 43, { value: '0.99999999999999999' }],
  ['rounded significand in scale', 'INSERT', 41, { value: '100000000000000001e-17' }],
  ['non-decimal scale', 'INSERT', 41, { value: '0x1' }],
  ['nonzero insertion height', 'INSERT', 30, { value: 1 }],
  ['reversed INSERT OCS', ...insert(...reversed)],
  ['tilted INSERT OCS', ...insert(...tilted)],
  ['reversed polyline OCS', ...lastVertex(...reversed)],
  ['tilted polyline OCS', ...lastVertex(...tilted)],
  ['constant width', 'LWPOLYLINE', 70, { after: [[43, 2]] }],
  ['constant width lost in decimal parsing', 'LWPOLYLINE', 70, { after: [[43, '1e-400']] }],
  ['start width', ...lastVertex([40, 1])],
  ['end width', ...lastVertex([41, 1])],
  ['thickness', 'LWPOLYLINE', 38, { after: [[39, 1]] }],
  ['elevation', 'LWPOLYLINE', 38, { value: 1 }],
  ['open polyline', 'LWPOLYLINE', 70, { value: 0 }],
  ['curved closing segment', ...lastVertex([42, 0.25])],
]

test('DXF frame reader rejects changes to the INSERT or its local polylines', async t => {
  const { request } = roundingCases()[0]
  const exported = await exportPlanarContourFrame(request, 'DXF', 'meter')
  assert.equal(exported.status, 'verified_checked', exported.reason)
  const { data, frame } = exported
  const actual = await readPlanarContourFrame(data, 'DXF', 'meter')
  assert.deepEqual(actual.origin, frame.origin)
  assert.equal(actual.localContours.length, 2)
  assert.deepEqual(await verifyPlanarContourFrame(request, actual), frame)

  const lf = data.replaceAll('\r\n','\n')
  for (const [name, original, replacement] of [
    ['ambiguous drawing units', '9\n$INSUNITS\n70\n6\n', '9\n$INSUNITS\n70\n6\n9\n$INSUNITS\n70\n4\n'],
    ['misnamed unit variable', '$INSUNITS\n', '$iNSUNITS\n'],
    ['misnamed polyline', '0\nLWPOLYLINE\n', '0\nlWPOLYLINE\n'],
    ['lost subclass', '100\nAcDbPolyline\n', ''],
    ['lost block base Y', '2\nPLANAR_FRAME\n70\n0\n10\n0\n20\n0\n', '2\nPLANAR_FRAME\n70\n0\n10\n0\n'],
  ]) await t.test(name, async () => {
    const changed = lf.replace(original, replacement)
    assert.notEqual(changed, lf)
    await assert.rejects(readPlanarContourFrame(changed,'DXF','meter'), KJValidationError)
  })

  await t.test('unpaired coordinates cannot be regrouped by the importer', async () => {
    const lines = data.split(/\r?\n/)
    const start = lines.indexOf('LWPOLYLINE') + 1
    let first = start
    while (first < lines.length && lines[first] !== '10') first += 2
    assert.equal(lines[first+2], '20')
    assert.equal(lines[first+4], '10')
    const y = lines.splice(first+2,2)
    lines.splice(first+4,0,...y)
    await assert.rejects(readPlanarContourFrame(lines.join('\n'),'DXF','meter'), KJValidationError)
  })

  await t.test('explicit defaults preserve the original frame', async () => {
    let defaults = editTag(data, ...insert([50, 0], [70, 1], [71, 1], [44, 0], [45, 0], ...upright))
    defaults = editTag(defaults, 'LWPOLYLINE', 70, { after: [[43, 0]] })
    defaults = editTag(defaults, 'BLOCK_RECORD', 281, { after: [[340,0]] })
    defaults = editTag(defaults, ...lastVertex([40, 0], [41, 0], [42, 0], ...upright))
    assert.deepEqual(await readPlanarContourFrame(defaults, 'DXF', 'meter'), actual)
  })

  await t.test('exact decimal exponents preserve the unit scale on all three axes', async () => {
    let equivalent = data
    for (const [code,value] of [[41,'0.1e1'],[42,'10e-1'],[43,'1.00e+0']])
      equivalent = editTag(equivalent,'INSERT',code,{value})
    const reopened = await readPlanarContourFrame(equivalent,'DXF','meter')
    assert.deepEqual(reopened,actual)
    assert.deepEqual(await verifyPlanarContourFrame(request,reopened),frame)
  })

  for (const [name, ...edit] of cases) await t.test(name, async () => {
    const changed = editTag(data, ...edit)
    assert.notEqual(changed, data)
    await assert.rejects(readPlanarContourFrame(changed, 'DXF', 'meter'), KJValidationError)
  })
})
