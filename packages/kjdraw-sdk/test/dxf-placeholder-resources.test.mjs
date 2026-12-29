import test from 'node:test'
import assert from 'node:assert/strict'
import { createKJDrawSDK } from '../src/index.js'

const dxf = { format: 'DXF', version: '2018' }
const source = (declared = false) => [
  0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1032', 0, 'ENDSEC',
  0, 'SECTION', 2, 'TABLES',
  0, 'LAYER', 2, 'Notes', 6, 'CustomDash',
  ...(declared ? [
    0, 'STYLE', 2, 'MissingFont', 3, 'test.shx', 4, '',
    0, 'LTYPE', 2, 'CustomDash', 3, 'Public dash', 40, 5, 49, 3, 49, -2,
  ] : []),
  0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES',
  0, 'TEXT', 8, 'Notes', 10, 2, 20, 4, 1, 'Test', 7, 'MissingFont', 40, 2,
  0, 'MTEXT', 8, 'Notes', 10, 9, 20, 4, 1, 'Paragraph', 7, 'missingfont', 40, 2,
  0, 'LINE', 8, 'Notes', 6, 'customdash', 10, 1, 20, 2, 11, 3, 21, 4,
  0, 'LINE', 8, 'Notes', 6, 'BYBLOCK', 10, 1, 20, 2, 11, 3, 21, 4,
  0, 'ENDSEC', 0, 'EOF',
].join('\n') + '\n'

test('missing STYLE and LTYPE names survive DXF and KJD with visible placeholder flags', async () => {
  const sdk = createKJDrawSDK()
  let doc = await sdk.readDocument(source(), dxf)
  for (const opts of [dxf, { format: 'KJD' }, dxf]) {
    const result = await sdk.writeDocument(doc, opts)
    if (opts === dxf) {
      assert.match(result, /999\r\nKJDraw placeholder: source definition missing/)
      assert.match(result, /7\r\nMissingFont/)
    }
    doc = await sdk.readDocument(result, opts)
    const [text] = doc.listEntities({type:'TEXT'})
    const [paragraph] = doc.listEntities({type:'MTEXT'})
    const line = doc.listEntities({type:'LINE'}).find(e => e.payload.linetypeId)
    assert.equal(paragraph.payload.styleId, text.payload.styleId)
    const style = doc.getObject(text.payload.styleId)
    assert.equal(style.name, 'MissingFont')
    assert.equal(style.payload.importedPlaceholder, true)
    assert.equal(style.payload.fontFile, '')
    const pattern = doc.getObject(line.payload.linetypeId)
    assert.equal(pattern.name.toLowerCase(), 'customdash')
    assert.equal(pattern.payload.importedPlaceholder, true)
    assert.deepEqual(pattern.payload.pattern, [])
    assert.equal(doc.getObject(line.payload.layerId).payload.linetypeId, pattern.id)
    assert.equal(doc.getTable('linetypes').records.some(r => r.payload.importedPlaceholder && r.name === 'BYBLOCK'), false)
  }
})

test('declared resources override references without any placeholder', async () => {
  const sdk = createKJDrawSDK()
  const doc = await sdk.readDocument(source(true), dxf)
  const [text] = doc.listEntities({type:'TEXT'})
    const [paragraph] = doc.listEntities({type:'MTEXT'})
    const line = doc.listEntities({type:'LINE'}).find(e => e.payload.linetypeId)
  assert.equal(doc.getObject(text.payload.styleId).payload.fontFile, 'test.shx')
  assert.equal(paragraph.payload.styleId, text.payload.styleId)
  assert.deepEqual(doc.getObject(line.payload.linetypeId).payload.pattern, [3, -2])
  assert.doesNotMatch(await sdk.writeDocument(doc, dxf), /KJDraw placeholder/)
})
