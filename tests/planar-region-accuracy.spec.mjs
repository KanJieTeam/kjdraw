import test from 'node:test'
import assert from 'node:assert/strict'
import { createDXFFileAdapter, createKJDrawSDK, extractRegions, fillRegion, regionAt } from '../packages/kjdraw-sdk/src/index.js'

async function drawing(t, setup) {
  const sdk = createKJDrawSDK(), doc = sdk.createDocument({ units: 'millimeter' })
  t.after(() => sdk.closeDocument(doc.id))
  await doc.transact('Region accuracy fixture', setup)
  const report = await extractRegions(doc, { expectedRevision: doc.revision })
  return { doc, report: JSON.parse(JSON.stringify(report)) }
}
const circle = (tx, x, y, radius) => tx.createEntity('CIRCLE', { center: [x, y, 0], radius })
const boundary = (report, xy) => assert.throws(() => regionAt(report, xy), e => e.details?.code === 'boundary_point')

for (const origin of [0, 1e7]) {
  test('picks on a subdivided native circle survive JSON and DXF at ' + origin, async t => {
    const { doc, report } = await drawing(t, tx => {
      circle(tx, origin, origin, 5)
      tx.createEntity('LINE', { start: [origin, origin - 7, 0], end: [origin, origin + 7, 0] })
    })
    const point = [origin + 3, origin + 4]
    const delta = origin ? 2 ** -29 : 2 ** -51
    for (const u of [-1, 1]) for (const v of [-1, 1]) {
      boundary(report, [origin + 3 * u, origin + 4 * v])
    }
    const half = regionAt(report, [point[0] - delta, point[1]])
    assert.ok(Math.abs(half.netArea - 12.5 * Math.PI) < 1e-12)
    assert.equal(regionAt(report, [point[0] + delta, point[1]]), null)
    const { hatchId } = await fillRegion(doc, report, half.id)
    const loop = doc.getObject(hatchId).payload.boundaryLoops[0].vertices
    const dxf = createDXFFileAdapter()
    const reopened = await dxf.read(await dxf.write(doc, { version: '2018' }))
    const hatch = reopened.listEntities().find(e => e.type === 'HATCH')
    assert.deepEqual(hatch.payload.boundaryLoops[0].vertices, loop)
    const roundtrip = await extractRegions(reopened, { expectedRevision: reopened.revision })
    boundary(roundtrip, point)
    assert.equal(regionAt(roundtrip, [origin + 2, origin]).netArea, half.netArea)
  })

  test('two overlapping disks agree bit for bit on shared bulges at ' + origin, async t => {
    const { report } = await drawing(t, tx => {
      circle(tx, origin, origin, 5)
      circle(tx, origin + 3, origin + 1, 4)
    })
    assert.equal(report.regions.length, 3)
    const edges = new Map()
    let shared = 0
    for (const { outer: { vertices } } of report.regions) for (const [i, a] of vertices.entries()) {
      const b = vertices[(i + 1) % vertices.length]
      const reverse = edges.get([b.x, b.y, a.x, a.y].join())
      if (reverse !== undefined) {
        assert.equal(a.bulge, -reverse)
        shared++
      }
      edges.set([a.x, a.y, b.x, b.y].join(), a.bulge)
    }
    assert.equal(shared, 4)
    boundary(report, [origin + 3, origin + 4])
  })
}

for (const bulge of [-2, -0.5, 0.5, 2]) {
  test('a split signed bulge retains its original apex for boundary picking ' + bulge, async t => {
    const { report } = await drawing(t, tx => {
      tx.createEntity('LWPOLYLINE', { closed: true, vertices: [
        { point: [-2, 0, 0], bulge }, { point: [2, 0, 0], bulge: 0 },
      ] })
      tx.createEntity('LINE', { start: [1, -6, 0], end: [1, 6, 0] })
    })
    boundary(report, [0, -2 * bulge])
    assert.ok(regionAt(report, [0, -bulge]))
    assert.equal(regionAt(report, [0, -3 * bulge]), null)
  })
}

test('annulus area avoids subtracting independently rounded large disk areas', async t => {
  const r = 1e6, s = r - 0.001
  const { report } = await drawing(t, tx => {
    circle(tx, 0, 0, r)
    circle(tx, 0, 0, s)
  })
  const annulus = regionAt(report, [(r + s) / 2, 0])
  assert.equal(annulus.holes.length, 1)
  const expected = Math.PI * (r - s) * (r + s)
  assert.ok(Math.abs(annulus.netArea - expected) < 2e-12)
})
