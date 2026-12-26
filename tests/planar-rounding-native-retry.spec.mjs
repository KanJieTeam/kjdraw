import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computeAlgebraicBoolean, computePlanarContourFrame, computePlanarContours,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { exactLinearFrames } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

test('retry an exact translation when native construction loses the diagonal cut', async () => {
  const y = 2 ** -53, L = -2 + 2 ** -51
  const rows = [
    [[-1, -1], [1.5, 1.5], [-1, 1.5]],
    [[L, y], [6, y], [6, 2], [L, 2]],
  ]
  const ticks = x => BigInt(x * 2 ** 53)
  function requestAt(dx) {
    const contours = rows.map(points => ({
      closed: true,
      vertices: points.map(([x, y]) => {
        assert.equal(ticks(x - dx) + ticks(dx), ticks(x))
        return { point: [x - dx, y, 0], bulge: 0 }
      }),
    }))
    return { operation: 'intersection', tolerance: 1e-7, contours }
  }

  // The diagonal x = y meets the lower clip edge at (2^-53, 2^-53).
  // Add the origin in integer ticks to detect a cut rounded down to zero.
  function checkCut(origin, contours) {
    assert.equal(contours.length, 1)
    const { vertices } = contours[0]
    assert.equal(vertices.length, 4)
    assert.ok(vertices.some(({ point: [x, y] }) =>
      ticks(origin[0]) + ticks(x) === 1n && ticks(origin[1]) + ticks(y) === 1n))
  }

  const request = requestAt(0)
  const localized = exactLinearFrames(await computeAlgebraicBoolean(request))
  assert.equal(localized.status, 'localized', localized.reason)
  assert.equal(localized.candidates.next().done, false)

  // Exhibit one working origin independently of the frame search.
  const shifted = requestAt(0.5)
  const { contours } = await computePlanarContours(shifted)
  assert.equal(certifyPlanarBoolean(shifted, contours).status, 'verified_exact')
  checkCut([0.5, 0], contours)

  const frame = await computePlanarContourFrame(request)
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  checkCut(frame.origin, frame.localContours)
})

test('retain the 2^-56 cut and certify the original unsplit edges in every frame format', async () => {
  const h = 2 ** -52
  const rows = [
    [[1, -1], [1 + h, 15], [2, 15]],
    [[0, 0], [2.5, 0], [2.5, 16], [0, 16]],
  ]
  const ticks = x => BigInt(x * 2 ** 56)
  const unit = 1n << 56n
  // At y = 0 the two sides have advanced h/16 and 1/16 from x = 1.
  const expected = [
    [unit + 1n, 0n], [unit + unit / 16n, 0n],
    [2n * unit, 15n * unit], [unit + 16n, 15n * unit],
  ]

  function unsplitAt([ox, oy]) {
    const contours = rows.map(points => ({
      closed: true,
      vertices: points.map(([x, y]) => {
        assert.equal(ticks(x - ox) + ticks(ox), ticks(x))
        assert.equal(ticks(y - oy) + ticks(oy), ticks(y))
        return { point: [x - ox, y - oy, 0], bulge: 0 }
      }),
    }))
    return { operation: 'intersection', tolerance: 1e-7, contours }
  }

  function checkExact({ origin, localContours }) {
    const certificate = certifyPlanarBoolean(unsplitAt(origin), localContours)
    assert.equal(certificate.status, 'verified_exact', certificate.reason)
    assert.equal(certificate.symmetricDifferenceAreaBound, 0)
    assert.equal(localContours.length, 1)
    const [ring] = localContours
    assert.equal(ring.closed, true)
    const world = ring.vertices.map(({ point: [x, y] }) =>
      [ticks(origin[0]) + ticks(x), ticks(origin[1]) + ticks(y)])
    const start = world.findIndex(([x, y]) => x === unit + 1n && y === 0n)
    assert.notEqual(start, -1)
    assert.deepEqual(world.slice(start).concat(world.slice(0, start)), expected)
  }

  const request = unsplitAt([0, 0])
  const localized = exactLinearFrames(await computeAlgebraicBoolean(request))
  assert.equal(localized.status, 'localized', localized.reason)
  checkExact(localized.candidates.next().value)

  const frame = await computePlanarContourFrame(request)
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  checkExact(frame)

  const units = 'meter'
  for (const format of ['JSON', 'KJD', 'DXF']) {
    const file = await exportPlanarContourFrame(request, format, units)
    assert.equal(file.status, 'verified_checked', file.reason ?? format)
    checkExact(file.frame)
    checkExact(await readPlanarContourFrame(file.data, format, units))
    const proof = await verifyPlanarContourFrameFile(request, file.data, format, units)
    assert.equal(proof.status, 'verified_checked', proof.reason ?? format)
    checkExact(proof)
  }
})
