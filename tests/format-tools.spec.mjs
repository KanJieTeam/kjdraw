import assert from 'node:assert/strict'
import test from 'node:test'
import { KJDocument } from '../packages/kjdraw-sdk/src/document.js'
import { createDXFFileAdapter } from '../packages/kjdraw-sdk/src/dxf-adapter.js'
import { createDrawingPrintHtml } from '../packages/kjdraw-sdk/src/print-export.js'
import {
  bindXref,
  importPaperLayout,
  readHPGL,
  vectorizeText,
  splitText,
  registerShxFont,
  unregisterShxFont,
  shxTextPaths,
  measureShxText,
  drawShxText,
  inspectShxFont,
  encodeBinaryDXF,
  decodeBinaryDXF,
  isBinaryDXF,
} from '../packages/kjdraw-sdk/src/format-tools.js'

const dxf = createDXFFileAdapter()
function font(unicode = false) {
  const words = (n) => [n & 255, n >> 8]
  const entries = [
    [0, [...Buffer.from('test'), 0, 10, 2, 0, ...(unicode ? [0, 0] : []), 0]],
    [65, [0, 9, 4, 10, 4, 246, 0, 0, 2, 8, 2, 0, 0]],
    [66, [0, 5, 7, 65, ...(unicode ? [0] : []), 6, 2, 8, 12, 0, 0]],
    [67, [0, 10, 5, 0, 0]],
    ...(unicode ? [[0x7532, [0, 7, 65, 0, 0]]] : []),
  ]
  if (unicode)
    return Uint8Array.from([
      ...Buffer.from('AutoCAD-86 unifont 1.0\r\n\x1a'),
      ...words(entries.length),
      ...entries.flatMap(([k, p]) => [...words(k), ...words(p.length), ...p]),
    ])
  return Uint8Array.from([
    ...Buffer.from('AutoCAD-86 shapes 1.0\r\n\x1a'),
    0,
    0,
    67,
    0,
    ...words(entries.length),
    ...entries.flatMap(([k, p]) => [...words(k), ...words(p.length)]),
    ...entries.flatMap(([, p]) => p),
    69,
    79,
    70,
  ])
}

test('05 · SHX: shapes, unifont, displacement, calls, arcs, missing glyph fallback and malformed index', () => {
  for (const unicode of [false, true]) {
    const style = { fontFile: 'C:/local/Stroke.SHX' }
    assert.equal(inspectShxFont('stroke.shx', font(unicode)).glyphCount, unicode ? 4 : 3)
    registerShxFont('stroke.shx', font(unicode))
    assert.equal(measureShxText(style, 'AB', 5), 11)
    assert.deepEqual(shxTextPaths(style, 'A', 10).paths, [
      [
        [0, 0],
        [4, 10],
        [8, 0],
      ],
    ])
    assert.equal(shxTextPaths(style, 'C', 10).paths[0].length, 33)
    assert.equal(measureShxText(style, '甲', 10), unicode ? 10 : null)
    assert.equal(drawShxText(null, style, 'missing', 0, 0, 20), false)
    assert.throws(() => registerShxFont('stroke.shx', font(unicode).slice(0, -2)), /SHX/)
    assert.equal(unregisterShxFont('stroke.shx'), true)
    assert.equal(measureShxText(style, 'A', 5), null)
  }
})

test('06 · vector strokes keep source and preserve rotation, placement, scale and color through DXF', async () => {
  registerShxFont('vector.shx', font())
  const doc = new KJDocument()
  const id = await doc.transact('text', (tx) => {
    const style = tx.upsertTableRecord('textStyles', {
      name: 'Vector',
      payload: { fontFile: 'vector.shx' },
    })
    return tx.createEntity('TEXT', {
      text: 'A',
      position: [3, 2],
      height: 5,
      rotation: Math.PI / 2,
      styleId: style.id,
      color: 2,
    }).id
  })
  const [path] = await vectorizeText(doc, id)
  assert.equal(doc.getObject(id).erased, false)
  const result = doc.getObject(path)
  assert.equal(result.payload.color, 2)
  assert.deepEqual(
    result.payload.vertices.map((v) => v.point.map((n) => Math.round(n))),
    [
      [3, 2, 0],
      [-2, 4, 0],
      [3, 6, 0],
    ],
  )
  const reloaded = await dxf.read(await dxf.write(doc, {}), {})
  assert.equal(reloaded.listEntities({ type: 'LWPOLYLINE' }).length, 1)
  unregisterShxFont('vector.shx')
  const rev = doc.revision
  await assert.rejects(vectorizeText(doc, id), /Missing local SHX/)
  assert.equal(doc.revision, rev)
})

test('07 · split graphemes, preserve spaces and multiline placement, undo and respect locked layers', async () => {
  const doc = new KJDocument()
  const id = await doc.transact(
    'label',
    (tx) =>
      tx.createEntity('MTEXT', {
        text: '甲 e\u0301\\P乙',
        position: [5, 10],
        height: 2,
        attachmentPoint: 1,
      }).id,
  )
  const parts = (await splitText(doc, id)).map((k) => doc.getObject(k).payload)
  assert.deepEqual(
    parts.map((p) => p.text),
    ['甲', 'e\u0301', '乙'],
  )
  assert.equal(parts[0].position[1], 8)
  assert.ok(parts[1].position[0] > 7)
  assert.ok(parts[2].position[1] < 8)
  assert.equal(doc.getObject(id), null)
  await doc.undo()
  assert.equal(doc.getObject(id).erased, false)
  await doc.transact('lock', (tx) =>
    tx.updateObject(doc.getObject(id).payload.layerId, { payload: { locked: true } }),
  )
  await assert.rejects(splitText(doc, id), /locked/)
})

test('08 · binary tag encoding, wide numbers, raw data, offset buffers, truncation and limits', () => {
  const stream =
    '0\nSECTION\n2\nENTITIES\n0\nTEXT\n1\n图纸\n70\n-12\n90\n-1200000\n160\n9223372036854775807\n10\n1.5\n290\n1\n310\n0001FF\n1004\n0A0B\n0\nENDSEC\n0\nEOF\n'
  const bytes = encodeBinaryDXF(stream)
  assert.equal(isBinaryDXF(bytes), true)
  assert.equal(isBinaryDXF(new Uint8Array(42)), false)
  assert.equal(decodeBinaryDXF(new Uint8Array([1, 2, ...bytes]).subarray(2)), stream)
  assert.throws(() => decodeBinaryDXF(bytes.slice(0, -1)), /unterminated/)
  assert.throws(() => decodeBinaryDXF(bytes, { maxTags: 3 }), /too many tags/)
  assert.throws(() => encodeBinaryDXF(stream.replace('-12', '40000')), /overflow/)
})

test('08 · legacy binary text decodes escaped Unicode without injecting control tags', () => {
  const sample =
    '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nTEXT\n1\n中文\n0\nENDSEC\n0\nEOF\n'
  assert.equal(decodeBinaryDXF(encodeBinaryDXF(sample)), sample)
})

test('08 · SDK binary DXF sniff and read via Blob, byte array, ArrayBuffer and R12 groups', async () => {
  const doc = new KJDocument()
  await doc.transact('line', (tx) => tx.createEntity('LINE', { start: [0, 0], end: [4, 7] }))
  for (const version of ['R12', '2000', '2018']) {
    const data = encodeBinaryDXF(await dxf.write(doc, { version }))
    for (const source of [data, data.buffer, new Blob([data])]) {
      assert.equal(await dxf.sniff(source, {}), true)
      const read = await dxf.read(source, {})
      assert.deepEqual(read.listEntities()[0].payload.end, [4, 7, 0])
    }
  }
})

test('09 · bind xref with nested blocks and colliding names, detach, reopen independently and undo', async () => {
  const target = new KJDocument(),
    src = new KJDocument()
  await target.transact('attach', (tx) => {
    tx.upsertTableRecord('blockRecords', { name: 'Plan', payload: { entityIds: [] } })
    tx.putResource('externalReferences', 'a', {
      name: 'Plan',
      insertionPoint: [5, 6, 0],
      rotation: 0.25,
      scale: [2, 2, 1],
    })
  })
  await src.transact('block', (tx) => {
    const layer = tx.upsertTableRecord('layers', { name: 'Source', payload: { color: 3 } })
    const b = tx.upsertTableRecord('blockRecords', { name: 'Plan', payload: { entityIds: [] } })
    tx.createEntity('LINE', { start: [0, 0], end: [3, 2], layerId: layer.id }, { ownerId: b.id })
    tx.createEntity('INSERT', { blockRecordId: b.id, position: [1, 0] })
  })
  const result = await bindXref(target, 'a', src)
  const copy = KJDocument.open(target.serialize())
  assert.equal(copy.snapshot().resources.externalReferences.a, undefined)
  const ins = copy.getObject(result.insertId)
  assert.deepEqual(ins.payload.position, [5, 6, 0])
  assert.deepEqual(ins.payload.scale, [2, 2, 1])
  const root = copy.getObject(ins.payload.blockRecordId),
    nest = copy.getObject(root.payload.entityIds[0])
  const block = copy.getObject(nest.payload.blockRecordId)
  assert.notEqual(root.name, block.name)
  assert.equal(
    copy.getObject(copy.getObject(block.payload.entityIds[0]).payload.layerId).name,
    'Source',
  )
  const dx = await dxf.read(await dxf.write(copy, {}), {})
  assert.equal(dx.listEntities({ type: 'INSERT' }).length, 2)
  await target.undo()
  assert.equal(target.snapshot().resources.externalReferences.a.name, 'Plan')
})

test('10 · import a DXF paper layout, preserve viewport clipping, frozen layers and resolve names', async () => {
  const src = new KJDocument(),
    target = new KJDocument(),
    ownerId = src.spaces.paperSpaceIds[0]
  await src.transact('paper', (tx) => {
    const layerId = src.snapshot().tables.layers.currentId
    const boundary = tx.createEntity(
      'LWPOLYLINE',
      {
        vertices: [
          [0, 0],
          [5, 0],
          [5, 5],
          [0, 5],
        ],
        closed: true,
      },
      { ownerId },
    )
    tx.createEntity(
      'VIEWPORT',
      {
        center: [2, 2],
        width: 4,
        height: 4,
        viewHeight: 8,
        frozenLayerIds: [layerId],
        clippingBoundaryId: boundary.id,
        nonRectangularClip: true,
      },
      { ownerId },
    )
    tx.createEntity('LINE', { start: [8, 8], end: [7, 8] })
  })
  const read = await dxf.read(await dxf.write(src, {}), {})
  const { layoutId, blockRecordId } = await importPaperLayout(
    target,
    read,
    read.spaces.layoutIds[1],
  )
  const layout = target.getObject(layoutId)
  assert.notEqual(layout.name, 'Layout1')
  const vp = target.getObject(layout.payload.viewportIds[0])
  assert.equal(vp.ownerId, blockRecordId)
  assert.equal(target.getObject(vp.payload.clippingBoundaryId).ownerId, blockRecordId)
  assert.equal(vp.payload.frozenLayerIds[0], target.snapshot().tables.layers.currentId)
  assert.equal(target.listEntities({ type: 'LINE' }).length, 0)
  assert.equal(
    (await dxf.read(await dxf.write(target, {}), {})).listEntities({ type: 'VIEWPORT' }).length,
    1,
  )
  await assert.rejects(importPaperLayout(target, read, read.spaces.layoutIds[0]), /paper layout/)
})

test('11 · HPGL/2 PCL wrapper, relative paths, scaling, pen layers, arcs, labels, DXF and printable vectors', async () => {
  const { document: doc, warnings } = await readHPGL(
    '\x1b%0BIN;SP1;IP0,0,400,400;SC0,10,0,10;PU0,0;PD10,0;PR0,5;AA5,5,90;PU;SP2;CI2;LBtest\x03;ZZ42;SP0;\x1b%0A',
  )
  assert.deepEqual(warnings, ['ZZ'])
  const entities = doc.listEntities()
  assert.deepEqual(entities[1].payload.vertices[1].point, [10, 5, 0])
  assert.equal(entities[3].payload.radius, 2)
  assert.equal(entities[4].payload.text, 'test')
  assert.notEqual(entities[0].payload.layerId, entities[3].payload.layerId)
  assert.equal((await dxf.read(await dxf.write(doc, {}), {})).listEntities().length, 5)
  assert.match(createDrawingPrintHtml(doc, { layoutId: doc.spaces.activeLayoutId }).html, /<svg/)
  await assert.rejects(readHPGL('IN;PU0;'), /unpaired/)
  await assert.rejects(readHPGL('IN;LBbad'), /unterminated/)
})
