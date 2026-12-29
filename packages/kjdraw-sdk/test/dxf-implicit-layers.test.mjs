import assert from 'node:assert/strict'
import test from 'node:test'
import { createKJDrawSDK, createDXFFileAdapter, KJDocument } from '../src/index.js'
import { collectLinePages, DxfLinePages } from '../src/import-scheduler.js'

const line = name => '0\nLINE\n8\n' + name + '\n10\n1\n20\n2\n11\n3\n21\n4\n'
const source = (body, tables = '') => tables + '0\nSECTION\n2\nENTITIES\n' + body + '0\nENDSEC\n0\nEOF\n'
const names = doc => doc.listEntities().map(e => doc.getObject(e.payload.layerId).name)

test('undeclared layers retain original names through DXF reopen with and without a layer table', async () => {
  const sdk = createKJDrawSDK()
  const body = line('Road') + line('ROAD') + line('电缆') + line('0')
  const layers = '0\nSECTION\n2\nTABLES\n0\nLAYER\n2\nrOAD\n62\n3\n0\nENDSEC\n'
  for (const table of ['', layers]) {
    const expected = table ? 'rOAD' : 'Road'
    const original = source(body, table)
    for (const input of [original, new Blob([original])]) {
      const doc = await sdk.readDocument(input, { format: 'DXF' })
      const saved = await sdk.writeDocument(doc, { format: 'DXF', version: '2018' })
      const again = await sdk.readDocument(saved, { format: 'DXF' })
      for (const drawing of [doc, again]) {
        assert.deepEqual(names(drawing), [expected, expected, '电缆', '0'])
        assert.equal(drawing.getObject(drawing.listEntities()[0].payload.layerId).payload.color, table ? 3 : 7)
      }
    }
  }
})

test('compact line imports keep undeclared layers consistent with ordinary imports', async () => {
  const input = new Blob([source((line('Upper') + line('Lower')).repeat(4096)), '999\npadding\n'.repeat(92000)])
  let packet
  await createDXFFileAdapter().read(input, { dxfWorker: false, [collectLinePages]: p => { packet = p } })
  assert.ok(packet)
  const doc = await KJDocument.openObjectPages(packet.metadata, packet.count, new DxfLinePages(packet))
  assert.deepEqual(names(doc), Array.from({length:8192}, (_,i) => i % 2 ? 'Lower' : 'Upper'))
})
