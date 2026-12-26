import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, createKJDrawSDK, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7
const units = 'meter'
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function sample(M, n, fraction = 1 / 2) {
  const x = 2 ** -22, y = 2 - 2 ** -n
  const a = [[M, -M], [4, 2], [0, 2]]
  // Measure both contacts from the top corners towards the remote tip.
  const offset = M * fraction, height = 2 * (1 - fraction) - offset
  const b = [
    [Number.MIN_VALUE, 2], [x / 2, y], [x, 2], [2 + x / 2, y], [4 - 2 ** -51, 2],
    [offset + 4 * (1 - fraction), height], [offset, height],
  ]
  const input = { operation: 'difference', tolerance, contours: [ring(a), ring(b)] }
  // The three top contacts and two oblique edge contacts split the
  // difference into five triangles. Each starts at its unique vertex.
  const expected = [
    [b[1], b[2], b[0]], [b[3], b[4], b[2]], [a[0], b[5], b[6]],
    [a[1], b[4], b[5]], [a[2], b[6], b[0]],
  ]
  return { input, expected }
}

// Add the translation exactly. The left triangle would collapse if its
// two top vertices were compared after rounding away one subnormal tick.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0), exponent = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const value = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -value : value
}

function checkCycles({ origin, localContours }, expected) {
  assert.equal(origin[2], 0)
  assert.equal(localContours.length, 5)
  const [ox, oy] = origin.map(ticks)
  const remaining = localContours.map(loop => {
    assert.equal(loop.closed, true)
    if ('hole' in loop) assert.equal(loop.hole, false)
    assert.equal(loop.vertices.length, 3)
    return loop.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0)
      assert.equal(bulge, 0)
      return [ox + ticks(x), oy + ticks(y)]
    })
  })
  for (const triangle of expected) {
    const target = triangle.map(p => p.map(ticks))
    const anchor = ([x, y]) => x === target[0][0] && y === target[0][1]
    const index = remaining.findIndex(loop => loop.some(anchor))
    assert.notEqual(index, -1)
    const [loop] = remaining.splice(index, 1)
    const start = loop.findIndex(anchor)
    assert.deepEqual(loop.slice(start).concat(loop.slice(0, start)), target)
    const [a, b, c] = loop
    assert.ok((b[0] - a[0]) * (c[1] - a[1]) > (b[1] - a[1]) * (c[0] - a[0]))
  }
}

function checkFrame(frame, expected) {
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.tolerance, tolerance)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  checkCycles(frame, expected)
}

for (const M of [2 ** 27, 1e9]) for (const n of [48, 49, 50, 51, 52]) {
  test(`five directed triangles at two midpoint contacts, M=${M}, n=${n}`, async () => {
    const { input, expected } = sample(M, n)
    const proof = certifyPlanarBoolean(input, expected.map(ring))
    assert.equal(proof.status, 'verified_exact', proof.reason)
    assert.equal(proof.symmetricDifferenceAreaBound, 0)
    checkFrame(await computePlanarContourFrame(input), expected)
  })
}

for (const numerator of [1, 7]) {
  test(`five directed triangles retain both oblique contacts at ${numerator}/8`, async () => {
    const { input, expected } = sample(1e9, 52, numerator / 8)
    const [a, b] = input.contours.map(row => row.vertices.map(v => v.point.map(ticks)))
    for (const [corner, contact] of [[1, 5], [2, 6]]) {
      for (const k of [0, 1]) {
        assert.equal(8n * (b[contact][k] - a[corner][k]),
          BigInt(numerator) * (a[0][k] - a[corner][k]))
      }
    }
    const proof = certifyPlanarBoolean(input, expected.map(ring))
    assert.equal(proof.status, 'verified_exact', proof.reason)
    assert.equal(proof.symmetricDifferenceAreaBound, 0)
    checkFrame(await computePlanarContourFrame(input), expected)
  })
}

test('moving the right one-eighth contact outwards by one ulp invalidates the five triangles', async () => {
  const { input, expected } = sample(1e9, 52, 1 / 8)
  const file = await exportPlanarContourFrame(input, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  checkFrame(file.frame, expected)
  const [x, y] = input.contours[1].vertices[5].point
  const step = 2 ** -26
  assert.ok(step < tolerance)

  // The outward step replaces the exact contact with an inexact intersection.
  const moved = structuredClone(input)
  moved.contours[1].vertices[5].point[0] += step
  assert.equal(certifyPlanarBoolean(moved, expected.map(ring)).status, 'unverified')
  assert.deepEqual(await computePlanarContourFrame(moved), { status: 'refused', reason: 'inexact-frame' })

  // Move both copies together so replay still sees a shared vertex.
  const edited = JSON.parse(file.data)
  const [ox, oy] = edited.origin.map(ticks)
  const copies = edited.localContours.flatMap(r => r.vertices).filter(({ point: [u, v] }) =>
    ticks(u) + ox === ticks(x) && ticks(v) + oy === ticks(y))
  assert.equal(copies.length, 2)
  for (const { point } of copies) {
    point[0] += step
    assert.equal(ticks(point[0]) + ox, ticks(x) + ticks(step))
  }
  assert.deepEqual(await verifyPlanarContourFrameFile(input, JSON.stringify(edited), 'JSON', units),
    { status: 'refused', reason: 'frame-mismatch' })
})

test('five midpoint contact triangles survive KJD → DXF → KJD → JSON', async () => {
  const { input, expected } = sample(1e9, 52)
  const sdk = createKJDrawSDK()
  const file = await exportPlanarContourFrame(input, 'KJD', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  checkFrame(file.frame, expected)
  let data = file.data
  for (const [format, next] of [['KJD', 'DXF'], ['DXF', 'KJD'], ['KJD', 'JSON'], ['JSON', null]]) {
    const decoded = await readPlanarContourFrame(data, format, units)
    checkCycles(decoded, expected)
    checkFrame(await verifyPlanarContourFrameFile(input, data, format, units), expected)
    if (next === 'JSON') {
      const { origin, localContours } = decoded
      data = JSON.stringify({ schema: 'kjdraw.planar-local-contours.v1', units, origin, localContours })
    } else if (next) {
      const doc = await sdk.readDocument(data, { format })
      data = await sdk.writeDocument(doc, next === 'DXF' ? { format: next, version: '2018' } : { format: next })
    }
  }
})
