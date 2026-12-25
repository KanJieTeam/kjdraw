// Track E. All drawings are generated in memory. No private data or model access.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { computePlanarContours, createKJDrawSDK } from '../../../packages/kjdraw-sdk/src/index.js'

const angles = [17.3, 31.7, -43.2, 8.8]
const checkpoints = [10, 100, 1000]
const dxfPasses = 10
const wasm = await readFile(new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm', import.meta.url))
const wasmSha256 = createHash('sha256').update(wasm).digest('hex')

// A rounded rectangle with native circular arcs and straight sides. Offset only
// constructs the input. Each trial compares against its own original vertices.
const shape = await computePlanarContours({
  operation: 'offset', distance: 1.125, tolerance: 1e-7,
  contours: [{ closed: true, vertices: [[0, 0, 0], [35, 0, 0], [35, 10, 0], [0, 10, 0]].map(point => ({ point })) }],
})
assert.equal(shape.contours.length, 1)
const fixture = shape.contours[0].vertices
assert.equal(fixture.length, 8)
assert.equal(fixture.filter(v => v.bulge).length, 4)

function signedArea(vertices) {
  const [x, y] = vertices[0].point
  let area = 0
  for (const [i, { point: [a, b], bulge }] of vertices.entries()) {
    const [u, v] = vertices[(i + 1) % vertices.length].point
    area += ((a - x) * (v - y) - (b - y) * (u - x)) / 2
    if (bulge) {
      const angle = 4 * Math.atan(bulge)
      const radius = Math.hypot(u - a, v - b) * (1 + bulge ** 2) / (4 * Math.abs(bulge))
      area += radius ** 2 * (angle - Math.sin(angle)) / 2
    }
  }
  return area
}

function read(document) {
  const entities = document.listEntities()
  assert.equal(entities.length, 1)
  const { type, payload } = entities[0]
  assert.equal(type, 'LWPOLYLINE')
  assert.equal(payload.closed, true)
  assert.equal(payload.vertices.length, fixture.length)
  for (const [i, v] of payload.vertices.entries()) {
    assert.equal(v.point.length, 3)
    assert.ok(v.point.every(Number.isFinite) && v.point[2] === 0 && Number.isFinite(v.bulge ?? 0))
    assert.equal(Math.sign(v.bulge ?? 0), Math.sign(fixture[i].bulge ?? 0))
  }
  return payload.vertices
}

function compare(actual, reference) {
  const maxVertexMm = Math.max(...actual.map(({ point: [x, y] }, i) =>
    Math.hypot(x - reference[i].point[0], y - reference[i].point[1])))
  const maxBulge = Math.max(...actual.map((v, i) => Math.abs((v.bulge ?? 0) - (reference[i].bulge ?? 0))))
  const absAreaMm2 = Math.abs(signedArea(actual) - signedArea(reference))
  assert.ok(Number.isFinite(maxVertexMm + maxBulge + absAreaMm2) && signedArea(actual) > 0)
  return { maxVertexMm, maxBulge, absAreaMm2 }
}

async function drawing(center) {
  const sdk = createKJDrawSDK()
  const document = sdk.createDocument({ units: 'millimeter' })
  const vertices = fixture.map(({ point, bulge }) => ({ point: point.map((n, i) => n + center[i]), bulge }))
  await document.transact('Rounded plate', tx => tx.createEntity('LWPOLYLINE', { closed: true, vertices }, { id: 'plate' }))
  async function rotate(angleDegrees) {
    const rev = document.revision
    await sdk.executeCommand('ROTATE', { ids: ['plate'], center, angleDegrees }, { document })
    assert.equal(document.revision, rev + 1)
  }
  return { sdk, document, rotate }
}

async function rigid(center) {
  const { document, rotate } = await drawing(center)
  const reference = read(document)
  const samples = []
  let peakForwardMm = 0, peakReturnMm = 0
  for (let round = 1; round <= checkpoints.at(-1); round++) {
    const angle = angles[(round - 1) % angles.length]
    const radians = angle * Math.PI / 180
    const expected = read(document).map(({ point, bulge }) => {
      const dx = point[0] - center[0], dy = point[1] - center[1]
      return { point: [center[0] + (dx * Math.cos(radians) - dy * Math.sin(radians)),
        center[1] + (dx * Math.sin(radians) + dy * Math.cos(radians)), 0], bulge }
    })
    await rotate(angle)
    const forward = compare(read(document), expected)
    // Also check the forward leg so a no-op cannot appear perfectly reversible.
    assert.ok(forward.maxVertexMm < 1e-5, 'Unexpected forward rotation')
    peakForwardMm = Math.max(peakForwardMm, forward.maxVertexMm)
    await rotate(-angle)
    const drift = compare(read(document), reference)
    peakReturnMm = Math.max(peakReturnMm, drift.maxVertexMm)
    if (checkpoints.includes(round)) samples.push({ round, ...drift, peakForwardMm, peakReturnMm })
  }
  return samples
}

async function dxf(center) {
  let { sdk, document, rotate } = await drawing(center)
  await rotate(angles[0])
  const reference = read(document)
  const samples = []
  for (let round = 1; round <= dxfPasses; round++) {
    const data = await sdk.writeDocument(document, { format: 'DXF', version: '2018' })
    sdk = createKJDrawSDK()
    document = await sdk.readDocument(data, { format: 'DXF' })
    samples.push({ round, ...compare(read(document), reference) })
  }
  return samples
}

const trials = []
for (const center of [[0, 0, 0], [99000000, -99000000, 0]]) {
  trials.push({ center, rigid: await rigid(center), dxf2018: await dxf(center) })
}
console.log(JSON.stringify({ track: 'E', node: process.version, wasmSha256, rotationDegrees: angles, trials }, null, 2))
