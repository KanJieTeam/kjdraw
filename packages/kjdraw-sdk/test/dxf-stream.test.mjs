import assert from 'node:assert/strict'
import test from 'node:test'
import { createDXFFileAdapter } from '../src/dxf-adapter.js'

const adapter = createDXFFileAdapter()
const chunk = 256 * 1024
const start = '0\nSECTION\n2\nENTITIES\n'
const end = '0\nENDSEC\n0\nEOF'
const line = i => '0\nLINE\n5\n' + (i + 1).toString(16) + '\n10\n' + i + '\n20\n0\n11\n' + (i + 1) + '\n21\n1\n'
const stream = (source, options = {}) => adapter.read(source instanceof Blob ? source : new Blob([source]), {
  dxfWorker: false, onDxfPreview() {}, ...options,
})

class SlicedBlob extends Blob {
  reads = []
  stream() { throw Error('Unexpected whole-file stream') }
  arrayBuffer() { throw Error('Unexpected whole-file buffer') }
  slice(start, end) {
    assert.ok(end - start <= chunk)
    this.reads.push([start, end])
    return super.slice(start, end)
  }
}

test('large Blobs are sliced twice and preview model space before the last byte and first import', async () => {
  const count = 9000
  const drawing = start + Array.from({ length: count }, (_, i) => line(i)).join('')
    + '0\nLINE\n67\n1\n410\nLayout1\n10\n-1\n20\n0\n11\n-1\n21\n1\n'
    + '0\nENDSEC\n0\nSECTION\n2\nOBJECTS\n999\n' + 'x'.repeat(3 * chunk) + '\n0\nENDSEC\n0\nEOF'
  const source = new SlicedBlob([drawing]), events = [], segments = []
  const doc = await stream(source, {
    onProgress(e) { events.push(e) },
    onDxfPreview(batch) {
      if (segments.length === 0) assert.ok(source.reads.at(-1)[1] < source.size)
      assert.ok(!events.some(e => e.phase === 'import'))
      assert.ok(batch instanceof Float64Array && batch.length <= 4 * 4096 && batch.length % 4 === 0)
      segments.push(...batch)
      batch.fill(-100)
    },
  })
  assert.equal(source.reads.filter(([start]) => start === 0).length, 2)
  assert.equal(segments.length, count * 4)
  assert.deepEqual(segments.slice(0, 4), [0, 0, 1, 1])
  assert.deepEqual(segments.slice(-4), [count - 1, 0, count, 1])
  assert.equal(events.filter(e => e.phase === 'source').at(-1).completed, source.size)
  assert.equal(events.at(-1).completed, count + 1)
  assert.equal(doc.listEntities().length, count + 1)
  assert.deepEqual(doc.listEntities()[0].payload.start, [0, 0, 0])
  assert.ok(doc.validate().valid)
})

test('streaming preserves multibyte UTF-8, legacy GBK, trailing spaces and CRLF across chunks', async () => {
  for (const [version, bytes] of [['AC1032', Buffer.from('图')], ['AC1018', Buffer.from([0xcd, 0xbc])]]) {
    const header = '0\r\nSECTION\r\n2\r\nHEADER\r\n9\r\n$ACADVER\r\n1\r\n' + version
      + '\r\n9\r\n$DWGCODEPAGE\r\n3\r\nANSI_936\r\n999\r\n'
    const text = '\r\n0\r\nENDSEC\r\n0\r\nSECTION\r\n2\r\nENTITIES\r\n0\r\nTEXT\r\n10\r\n0\r\n20\r\n0\r\n40\r\n1\r\n1\r\n  '
    for (const split of [1, bytes.length + 3]) {
      const source = new Blob([header, 'a'.repeat(chunk - split - header.length - text.length), text, bytes, '  \r\n', end])
      const doc = await stream(source)
      assert.equal(doc.listEntities()[0].payload.text, '  图  ')
    }
  }
  const header = '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1032\n999\n'
  await assert.rejects(stream(new Blob([header, 'a'.repeat(chunk - header.length - 1), Uint8Array.of(0xe4, 0xff), '\n', end])), /valid UTF-8/)
})

test('split compound sequences retain native ownership and budget checks', async () => {
  const head = start + '0\nINSERT\n5\n100\n2\nLABEL\n66\n1\n10\n0\n20\n0\n999\n'
  const source = head + 'x'.repeat(chunk - head.length - 13) + '\n0\nATTRIB\n5\n101\n330\n100\n10\n1\n20\n1\n40\n2\n1\nabc\n2\nKEY\n70\n0\n'
    + '0\nSEQEND\n5\n102\n330\n100\n' + end
  const doc = await stream(source)
  const insert = doc.listEntities({ type: 'INSERT' })[0]
  assert.equal(doc.getObject(insert.payload.attributeIds[0]).payload.text, 'abc')
  assert.equal(doc.getObject(insert.payload.sequenceEndId).handle, '102')
  await assert.rejects(stream(source, { maxEntities: 2 }), /entity count/)
  await assert.rejects(stream(source.replace('0\nSEQEND\n', '0\nPOINT\n')), /missing SEQEND/)
})

test('previews include circular geometry and closed polyline edges and skip explicitly hidden records', async () => {
  const segments = []
  await stream(start + '0\nCIRCLE\n10\n1\n20\n2\n40\n3\n0\nARC\n10\n0\n20\n0\n40\n2\n50\n350\n51\n10\n'
    + '0\nLWPOLYLINE\n90\n3\n70\n1\n10\n0\n20\n0\n10\n1\n20\n0\n10\n1\n20\n1\n'
    + line(3).replace('10\n', '60\n1\n10\n') + end, { onDxfPreview: batch => segments.push(...batch) })
  assert.equal(segments.length, 4 * (12 + 12 + 3))
  assert.deepEqual(segments.slice(0, 2), [4, 2])
  assert.deepEqual(segments.slice(-4), [1, 1, 0, 0])
})

test('streaming propagates aborts, callbacks, byte and tag limits, and malformed group lines', async () => {
  const source = new SlicedBlob([start, line(0), end])
  await assert.rejects(stream(source, { maxBytes: 2 }), /byte read limit/)
  assert.equal(source.reads.length, 0)
  await assert.rejects(stream(source, { maxTags: 3 }), /tag count/)
  await assert.rejects(stream(start + 'xyz\nLINE\n' + end), /line 5/)
  await assert.rejects(stream(source, { onDxfPreview() { throw Error('preview failed') } }), /preview failed/)
  for (const phase of ['source', 'parse', 'preview', 'import']) {
    const controller = new AbortController()
    const stop = event => { if (event.phase === phase) controller.abort() }
    await assert.rejects(stream(source, {
      signal: controller.signal, onProgress: stop, onDxfPreview: () => stop({ phase: 'preview' }),
    }), /DXF read aborted/)
  }
})

test('large Blobs without previews still avoid the whole-file reader', async () => {
  const source = new SlicedBlob([start, line(1), '999\n', 'x'.repeat(4 * chunk), '\n', end])
  const doc = await adapter.read(source, { dxfWorker: false })
  assert.equal(doc.listEntities().length, 1)
  assert.equal(source.reads.length, 10)
})

test('dense preview traffic stays bounded and includes geometry from later chunks', async () => {
  const source = start + Array.from({ length: 60_000 }, (_, i) => '0\nCIRCLE\n10\n' + i + '\n20\n0\n40\n1\n').join('') + end
  const controller = new AbortController()
  let count = 0, rightmost = 0
  await assert.rejects(stream(source, {
    signal: controller.signal,
    onDxfPreview(batch) {
      count += batch.length / 4
      for (let i = 0; i < batch.length; i += 4) rightmost = Math.max(rightmost, batch[i])
    },
    onProgress(event) { if (event.phase === 'import') controller.abort() },
  }), /DXF read aborted/)
  assert.ok(count <= 512 * 1024)
  assert.ok(rightmost > 52_000)
})
