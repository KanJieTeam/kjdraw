import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7
const units = 'meter'
const unit = 1n << 1074n
const base = unit + (unit >> 52n)

// Express each binary64 coordinate in units of Number.MIN_VALUE before adding
// the origin. Even the smallest height then occupies three integer ticks.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0)
  const exponent = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const magnitude = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -magnitude : magnitude
}

function checkTriangle({ origin, localContours }, height, swap, context) {
  assert.equal(origin[2], 0, context)
  assert.equal(localContours.length, 1, context)
  const [ring] = localContours
  assert.equal(ring.closed, true, context)
  if ('hole' in ring) assert.equal(ring.hole, false, context)
  assert.equal(ring.vertices.length, 3, context)
  const points = ring.vertices.map(({ point: [x, y, z], bulge }) => {
    assert.equal(z, 0, context)
    assert.equal(bulge, 0, context)
    return [ticks(origin[0]) + ticks(x), ticks(origin[1]) + ticks(y)]
  })
  const start = points.findIndex(([x, y]) => x === 0n && y === 0n)
  assert.notEqual(start, -1, context)
  const a = points[(start + 1) % 3], b = points[(start + 2) % 3]
  assert.equal(a[0] * b[1] - a[1] * b[0], base * height, context)
  // Swapping axes reverses orientation, so the apex precedes the base endpoint.
  assert.deepEqual([a, b], swap
    ? [[height, unit / 2n], [0n, base]]
    : [[base, 0n], [unit / 2n, height]], context)
}

for (const n of [104, 512, 1074]) for (const right of [2, 1.5]) for (const swap of [false, true]) {
  const sides = right === 2 ? 'one oblique side' : 'two oblique sides'
  test(`exact intersection with ${sides} and height 3 * 2^-${n} (${swap ? 'swapped axes' : 'xy'})`, async () => {
    const ring = rows => ({
      closed: true,
      vertices: rows.map(([x, y]) => ({ point: swap ? [y, x, 0] : [x, y, 0], bulge: 0 })),
    })
    const a = [[-2, 0], [2, 0], [right, 2], [-1.75, 2]]
    const b = [[0, 0], [0.5, 3 * 2 ** -n], [1 + 2 ** -52, 0], [1, -2], [0, -2]]
    const request = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }
    const height = 3n << BigInt(1074 - n)
    const target = ring(swap ? b.slice(0, 3) : [b[0], b[2], b[1]])
    const certificate = certifyPlanarBoolean(request, [target])
    assert.equal(certificate.status, 'verified_exact', certificate.reason)
    const { coefficient, exponent } = certificate.area
    // Convert the certified area to twice the area in squared integer ticks.
    assert.equal(BigInt(coefficient) << BigInt(exponent + 2 * 1074 + 1), base * height)
    checkTriangle({ origin: [0, 0, 0], localContours: [target] }, height, swap, 'exact target')

    function checkFrame(frame, context) {
      assert.equal(frame.status, 'verified_checked', frame.reason ?? context)
      assert.equal(frame.tolerance, tolerance, context)
      assert.equal(frame.cumulativeDistanceUpper, 0, context)
      assert.equal(frame.symmetricDifferenceUpper, 0, context)
      checkTriangle(frame, height, swap, context)
    }
    checkFrame(await computePlanarContourFrame(request), 'compute')
    if (n !== 1074) return
    for (const format of ['JSON', 'KJD', 'DXF']) {
      const file = await exportPlanarContourFrame(request, format, units)
      assert.equal(file.status, 'verified_checked', file.reason ?? format)
      checkFrame(file.frame, format)
      checkTriangle(await readPlanarContourFrame(file.data, format, units), height, swap, format)
      checkFrame(await verifyPlanarContourFrameFile(request, file.data, format, units), format)
    }
  })
}
