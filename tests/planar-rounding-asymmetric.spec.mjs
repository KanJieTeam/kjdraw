import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, createKJDrawSDK,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK()
const tolerance = 1e-7
const units = 'meter'

function rectangle(lo, right, top, swap = false) {
  const corners = [[lo, lo], [right, lo], [right, top], [lo, top]]
  return {
    closed: true,
    vertices: corners.map(([x, y]) => ({ point: swap ? [y, x, 0] : [x, y, 0], bulge: 0 })),
  }
}

// Add the translation in units of 2^-1074, keeping even a one-tick side exact.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0)
  const exponent = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const value = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -value : value
}

function checkWorld({ origin, localContours }, expected, label) {
  assert.equal(origin[2], 0, label)
  assert.equal(localContours.length, 1, label)
  const [row] = localContours
  assert.equal(row.closed, true, label)
  if ('hole' in row) assert.equal(row.hole, false, label)
  const [ox, oy] = origin.map(ticks)
  const points = row.vertices.map(({ point: [x, y, z], bulge }) => {
    assert.equal(z, 0, label)
    assert.equal(bulge, 0, label)
    return [ox + ticks(x), oy + ticks(y)]
  })
  const start = points.findIndex(([x, y]) => x === expected[0][0] && y === expected[0][1])
  assert.notEqual(start, -1, label)
  assert.deepEqual(points.slice(start).concat(points.slice(0, start)), expected, label)
}

function checkFrame(frame, expected, label) {
  assert.equal(frame.status, 'verified_checked', frame.reason ?? label)
  assert.equal(frame.tolerance, tolerance, label)
  assert.equal(frame.cumulativeDistanceUpper, 0, label)
  assert.equal(frame.symmetricDifferenceUpper, 0, label)
  checkWorld(frame, expected, label)
}

for (const k of [1n, 7n]) for (const shape of ['width', 'height', 'square']) {
  test(`intersection keeps a ${k}-tick ${shape} through three exchanges`, async () => {
    const d = Number(k) * Number.MIN_VALUE
    const swap = shape === 'height'
    const high = shape === 'square' ? 2 * d : 4
    const request = extent => ({
      operation: 'intersection', tolerance,
      contours: [rectangle(-16, extent, shape === 'square' ? extent : 4, swap), rectangle(d, 8, 8, swap)],
    })
    const input = request(2 * d)
    const neighbor = request(2 * d + Number.MIN_VALUE)
    const target = rectangle(d, swap ? high : 2 * d, swap ? 2 * d : high)
    const proof = certifyPlanarBoolean(input, [target])
    assert.equal(proof.status, 'verified_exact', proof.reason)
    assert.equal(proof.symmetricDifferenceAreaBound, 0)

    // The output is counterclockwise even when swapping axes reverses both inputs.
    const right = shape === 'height' ? 4n << 1074n : 2n * k
    const top = shape === 'width' ? 4n << 1074n : 2n * k
    const expected = [[k, k], [right, k], [right, top], [k, top]]
    checkFrame(await computePlanarContourFrame(input), expected, 'compute')
    // A different valid intersection just one tick wider must fail replay
    // even though the discrepancy is far below the construction tolerance.
    const other = await computePlanarContourFrame(neighbor)
    assert.equal(other.status, 'verified_checked', other.reason)
    for (const format of ['JSON', 'KJD', 'DXF']) {
      const file = await exportPlanarContourFrame(input, format, units)
      assert.equal(file.status, 'verified_checked', file.reason ?? format)
      checkFrame(file.frame, expected, `${format} export`)
      let data = file.data
      for (let pass = 1; pass <= 3; pass++) {
        const label = `${format} pass ${pass}`
        const decoded = await readPlanarContourFrame(data, format, units)
        checkWorld(decoded, expected, label)
        checkFrame(await verifyPlanarContourFrameFile(input, data, format, units), expected, label)
        if (pass === 3) break
        if (format === 'JSON') {
          const { origin, localContours } = decoded
          data = JSON.stringify({ schema: 'kjdraw.planar-local-contours.v1', units, origin, localContours })
        } else {
          const doc = await sdk.readDocument(data, { format })
          data = await sdk.writeDocument(doc, format === 'DXF' ? { format, version: '2018' } : { format })
        }
      }
      assert.deepEqual(await verifyPlanarContourFrameFile(neighbor, data, format, units),
        { status: 'refused', reason: 'frame-mismatch' }, format)
    }
  })
}
