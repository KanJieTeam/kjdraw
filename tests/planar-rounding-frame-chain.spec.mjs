import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createKJDrawSDK, exportPlanarContourApproximation, exportPlanarContourFrame, readPlanarContourFrame,
  verifyPlanarContourApproximationFile, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const sdk = createKJDrawSDK()
const units = 'meter'
const localSchema = 'kjdraw.planar-local-contours.v1'
const worldSchema = 'kjdraw.planar-world-contours.v1'
const cases = roundingCases()
assert.equal(cases.length, 18)

// Allow cyclic starts and ring order to change, preserving direction and multiplicity.
function cycles(contours) {
  return contours.map(({ closed, vertices }) => {
    assert.equal(closed, true)
    const points = vertices.map(({ point, bulge }) => {
      assert.equal(point[2], 0)
      assert.equal(bulge, 0)
      return point
    })
    return points.map((_, i) => JSON.stringify(points.slice(i).concat(points.slice(0, i)))).sort()[0]
  }).sort()
}

// Use only the incoming JSON. World rings belong to model space, while
// local rings retain their block and separate INSERT translation.
async function fromJSON(file, schema) {
  assert.equal(file.schema, schema)
  assert.equal(file.units, units)
  const doc = sdk.createDocument({ units })
  await doc.transact('Reopen contour JSON', tx => {
    const block = schema === localSchema && tx.upsertTableRecord('blockRecords', {
      name: 'LOCAL_CONTOURS', payload: { basePoint: [0, 0, 0], entityIds: [] },
    })
    for (const { closed, vertices } of block ? file.localContours : file.contours) {
      tx.createEntity('LWPOLYLINE', { closed, vertices }, block ? { ownerId: block.id } : undefined)
    }
    if (block) tx.createEntity('INSERT', {
      blockRecordId: block.id, position: file.origin, scale: [1, 1, 1], rotation: 0,
    })
  })
  return doc
}

function worldRings(doc) {
  assert.equal(doc.header.units, units)
  return doc.listEntities().map(({ type, ownerId, payload }) => {
    assert.equal(type, 'LWPOLYLINE')
    assert.equal(ownerId, doc.spaces.modelSpaceId)
    const vertices = payload.vertices.map(({ point, bulge }) => ({ point, bulge }))
    return { closed: payload.closed, vertices }
  })
}

const writeDrawing = (doc, format) =>
  sdk.writeDocument(doc, format === 'DXF' ? { format, version: '2018' } : { format })

// Every directed conversion occurs once per round. JSON is always followed
// by a fresh drawing rebuilt from those bytes.
const round = ['DXF', 'JSON', 'KJD', 'JSON', 'DXF', 'KJD']
const fromKJD = rounds => ['KJD', ...Array(rounds).fill(round).flat()]
async function chain(data, schema, route, check) {
  for (const [i, format] of route.entries()) {
    const next = route[i + 1]
    const json = format === 'JSON' ? JSON.parse(data) : undefined
    const needDoc = schema === worldSchema || (next && next !== 'JSON')
    const doc = !json && needDoc ? await sdk.readDocument(data, { format }) : undefined
    const decoded = schema === localSchema
      ? await readPlanarContourFrame(data, format, units)
      : { contours: json ? json.contours : worldRings(doc) }
    await check(decoded, data, format, i)
    if (next === 'JSON') {
      data = JSON.stringify({ schema, units, ...decoded })
    } else if (next) {
      data = await writeDrawing(doc ?? await fromJSON(json, schema), next)
    }
  }
}

// The local coordinates in these two fixtures lie on the 2^-29 grid.
// Count strict interior crossings separately from coincident endpoints.
function topology(contours) {
  const side = ([x,y], [u,v], [a,b]) => (u-x)*(b-y) - (v-y)*(a-x)
  let crossings = 0
  const rows = contours.map(({ vertices }) => {
    const row = vertices.map(({ point: [x,y] }) => [BigInt(x*2**29), BigInt(y*2**29)])
    assert.equal(new Set(row.map(String)).size, row.length)
    for (let i = 0; i < row.length; i++) for (let j = i+2; j < row.length; j++) {
      const a = row[i], b = row[i+1], c = row[j], d = row[(j+1)%row.length]
      if (side(a,b,c)*side(a,b,d) < 0n && side(c,d,a)*side(c,d,b) < 0n) crossings++
    }
    return row
  })
  const points = rows.flat()
  const shared = points.length - new Set(points.map(String)).size
  return { sizes: rows.map(row => row.length), shared, crossings }
}

for (const [label, damage] of [
  ['cross/500000000/4/false', { sizes: [4,4], shared: 1, crossings: 0 }],
  ['turn/500000000/6', { sizes: [8], shared: 0, crossings: 2 }],
]) {
  test(`lossy world addition survives JSON → DXF → KJD and fails frame replay for ${label}`, async () => {
    const { request } = cases.find(c => c.label === label)
    const file = await exportPlanarContourFrame(request, 'JSON', units)
    assert.equal(file.status, 'verified_checked', file.reason)
    const { origin, localContours } = structuredClone(await readPlanarContourFrame(file.data, 'JSON', units))
    assert.deepEqual(topology(localContours), { sizes: damage.sizes, shared: 0, crossings: 0 })
    // Simulate a consumer flattening the INSERT and subtracting it again.
    for (const { vertices } of localContours) for (const { point } of vertices) {
      for (const i of [0,1]) point[i] = (origin[i] + point[i]) - origin[i]
    }
    const expected = cycles(localContours)
    const edited = JSON.stringify({ schema: localSchema, units, origin, localContours })
    await chain(edited, localSchema, ['JSON', 'DXF', 'KJD'], async (decoded, data, format) => {
      assert.deepEqual(decoded.origin, file.frame.origin, format)
      assert.deepEqual(cycles(decoded.localContours), expected, format)
      assert.deepEqual(topology(decoded.localContours), damage, format)
      assert.deepEqual(await verifyPlanarContourFrameFile(request, data, format, units),
        { status: 'refused', reason: 'frame-mismatch' }, format)
    })
  })
}

test('a one-ulp JSON edit survives conversion and fails world replay in both drawing formats', async () => {
  const { request } = cases.find(c => c.label === 'cross/500000000/1/false')
  const file = await exportPlanarContourApproximation(request, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  const edited = JSON.parse(file.data)
  const corner = edited.contours.flatMap(r => r.vertices).find(({ point: [x, y] }) => x === 5e8 - 5 && y === 0)
  assert.ok(corner)
  corner.point[0] += 2 ** -24
  const doc = await fromJSON(JSON.parse(JSON.stringify(edited)), worldSchema)
  for (const format of ['KJD', 'DXF']) {
    const data = await writeDrawing(doc, format)
    assert.deepEqual(cycles(worldRings(await sdk.readDocument(data, { format }))), cycles(edited.contours))
    assert.deepEqual(await verifyPlanarContourApproximationFile(request, data, format, units),
      { status: 'refused', reason: 'readback-mismatch' })
  }
})

for (const { label, request } of cases) {
  test(`mixed frame chain preserves the translation and local cycles for ${label}`, async () => {
    const first = await exportPlanarContourFrame(request, 'KJD', units)
    assert.equal(first.status, 'verified_checked', first.reason)
    const { origin, localContours } = first.frame
    assert.ok(origin[0] !== 0 || origin[1] !== 0)
    assert.equal(first.frame.cumulativeDistanceUpper, 0)
    assert.equal(first.frame.symmetricDifferenceUpper, 0)
    const expected = cycles(localContours)
    await chain(first.data, localSchema, fromKJD(2), async (decoded, data, format, i) => {
      const step = `${label} step ${i} ${format}`
      assert.deepEqual(decoded.origin, origin, step)
      assert.deepEqual(cycles(decoded.localContours), expected, step)
      const proof = await verifyPlanarContourFrameFile(request, data, format, units)
      assert.deepEqual(proof, first.frame, step)
    })
  })

  test(`mixed standalone world files retain both budget decisions for ${label}`, async () => {
    const [family, shift, k] = label.split('/')
    const over = Math.abs(Number(shift)) === 5e8 && (family === 'cross' ? k === '4' : Number(k) < 7)
    let refusal
    for (const budget of ['cumulative', 'boundary']) {
      const options = { budget }
      const first = await exportPlanarContourApproximation(request, 'KJD', units, options)
      if (budget === 'cumulative' && over) {
        assert.equal(first.status, 'refused')
        assert.equal('data' in first, false)
        refusal = first
        for (const format of ['JSON', 'DXF']) {
          assert.deepEqual(await exportPlanarContourApproximation(request, format, units, options), refusal)
        }
        continue
      }
      assert.equal(first.status, 'verified_checked', first.reason)
      assert.equal(first.geometry.budget, budget)
      assert.equal(first.geometry.tolerance, 1e-7)
      assert.ok(first.geometry.checksPassed.includes('file-readback'))
      const expected = cycles(first.geometry.contours)
      await chain(first.data, worldSchema, fromKJD(1), async ({ contours }, data, format, i) => {
        const step = `${label} ${budget} step ${i} ${format}`
        assert.deepEqual(cycles(contours), expected, step)
        const proof = await verifyPlanarContourApproximationFile(request, data, format, units, options)
        assert.deepEqual(proof, first.geometry, step)
        if (refusal) {
          assert.deepEqual(await verifyPlanarContourApproximationFile(request, data, format, units), refusal, step)
        }
      })
    }
  })
}
