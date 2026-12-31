import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeGeoPackage } from '../packages/kjdraw-sdk/bin/kjdraw-geopackage.mjs'
import {
  KJDocument,
  reviewBaseRevision,
  revisionCloudAreas,
  addRevisionClouds,
  createDXFFileAdapter,
} from '../packages/kjdraw-sdk/src/index.js'
import { layoutCanvasMText } from '../packages/kjdraw-sdk/src/geometry/canvas-mtext.js'
test('GeoPackage preserves approved coordinates and refuses unsupported geometry and overwrites', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kjdraw-gpkg-'))
  try {
    const f = join(dir, 'map.gpkg'),
      doc = KJDocument.create({ units: 'meter' })
    await doc.transact('Map', (tx) => {
      tx.createEntity('POINT', { position: [15, 30, 0] })
      tx.createEntity('LINE', { start: [15, 30, 0], end: [20, 42, 0] })
      tx.createEntity('LWPOLYLINE', {
        vertices: [
          [0, 0],
          [2, 0],
          [2, 2],
          [0, 2],
        ],
        closed: true,
      })
    })
    const options = { epsg: 3857, layer: '0' }
    assert.equal(writeGeoPackage(doc, f, options), 3)
    const db = new DatabaseSync(f, { readOnly: true })
    try {
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
      assert.equal(db.prepare('PRAGMA application_id').get().application_id, 0x47504b47)
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
      const rows = db.prepare('SELECT * FROM features ORDER BY fid').all()
      const geom = rows.map((r) => Buffer.from(r.geom))
      assert.deepEqual(
        geom.map((b) => b.readUInt32LE(9)),
        [1, 2, 3],
      )
      assert.equal(geom[0].readInt32LE(4), 3857)
      assert.equal(geom[0].readDoubleLE(13), 15)
      assert.equal(geom[1].readDoubleLE(41), 42)
      assert.equal(geom[2].readUInt32LE(17), 5)
      assert.deepEqual(geom[2].subarray(-16), geom[2].subarray(21, 37))
    } finally {
      db.close()
    }
    const initial = await readFile(f)
    assert.throws(() => writeGeoPackage(doc, f, options))
    assert.deepEqual(await readFile(f), initial)
    await doc.transact('Curved', (tx) => tx.createEntity('CIRCLE', { center: [1, 2], radius: 5 }))
    assert.throws(() => writeGeoPackage(doc, join(dir, 'no.gpkg'), options), /Unsupported/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
test('revision clouds require approval, preserve bulges through DXF and undo in one revision', async () => {
  const old = KJDocument.create(),
    doc = KJDocument.create()
  for (const d of [old, doc])
    await d.transact('Frame', (tx) => {
      for (const [start, end] of [
        [
          [0, 0],
          [44, 0],
        ],
        [
          [44, 0],
          [44, 25],
        ],
        [
          [44, 25],
          [3, 25],
        ],
        [
          [3, 25],
          [0, 0],
        ],
      ])
        tx.createEntity('LINE', { start, end })
      tx.createEntity('CIRCLE', { center: [20, 10], radius: d === old ? 2 : 4 })
    })
  const r = reviewBaseRevision(old, doc)
  assert.equal(revisionCloudAreas(r).length, 1)
  await assert.rejects(addRevisionClouds(doc, r, { approved: false }))
  const [id] = await addRevisionClouds(doc, r, { approved: true })
  assert.equal(doc.getObject(id).type, 'LWPOLYLINE')
  const dx = createDXFFileAdapter()
  const copy = await dx.read(await dx.write(doc, { version: '2018' }))
  assert.ok(
    copy.listEntities({ type: 'LWPOLYLINE' })[0].payload.vertices.every((v) => v.bulge === 0.36),
  )
  await assert.rejects(addRevisionClouds(doc, r, { approved: true }))
  await doc.undo()
  assert.equal(doc.listEntities({ type: 'LWPOLYLINE' }).length, 0)
})
test('final inline fractions and hanging indents, keeping malformed controls explicit', () => {
  const layout = (text) =>
    layoutCanvasMText({ text, height: 2, position: [0, 0, 0], attachmentPoint: 1 })
  assert.ok(layout('\\S 1 / 2 ').lines[0].runs[0].bar)
  assert.equal(layout('\\pxi-1,l2;abc').lines[0].runs[0].left, 2)
  assert.throws(() => layout('\\S2/3\\W'))
  assert.throws(() => layout('\\Funsafe'))
})
