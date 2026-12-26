import assert from 'node:assert/strict'
import test from 'node:test'
import { createDXFFileAdapter, createKJDrawSDK } from '../../../packages/kjdraw-sdk/src/index.js'
import { checkSpanTags } from './algebraic-span-tags.mjs'

const adapter = createDXFFileAdapter()
const expected = [
  [1.25, -2.5, 0.5, 3, 4],
  [3, 4, 0, -1, 0],
  [-1, 0, -0.125, Number.MIN_VALUE, 1 + Number.EPSILON],
]

async function write(rows) {
  const doc = createKJDrawSDK().createDocument()
  await doc.transact('Open edges', tx => {
    for (const [x, y, bulge, u, v] of rows) {
      tx.createEntity('LWPOLYLINE', { closed: false, vertices: [
        { point: [x, y, 0], bulge }, { point: [u, v, 0], bulge: 0 },
      ] })
    }
  })
  return adapter.write(doc, { version: '2018' })
}

function readSpans(doc) {
  return doc.listEntities().map(({ type, payload }) => {
    assert.equal(type, 'LWPOLYLINE')
    assert.equal(payload.closed, false)
    assert.equal(payload.vertices.length, 2)
    const [a, b] = payload.vertices
    assert.equal(b.bulge, 0)
    return [a.point[0], a.point[1], a.bulge, b.point[0], b.point[1]]
  })
}

test('raw tags and reopened vertex pairs preserve signed bulges and binary64 coordinates', async () => {
  const text = await write(expected)
  assert.ok(checkSpanTags(text, expected))
  assert.ok(checkSpanTags(text.replaceAll('\r\n', '\n'), expected))
  const reopened = await adapter.read(text)
  assert.deepEqual(readSpans(reopened), expected)
  assert.ok(checkSpanTags(await adapter.write(reopened, { version: '2018' }), expected))
  assert.throws(() => checkSpanTags(text, expected.toReversed()), /Span DXF/)
  assert.throws(() => checkSpanTags(text, expected.slice(1)), /Span DXF/)
  assert.throws(() => checkSpanTags(text, [...expected, expected[0]]), /Span DXF/)
  assert.throws(() => checkSpanTags(text, [[1.25, -2.5, NaN, 3, 4]]), /Span DXF/)
})

test('the tag audit catches thickness even when the adapter returns identical XY and bulges', async () => {
  const text = await write(expected)
  const damaged = text.replace('38\r\n0\r\n10\r\n1.25', '38\r\n0\r\n39\r\n1\r\n10\r\n1.25')
  assert.notEqual(damaged, text)
  assert.deepEqual(readSpans(await adapter.read(damaged)), expected)
  assert.throws(() => checkSpanTags(damaged, expected), /Span DXF/)
})

test('reject changed, shifted, duplicate and unexpected vertex or entity tags', async () => {
  const text = (await write(expected)).replaceAll('\r\n', '\n')
  const index = text.indexOf('0\nLWPOLYLINE\n')
  const prefix = text.slice(0, index), rest = text.slice(index)
  function reject(before, after) {
    const changed = rest.replace(before, after)
    assert.notEqual(changed, rest)
    assert.throws(() => checkSpanTags(prefix + changed, expected), /Span DXF/)
  }
  for (const code of [30, 39, 40, 41, 43, 67, 91, 210, 220, 230]) {
    reject('20\n-2.5\n', `20\n-2.5\n${code}\n1\n`)
  }
  for (const [before, after] of [
    ['90\n2\n', '90\n3\n'], ['70\n0\n', '70\n1\n'], ['38\n0\n', '38\n1e-999\n'],
    ['10\n1.25\n', '10\n1.2500000000000002\n'], ['20\n-2.5\n', '20\nNaN\n'],
    ['10\n5e-324\n', '10\n0\n'], ['20\n1.0000000000000002\n', '20\n1\n'],
    ['42\n0.5\n', '42\n0.5000000000000001\n'], ['42\n-0.125\n', '42\n0.125\n'],
    ['42\n0.5\n', ''], ['42\n0.5\n', '42\n0.5\n42\n0.5\n'],
    ['42\n0.5\n10\n3\n20\n4\n', '10\n3\n20\n4\n42\n0.5\n'],
    ['10\n3\n20\n4\n', '20\n4\n10\n3\n'], ['10\n1.25\n', '10\n1.25\n10\n1.25\n'],
    ['100\nAcDbPolyline\n', '100\nAcDbEntity\n'], ['8\n0\n', '8\n1\n'],
    [/330\n[0-9A-F]+\n/, '330\n0\n'], ['0\nLWPOLYLINE\n', '0\nLINE\n'],
    ['0\nENDSEC\n', '0\nPOINT\n10\n0\n20\n0\n0\nENDSEC\n'],
  ]) reject(before, after)
  const [first, second] = [...rest.matchAll(/0\nLWPOLYLINE\n5\n([A-F0-9]+)\n/g)]
  reject(second[0], first[0])
})

test('require a single default model space, empty blocks and a complete drawing', async () => {
  const text = (await write(expected)).replaceAll('\r\n', '\n')
  for (const damaged of [
    text.replace('AC1032', 'AC1027'),
    text.replace('$INSUNITS\n70\n4', '$INSUNITS\n70\n1'),
    text.replace('*MODEL_SPACE', '*PAPER_SPACE'),
    text.replace('0\nENDBLK', '0\nLINE\n10\n1\n20\n2\n0\nENDBLK'),
    text.replace('2\nENTITIES', '2\nENTITIES\n0\nENDSEC\n0\nSECTION\n2\nENTITIES'),
    text.replace('0\nEOF\n', ''), text + '0\nEOF\n', text + '\n', text.replace('70\n4\n', '70\n4\r\r\n'),
  ]) {
    assert.notEqual(damaged, text)
    assert.throws(() => checkSpanTags(damaged, expected), /Span DXF/)
  }
})
