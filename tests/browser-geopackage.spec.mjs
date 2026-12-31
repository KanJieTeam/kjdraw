import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { KJDocument } from '../packages/kjdraw-sdk/src/document.js'
import { exportBrowserGeoPackage } from '../packages/kjdraw-sdk/src/browser-geopackage.js'
import { writeGeoPackage } from '../packages/kjdraw-sdk/bin/kjdraw-geopackage.mjs'

function checkDatabase(doc, layer, epsg, check) {
  const revision = doc.revision
  const data = exportBrowserGeoPackage(doc, layer, epsg)
  assert.equal(doc.revision, revision)
  assert.ok(data instanceof Uint8Array)
  const dir = mkdtempSync(join(tmpdir(), 'kj-browser-gpkg-'))
  try {
    const file = join(dir, 'output.gpkg')
    writeFileSync(file, data, { flag: 'wx' })
    const db = new DatabaseSync(file)
    try {
      assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
      assert.equal(db.prepare('PRAGMA application_id').get().application_id, 0x47504b47)
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, 10300)
      const main = db
        .prepare("SELECT * FROM gpkg_contents WHERE identifier=? AND table_name='features'")
        .get(layer)
      assert.equal(main.srs_id, epsg)
      assert.equal(main.data_type, 'features')
      assert.ok(!Number.isNaN(Date.parse(main.last_change)))
      const geometry = db
        .prepare(
          "SELECT * FROM gpkg_geometry_columns WHERE table_name='features' AND column_name='geom'",
        )
        .get()
      assert.deepEqual(
        [geometry.srs_id, geometry.geometry_type_name, geometry.z, geometry.m],
        [epsg, 'GEOMETRY', 0, 0],
      )
      assert.deepEqual(
        db
          .prepare('SELECT srs_id FROM gpkg_spatial_ref_sys ORDER BY srs_id')
          .all()
          .map((row) => row.srs_id),
        epsg === 4326 ? [-1, 0, 4326] : [-1, 0, 3857, 4326],
      )
      check({ data, db, main, dir })
    } finally {
      db.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('browser GeoPackage: SQLite integrity, EPSG, layer filtering, source identity and byte-for-byte CLI geometry', async () => {
  const doc = KJDocument.create(),
    layer = "测绘 'X';--"
  await doc.transact('map', (tx) => {
    const layerId = tx.upsertTableRecord('layers', { name: layer }).id
    tx.createEntity(
      'POINT',
      { position: [-123.25, 48.125], layerId },
      { id: 'control', source: { originalHandle: 'AA1' } },
    )
    tx.createEntity('LINE', { start: [-122, 47], end: [-120, 45], layerId })
    tx.createEntity('LWPOLYLINE', {
      vertices: [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
      closed: true,
      layerId,
    })
    tx.createEntity('LWPOLYLINE', {
      vertices: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
      closed: true,
      layerId,
    })
    tx.createEntity('LWPOLYLINE', {
      vertices: [
        [2, 0],
        [2, 1],
      ],
      layerId,
    })
    tx.createEntity('CIRCLE', { center: [3, 9], radius: 5 })
    tx.createEntity(
      'CIRCLE',
      { center: [3, 9], radius: 5, layerId },
      { ownerId: doc.spaces.paperSpaceIds[0] },
    )
  })
  checkDatabase(doc, layer, 4326, ({ db, main, dir }) => {
    assert.deepEqual([main.min_x, main.min_y, main.max_x, main.max_y], [-123.25, 0, 2, 48.125])
    const rows = db.prepare('SELECT * FROM features ORDER BY fid').all()
    assert.equal(rows.length, 5)
    assert.deepEqual([rows[0].handle, rows[0].source_id, rows[0].layer], ['AA1', 'control', layer])
    assert.deepEqual(
      rows.map((row) => Buffer.from(row.geom).readUInt32LE(9)),
      [1, 2, 3, 3, 2],
    )
    assert.deepEqual(rows[2].geom, rows[3].geom)
    const cliPath = join(dir, 'cli.gpkg')
    writeGeoPackage(doc, cliPath, { epsg: 4326, layer })
    const cli = new DatabaseSync(cliPath, { readOnly: true })
    try {
      assert.deepEqual(rows, cli.prepare('SELECT * FROM features ORDER BY fid').all())
    } finally {
      cli.close()
    }
  })
})

test('browser GeoPackage: balanced multilevel B-tree, UTF-8 metadata index overflow and long WKB page chains', async () => {
  const doc = KJDocument.create(),
    layer = '地'.repeat(410),
    n = 1200
  const vertices = Array.from({ length: 10000 }, (_, i) => [i, i * 0.125])
  await doc.transact('large layer', (tx) => {
    const layerId = tx.upsertTableRecord('layers', { name: layer }).id
    for (let i = 0; i < n; i++)
      tx.createEntity('POINT', { position: [i + 0.1, i + 0.2], layerId }, { id: 'point-' + i })
    tx.createEntity('LWPOLYLINE', { vertices, layerId })
  })
  checkDatabase(doc, layer, 3857, ({ db, data, main }) => {
    assert.ok(data.length > 4096 * 256)
    assert.equal(main.max_x, 9999)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM features').get().n, n + 1)
    const select = db.prepare('SELECT * FROM features WHERE fid=?')
    for (const i of [0, 1, 126, 127, 128, 299, 599, 850, n - 1]) {
      const row = select.get(i + 1),
        b = Buffer.from(row.geom)
      assert.equal(row.source_id, 'point-' + i)
      assert.equal(b.readDoubleLE(13), i + 0.1)
      assert.equal(b.readDoubleLE(21), i + 0.2)
    }
    const b = Buffer.from(select.get(n + 1).geom)
    assert.deepEqual([...b.subarray(0, 4)], [71, 80, 0, 1])
    assert.equal(b.readInt32LE(4), 3857)
    assert.equal(b.readUInt32LE(13), vertices.length)
    assert.equal(b.readDoubleLE(b.length - 8), vertices.at(-1)[1])
    // The generated database is editable by a real SQLite engine.
    db.exec('DELETE FROM features WHERE fid BETWEEN 256 AND 1100;VACUUM')
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
  })
})

test('browser GeoPackage refuses missing or empty layers, unsupported CRS, out-of-range, nonplanar and lossy geometry', async () => {
  const doc = KJDocument.create()
  assert.throws(() => exportBrowserGeoPackage(doc, '0', 0), /EPSG/)
  assert.throws(() => exportBrowserGeoPackage(doc, 'not found', 4326), /Layer not found/)
  assert.throws(() => exportBrowserGeoPackage(doc, '0', 4326), /No features/)
  for (const [type, payload, epsg, reason] of [
    ['POINT', { position: [181, 0] }, 4326, /Coordinates/],
    ['POINT', { position: [0, 91] }, 4326, /Coordinates/],
    ['POINT', { position: [0, 0, 1] }, 3857, /Coordinates/],
    ['POINT', { position: [0, 0], normal: [0, 1, 0] }, 3857, /flat/],
    ['LINE', { start: [0, 0], end: [21000000, 1] }, 3857, /Coordinates/],
    ['LWPOLYLINE', { vertices: [{ point: [0, 0], bulge: 1 }, [1, 1]] }, 3857, /Unsupported/],
    [
      'LWPOLYLINE',
      {
        vertices: [
          [0, 0],
          [1, 0],
        ],
        closed: true,
      },
      3857,
      /Insufficient/,
    ],
    ['CIRCLE', { center: [0, 0], radius: 1 }, 3857, /Unsupported/],
  ]) {
    const input = KJDocument.create()
    await input.transact('test', (tx) => tx.createEntity(type, payload))
    assert.throws(() => exportBrowserGeoPackage(input, '0', epsg), reason)
  }
})
