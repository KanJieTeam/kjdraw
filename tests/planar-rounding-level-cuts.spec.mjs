import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const units = 'meter'
const right = 4 + 2 ** -50
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function sample(n) {
  const h = 3 * 2 ** -n
  const a = [[0, 0], [5, 0], [5, 2], [2, 2]]
  const b = [[-1, -2], [-1, 2], [2.5, 2], [2.5, 0], [3, 0], [3.5, h], [right, 0], [4, -2]]
  const input = { operation: 'intersection', tolerance: 1e-7, contours: [ring(a), ring(b)] }
  // The diagonal from (2, 2) to (0, 0) crosses the apex level at (h, h).
  // That subdivision belongs only to the construction, never to the file.
  const expected = [
    [[0, 0], [2.5, 0], [2.5, 2], [2, 2]],
    [[3, 0], [right, 0], [3.5, h]],
  ]
  return { input, h, expected }
}

// Add the origin in integer multiples of the smallest binary64 subnormal.
const bits = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  bits.setFloat64(0, Math.abs(x))
  const word = bits.getBigUint64(0)
  const exponent = word >> 52n
  const fraction = word & ((1n << 52n) - 1n)
  const value = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -value : value
}

function checkCycles({ origin, localContours }, { expected, h }) {
  assert.equal(origin[2], 0)
  assert.equal(localContours.length, 2)
  for (const points of expected) {
    const contour = localContours.find(r => r.vertices.length === points.length)
    assert.ok(contour, `missing ${points.length}-vertex cycle`)
    assert.equal(contour.closed, true)
    if ('hole' in contour) assert.equal(contour.hole, false)
    const world = contour.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0)
      assert.equal(bulge, 0)
      return [ticks(x) + ticks(origin[0]), ticks(y) + ticks(origin[1])]
    })
    assert.ok(!world.some(([x, y]) => x === ticks(h) && y === ticks(h)))
    const start = world.findIndex(([x, y]) => x === ticks(points[0][0]) && y === 0n)
    assert.notEqual(start, -1)
    assert.deepEqual(world.slice(start).concat(world.slice(0, start)), points.map(p => p.map(ticks)))
  }
}

for (const n of [104, 512, 1074]) {
  test(`restore both directed cycles without the diagonal cut at height 3 * 2^-${n}`, async () => {
    const fixture = sample(n)
    const { input, expected } = fixture
    const proof = certifyPlanarBoolean(input, expected.map(ring))
    assert.equal(proof.status, 'verified_exact', proof.reason)
    assert.equal(proof.symmetricDifferenceAreaBound, 0)
    const frame = await computePlanarContourFrame(input)
    assert.equal(frame.status, 'verified_checked', frame.reason)
    assert.equal(frame.tolerance, input.tolerance)
    assert.equal(frame.cumulativeDistanceUpper, 0)
    assert.equal(frame.symmetricDifferenceUpper, 0)
    checkCycles(frame, fixture)
    for (const format of ['JSON', 'KJD', 'DXF']) {
      const file = await exportPlanarContourFrame(input, format, units)
      assert.equal(file.status, 'verified_checked', file.reason ?? format)
      assert.deepEqual(file.frame, frame)
      checkCycles(await readPlanarContourFrame(file.data, format, units), fixture)
    }
  })
}

test('JSON replay rejects the redundant diagonal cut even with exact set equality', async () => {
  const { input, h } = sample(1074)
  const file = await exportPlanarContourFrame(input, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  const doc = JSON.parse(file.data)
  const [ox, oy] = doc.origin
  const { vertices } = doc.localContours.find(r => r.vertices.length === 4)
  const start = vertices.findIndex(({ point: [x, y] }) => x === -ox && y === -oy)
  assert.notEqual(start, -1)
  const point = [h - ox, h - oy, 0]
  assert.equal(ticks(point[0]) + ticks(ox), ticks(h))
  assert.equal(ticks(point[1]) + ticks(oy), ticks(h))
  vertices.splice(start, 0, { point, bulge: 0 })
  const data = JSON.stringify(doc)
  const reopened = await readPlanarContourFrame(data, 'JSON', units)
  const local = input.contours.map(r => ring(r.vertices.map(({ point: [x, y] }) => [x - ox, y - oy])))
  const proof = certifyPlanarBoolean({ ...input, contours: local }, reopened.localContours)
  assert.equal(proof.status, 'verified_exact', proof.reason)
  assert.equal(proof.symmetricDifferenceAreaBound, 0)
  assert.deepEqual(await verifyPlanarContourFrameFile(input, data, 'JSON', units),
    { status: 'refused', reason: 'frame-mismatch' })
})
